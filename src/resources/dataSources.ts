import type { HttpClient } from '../http.js';
import type { IndexingOptions } from './documents.js';

export type DataSourceProvider = 'postgres' | 'mysql' | 's3' | 'rest_api' | 'web_crawl' | 'app';
export type SyncFrequency = 'manual' | 'hourly' | 'every_6_hours' | 'daily' | 'weekly';

/** One sync of a data source: what it did to the documents. */
export interface DataSourceRun {
  id: string;
  status: 'running' | 'completed' | 'failed';
  trigger: 'manual' | 'automatic';
  started_at: string;
  completed_at: string | null;
  added: number | null;
  updated: number | null;
  unchanged: number | null;
  removed: number | null;
  failed: number | null;
  /** True when the run did not read the whole source. Nothing is removed on a partial read. */
  truncated: boolean | null;
  error_message: string | null;
  /** The first few per-item problems. */
  problems: string[];
}

export interface DataSource {
  id: string;
  name: string;
  provider: DataSourceProvider;
  status: 'pending' | 'syncing' | 'synced' | 'error' | (string & {});
  error_message: string | null;
  /** Where it reads from, for a person to recognise it. */
  location: string | null;
  /** The source's settings. Credentials are never included. */
  config: Record<string, unknown>;
  /** Whether credentials are saved. They are never returned. */
  has_secret: boolean;
  collection_ids: string[];
  category: string | null;
  indexing: IndexingOptions | null;
  frequency: SyncFrequency;
  delete_missing: boolean;
  next_sync_at: string | null;
  last_synced_at: string | null;
  doc_count: number;
  /** True while a sync holds the source. */
  syncing: boolean;
  created_at: string;
  last_run: DataSourceRun | null;
}

export interface CreateDataSourceInput {
  provider: DataSourceProvider;
  /** Unique within the workspace. */
  name: string;
  /**
   * The provider's settings. `postgres` and `mysql`: `host`, `port`, `database`, `user`, `ssl` (`verify` or `require`), then `table` or a
   * read-only `query`, and `id_field`, `title_field`/`title_template`, `content_fields`/`content_template`. `s3`: `bucket`, `prefix`, `region`,
   * `endpoint`, `extensions`. `rest_api`: `url`, `auth`, `pagination`, `items_path`, the same mapping fields. `web_crawl`: `url`, `depth`, `max_pages`,
   * `include`, `exclude`. `app`: `toolkit` (`notion`, `googledrive` or `confluence`), `scope` (Notion title words, a Drive folder id or a Confluence space id), `max_items`; it
   * reads through the app connected on the Integrations page. A template uses `{{field}}` placeholders.
   */
  config: Record<string, unknown>;
  /**
   * Credentials, encrypted at rest and never returned. `postgres`/`mysql`: `{ password }`. `s3`: `{ access_key_id, secret_access_key }`.
   * `rest_api`: `{ value }`. Not used by `web_crawl` or `app`.
   */
  secret?: Record<string, unknown>;
  /** Where the documents go. */
  collection_ids?: string[];
  category?: string;
  indexing?: IndexingOptions;
  /** Default `manual`. A scheduled source syncs soon after saving. */
  frequency?: SyncFrequency;
  /** Remove a document when the source stops listing it. Default `true`. Skipped on any run that could not read the whole source. */
  delete_missing?: boolean;
}

export interface UpdateDataSourceInput {
  name?: string;
  /** Merged over the saved settings. */
  config?: Record<string, unknown>;
  /** Leave out to keep the saved credentials. */
  secret?: Record<string, unknown>;
  /** The documents the source already made are added to, or taken out of, the collections. */
  collection_ids?: string[];
  category?: string;
  indexing?: IndexingOptions | null;
  frequency?: SyncFrequency;
  delete_missing?: boolean;
}

export interface TestDataSourceInput {
  provider: DataSourceProvider;
  config: Record<string, unknown>;
  secret?: Record<string, unknown>;
  /** A saved source whose credentials are reused when `secret` is not sent. */
  data_source_id?: string;
  /** 1 to 10 records. Default 3. */
  sample?: number;
}

export interface DataSourceTestResult {
  ok: boolean;
  /** One plain sentence: what was reached, or why not (wrong password, table not found, address not allowed). */
  message: string;
  details?: Record<string, unknown>;
  /** The first few records as the documents they would become. */
  preview: Array<{ external_id: string; name: string; text: string; words: number }>;
  truncated?: boolean;
}

/**
 * Data sources: databases, buckets, APIs and websites that feed knowledge on a schedule. Each row, file, record or page becomes a document
 * that stays in step with the source. Mirrors /v1/data-sources (see openapi.yaml). Creating, changing, testing and syncing need a full-access key.
 */
export class DataSourcesResource {
  constructor(private readonly http: HttpClient) {}

  async list(): Promise<DataSource[]> {
    const { data_sources } = await this.http.get<{ data_sources: DataSource[] }>('/v1/data-sources');
    return data_sources;
  }

  async get(id: string): Promise<DataSource> {
    const { data_source } = await this.http.get<{ data_source: DataSource }>(`/v1/data-sources/${encodeURIComponent(id)}`);
    return data_source;
  }

  /** Saving does not sync: call `sync()`, or set a `frequency`. Throws 409 `DATA_SOURCE_NAME_TAKEN` for a name already used. */
  async create(input: CreateDataSourceInput): Promise<DataSource> {
    const { data_source } = await this.http.post<{ data_source: DataSource }>('/v1/data-sources', input);
    return data_source;
  }

  async update(id: string, input: UpdateDataSourceInput): Promise<DataSource> {
    const { data_source } = await this.http.patch<{ data_source: DataSource }>(`/v1/data-sources/${encodeURIComponent(id)}`, input);
    return data_source;
  }

  /** By default its documents are kept as ordinary documents. Pass `deleteDocuments: true` to delete them too. Throws 409 `SYNC_IN_PROGRESS` while it syncs. */
  async delete(id: string, opts: { deleteDocuments?: boolean } = {}): Promise<{ id: string; documents_deleted: number; documents_kept: number }> {
    return this.http.delete<{ id: string; documents_deleted: number; documents_kept: number }>(
      `/v1/data-sources/${encodeURIComponent(id)}?delete_documents=${opts.deleteDocuments === true}`,
    );
  }

  /**
   * Connect, read a few records and return the documents they would become, before anything is saved. A connection that fails returns
   * `ok: false` with a message that says why; it does not throw.
   */
  async test(input: TestDataSourceInput): Promise<DataSourceTestResult> {
    return this.http.post<DataSourceTestResult>('/v1/data-sources/test', input);
  }

  /** Starts a sync and returns at once; follow it in `runs()`. Throws 409 `SYNC_IN_PROGRESS` when it is already syncing. */
  async sync(id: string): Promise<{ started: true }> {
    return this.http.post<{ started: true }>(`/v1/data-sources/${encodeURIComponent(id)}/sync`, {});
  }

  /** The source's sync history, newest first (up to 50). */
  async runs(id: string, opts: { limit?: number } = {}): Promise<DataSourceRun[]> {
    const qs = opts.limit !== undefined ? `?limit=${opts.limit}` : '';
    const { runs } = await this.http.get<{ runs: DataSourceRun[] }>(`/v1/data-sources/${encodeURIComponent(id)}/runs${qs}`);
    return runs;
  }
}
