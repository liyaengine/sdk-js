import type { HttpClient } from '../http.js';

export type RetrievalSearchMode = 'hybrid' | 'semantic';
export type RetrievalFusion = 'rrf' | 'weighted_average';
/** Where the settings a search ran with came from. */
export type RetrievalConfigSource = 'request' | 'draft' | 'collection' | 'workspace_default' | 'built_in';

/** The search settings a profile holds. Every field is applied by the search. */
export interface RetrievalProfileConfig {
  /** `hybrid` combines meaning (vectors) with exact words (keywords); `semantic` uses meaning only. Default `hybrid`. */
  search_mode: RetrievalSearchMode;
  /** How many passages come back, 1 to 20. Default 5. */
  top_k: number;
  /**
   * 0 to 1, default 0.7. Meaning matches below this are dropped. In hybrid mode a passage that contains the exact
   * words in the query is kept regardless.
   */
  min_similarity: number;
  /** Hybrid only, 0 to 1, default 0.7. The share of the ranking given to meaning; the rest goes to exact keywords. */
  semantic_weight: number;
  /** Hybrid only. How the two rankings are combined. Default `rrf`. */
  fusion_algorithm: RetrievalFusion;
  /** Re-order the shortlist with a second relevance pass. Default `true`. */
  rerank: boolean;
}

export interface RetrievalProfile {
  id: string;
  name: string;
  description: string | null;
  config: RetrievalProfileConfig;
  /** Collections with no profile of their own search with the default. Only one profile is the default. */
  is_default: boolean;
  collection_count: number;
  created_at: string;
  updated_at: string;
}

export interface CreateRetrievalProfileInput {
  /** Unique within the workspace, up to 80 characters. */
  name: string;
  description?: string;
  /** Settings you leave out take their defaults. */
  config?: Partial<RetrievalProfileConfig>;
  /** Makes this the workspace default and clears the previous default. */
  is_default?: boolean;
}

export interface UpdateRetrievalProfileInput {
  name?: string;
  description?: string | null;
  config?: Partial<RetrievalProfileConfig>;
  is_default?: boolean;
}

export interface PreviewRetrievalInput {
  query: string;
  /** A saved profile to try. */
  profile_id?: string;
  /** Unsaved settings to try. Wins over `profile_id`. */
  config?: Partial<RetrievalProfileConfig>;
  /** Omitted searches every collection in the workspace. */
  collection_ids?: string[];
}

export interface RetrievalPreviewResult {
  rank: number;
  content: string;
  /** Meaning similarity, 0 to 1. */
  similarity: number;
  /** How close the passage is in meaning; `null` when only the exact keywords found it. */
  meaning_score: number | null;
  keyword_score: number | null;
  rerank_score: number | null;
  found_by: Array<'meaning' | 'keywords'>;
  document: { id: string; name: string; category: string | null } | null;
  collections: Array<{ slug: string; label: string }>;
}

export interface RetrievalPreview {
  applied: { config: RetrievalProfileConfig; source: RetrievalConfigSource; profile: { id: string; name: string } | null };
  results: RetrievalPreviewResult[];
  metrics: {
    latency_ms: number;
    returned: number;
    top_similarity: number | null;
    lowest_similarity: number | null;
    documents_searched: number;
    collections_searched: number;
    reranked: boolean;
  };
}

/**
 * Retrieval profiles: named search settings that collections search with. A search uses the profile named on the
 * request, else the one on the collection, else the workspace default, else the built-in settings. Mirrors
 * /v1/retrieval-profiles (see openapi.yaml). Creating, changing and deleting need a full-access key.
 */
export class RetrievalProfilesResource {
  constructor(private readonly http: HttpClient) {}

  async list(): Promise<RetrievalProfile[]> {
    const { profiles } = await this.http.get<{ profiles: RetrievalProfile[] }>('/v1/retrieval-profiles');
    return profiles;
  }

  async get(id: string): Promise<RetrievalProfile> {
    const { profile } = await this.http.get<{ profile: RetrievalProfile }>(`/v1/retrieval-profiles/${encodeURIComponent(id)}`);
    return profile;
  }

  /** Throws 409 `PROFILE_NAME_TAKEN` for a name already used in the workspace. */
  async create(input: CreateRetrievalProfileInput): Promise<RetrievalProfile> {
    const { profile } = await this.http.post<{ profile: RetrievalProfile }>('/v1/retrieval-profiles', input);
    return profile;
  }

  async update(id: string, input: UpdateRetrievalProfileInput): Promise<RetrievalProfile> {
    const { profile } = await this.http.patch<{ profile: RetrievalProfile }>(`/v1/retrieval-profiles/${encodeURIComponent(id)}`, input);
    return profile;
  }

  /** Collections that used the profile fall back to the workspace default, then the built-in settings. */
  async delete(id: string): Promise<{ id: string; collections_reset: number }> {
    return this.http.delete<{ id: string; collections_reset: number }>(`/v1/retrieval-profiles/${encodeURIComponent(id)}`);
  }

  /**
   * Run a query the way a profile would and explain each passage: its meaning, keyword and re-rank scores, its document
   * and collections, and what found it. The same search a live query runs. Changes nothing and does not count against
   * the knowledge query quota. Needs a full-access key (it is a POST).
   */
  async preview(input: PreviewRetrievalInput): Promise<RetrievalPreview> {
    return this.http.post<RetrievalPreview>('/v1/retrieval-profiles/preview', input);
  }
}
