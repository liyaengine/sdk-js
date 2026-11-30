import type { HttpClient } from '../http.js';
import type { AccessContext } from './run.js';

export type ChunkingStrategy = 'fixed' | 'semantic' | 'sliding_window';
export type CollectionVisibility = 'workspace' | 'restricted';

export interface RetrievalConfig {
  scope?: 'collection_only' | 'collection_plus_domain';
  boost_priority?: number;
  fallback_when_empty?: 'domain_fallback' | 'no_results';
}

export interface Collection {
  id: string;
  slug: string;
  label: string;
  color: string;
  created_at: string;
  domain_keys: string[];
  tags: string[];
  visibility: CollectionVisibility;
  last_synced_at: string | null;
  retrieval_config: RetrievalConfig | null;
  default_embedding_model: string | null;
  default_chunking_strategy: ChunkingStrategy | null;
  default_chunk_size: number | null;
  default_chunk_overlap: number | null;
  /** The retrieval profile this collection searches with. `null` uses the workspace default, then the built-in settings. */
  retrieval_profile_id: string | null;
}

export interface CreateCollectionInput {
  slug: string;
  label: string;
  color?: string;
  /**
   * Omitted or empty creates a "general" collection — not owned by any
   * domain, queryable tenant-wide via `collections.query()` rather than
   * attached to a specific domain's retrieval. Still attachable to specific
   * domains afterward via `collections.domains.attach()`.
   */
  domain_keys?: string[];
  default_embedding_model?: string;
  default_chunking_strategy?: ChunkingStrategy;
  default_chunk_size?: number;
  default_chunk_overlap?: number;
}

export interface UpdateCollectionInput {
  label?: string;
  color?: string;
  tags?: string[];
  visibility?: CollectionVisibility;
  retrieval_config?: RetrievalConfig;
  /** The retrieval profile this collection searches with. Send `null` to clear it. */
  retrieval_profile_id?: string | null;
  default_embedding_model?: string;
  default_chunking_strategy?: ChunkingStrategy;
  default_chunk_size?: number;
  default_chunk_overlap?: number;
}

export interface CollectionAnalytics {
  /** No discrete "source" entity exists yet — equals document count. */
  sources: number;
  documents: number;
  chunks: number;
  storage_kb: number;
  embedding_model: string | null;
  indexed: boolean;
  last_synced_at: string | null;
}

export interface CollectionConnections {
  domains: Array<{ domain_key: string; display_name: string }>;
  intents: Array<{ intent_key: string; domain_key: string; display_name: string }>;
  /** Indirect — an Agent only references knowledge at the domain level, not per-collection. */
  agents: Array<{ id: string; name: string; via: string }>;
  /** Always null — no workflow-to-collection link, direct or indirect, exists in the schema. A real answer, not a stub. */
  workflows: null;
}

export interface KnowledgeChunk {
  source_type: string;
  source_id?: string;
  content_text: string;
  metadata: Record<string, unknown>;
  /** Cosine similarity, 0-1. min_similarity is applied as a hard filter server-side (default 0.5) — every result returned already cleared that bar. */
  similarity: number;
}

export interface QueryCollectionsInput {
  query: string;
  /** Omitted searches every general (domain-less) collection the tenant owns. */
  collection_ids?: string[];
  /** 1-20. Wins over the profile's own `top_k`; omitted uses the profile's. */
  top_k?: number;
  /** A saved retrieval profile to search with. Omitted uses the collection's own, then the workspace default, then the built-in settings. */
  profile_id?: string;
  /**
   * Restrict results to what this end user may see: unrestricted documents plus
   * those restricted to one of these groups. Omitted = no restriction (you are
   * the trusted caller). Sent as `{ groups: [] }` = unrestricted documents only.
   */
  access?: AccessContext;
}

export interface QueryCollectionsResult {
  results: KnowledgeChunk[];
  total: number;
  /** Which settings the search ran with. */
  retrieval: { profile: { id: string; name: string } | null; source: 'request' | 'collection' | 'workspace_default' | 'built_in' };
}

class CollectionDomainsResource {
  constructor(private readonly http: HttpClient) {}

  async attach(collectionId: string, domainKey: string): Promise<void> {
    await this.http.post<void>(`/v1/collections/${encodeURIComponent(collectionId)}/domains/${encodeURIComponent(domainKey)}`, {});
  }

  /** Detach only — never deletes the collection, even if this was its last attachment. Idempotent. */
  async detach(collectionId: string, domainKey: string): Promise<void> {
    await this.http.delete<void>(`/v1/collections/${encodeURIComponent(collectionId)}/domains/${encodeURIComponent(domainKey)}`);
  }
}

/**
 * The shape `GET /v1/collections/{id}/documents` actually returns — a real,
 * pre-existing backend asymmetry, not the full `Document` type. No
 * `category`, `uploadedBy`, or `collections` field; confirmed against
 * `collectionAttachmentService.ts#listCollectionDocuments()`.
 */
export interface CollectionDocumentSummary {
  id: string;
  name: string;
  chunks: number;
  sizeKb: number;
  embeddingModel: string | null;
  uploadedAt: string;
}

class CollectionDocumentsResource {
  constructor(private readonly http: HttpClient) {}

  async list(collectionId: string): Promise<CollectionDocumentSummary[]> {
    const { documents } = await this.http.get<{ documents: CollectionDocumentSummary[]; total: number }>(`/v1/collections/${encodeURIComponent(collectionId)}/documents`);
    return documents;
  }

  /** Reference only — a collection never owns/copies a document; embeddings are never touched. */
  async attach(collectionId: string, documentId: string): Promise<void> {
    await this.http.post<void>(`/v1/collections/${encodeURIComponent(collectionId)}/documents/${encodeURIComponent(documentId)}`, {});
  }

  /** Detach only; the document itself and its embeddings are untouched. Idempotent. */
  async detach(collectionId: string, documentId: string): Promise<void> {
    await this.http.delete<void>(`/v1/collections/${encodeURIComponent(collectionId)}/documents/${encodeURIComponent(documentId)}`);
  }
}

/**
 * Tenant-wide knowledge collections — organize documents, scope retrieval,
 * attach to one or many domains. Mirrors GET/POST /v1/collections and
 * GET/PATCH/DELETE /v1/collections/{id} exactly (see openapi.yaml).
 */
export class CollectionsResource {
  readonly domains: CollectionDomainsResource;
  readonly documents: CollectionDocumentsResource;

  constructor(private readonly http: HttpClient) {
    this.domains = new CollectionDomainsResource(http);
    this.documents = new CollectionDocumentsResource(http);
  }

  async list(): Promise<Collection[]> {
    const { collections } = await this.http.get<{ collections: Collection[] }>('/v1/collections');
    return collections;
  }

  async get(id: string): Promise<Collection> {
    const { collection } = await this.http.get<{ collection: Collection }>(`/v1/collections/${encodeURIComponent(id)}`);
    return collection;
  }

  async create(input: CreateCollectionInput): Promise<Collection> {
    const { collection } = await this.http.post<{ collection: Collection }>('/v1/collections', input);
    return collection;
  }

  async update(id: string, input: UpdateCollectionInput): Promise<Collection> {
    const { collection } = await this.http.patch<{ collection: Collection }>(`/v1/collections/${encodeURIComponent(id)}`, input);
    return collection;
  }

  async delete(id: string): Promise<void> {
    await this.http.delete<void>(`/v1/collections/${encodeURIComponent(id)}`);
  }

  /** On-the-fly aggregation — no dedicated rollup table, so this reflects live state exactly. */
  async analytics(id: string): Promise<CollectionAnalytics> {
    return this.http.get<CollectionAnalytics>(`/v1/collections/${encodeURIComponent(id)}/analytics`);
  }

  /** What references this collection — domains, intents, agents (indirect via domain), and workflows (always null, see CollectionConnections). */
  async connections(id: string): Promise<CollectionConnections> {
    return this.http.get<CollectionConnections>(`/v1/collections/${encodeURIComponent(id)}/connections`);
  }

  /**
   * Direct retrieval — no Domain, Intent, or Agent involved at all. Pass
   * `collection_ids` to search specific collections, or omit it to search
   * every general collection the tenant owns. Subject to the account's
   * monthly KBaaS query quota, same as a domain's own `query()`.
   */
  async query(input: QueryCollectionsInput): Promise<QueryCollectionsResult> {
    return this.http.post<QueryCollectionsResult>('/v1/collections/query', input);
  }
}
