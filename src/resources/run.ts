import type { DocumentProvenance, RunAttachment } from './runDocuments.js';
/**
 * Types for POST /v1/run and POST /v1/run/stream — the primary way to
 * invoke LiyaEngine directly (no Domain/Agent/Workflow object to create
 * first). Methods live on IntentsResource (client.intents.run/.stream),
 * pairing with its listAll() catalog: list what you can run, then run it.
 */

export type RunPack = 'enterprise-chat' | 'hiring' | 'fintech' | 'healthcare' | 'ehs' | 'compliance' | (string & {});

/**
 * Who the end user is, for retrieval access control: the groups they belong to
 * in your system (`hr`, `region:emea`, `plan:gold`). On a domain with retrieval
 * access set to `enforce`, retrieval returns unrestricted documents plus those
 * restricted to a group listed here. Omitted or empty means unrestricted
 * documents only. Set by your server, never from end-user input.
 */
export interface AccessContext {
  /** Up to 50 groups, each a non-empty string of at most 64 characters. */
  groups: string[];
}

export interface RunIntentInput {
  /**
   * A custom domain_key, or a built-in pack's domain (chat, hiring,
   * fintech, healthcare, ehs, compliance). Defaults to 'hiring' if neither
   * this nor `pack` is given — a historical default carried over from the
   * API itself, not a recommendation. Pass one explicitly.
   */
  domain?: string;
  /** Product-facing alias for domain (e.g. 'enterprise-chat' resolves to the 'chat' domain). Wins over `domain` if both are set. */
  pack?: RunPack;
  intent: string;
  /**
   * The intent's input fields. With an API key, `input.user_id` is required: any
   * string that identifies your end user (for example the id from your own system).
   * A call without it is rejected with `INVALID_INPUT`. `input.user.id` also works.
   */
  input?: Record<string, unknown> & {
    /** Documents for the intent's prompt to read as `{{attachments_text}}`. The intent's prompt must use that variable, or the call is refused with `DOCUMENTS_NOT_ACCEPTED`. */
    attachments?: RunAttachment[];
  };
  /** Shorthand for input.message. */
  message?: string;
  session_id?: string;
  retrieval?: Record<string, unknown>;
  guardrails?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  preferences?: Record<string, unknown>;
  /** Retrieval access context for this end user. See AccessContext. */
  access?: AccessContext;
}

export interface RunMeta {
  intent: string;
  domain: string;
  model_used: string;
  tokens_used: number;
  cost_usd: number;
  latency_ms: number;
  cached: boolean;
  agentic_execution?: unknown;
  knowledge_context?: unknown[];
  /** What the run made of each attached file (see `attachmentFromBytes`). Present only when files were attached to the intent's input. */
  attachments?: DocumentProvenance[];
}

export interface RunUsage {
  requests_used: number;
  tokens_used: number;
  requests_remaining: number | null;
  tokens_remaining: number | null;
}

/** data's shape when domain === 'chat'. */
export interface ChatRunData {
  response: {
    content: string;
    /** The answer parsed as JSON, for an intent with an output schema. Absent otherwise. */
    structured?: Record<string, unknown> | null;
    intent: string;
    confidence: number | null;
    sources: Array<Record<string, unknown>>;
    metadata: { guardrails_passed: boolean; grounding_verified: boolean; flags: string[] };
    escalation?: Record<string, unknown>;
  };
  session: { id: string | null; turns: number; memory_updated: boolean };
  execution: { steps: number; latency_ms: number; retrieval_ms: number };
}

/** data's shape for every other domain (built-in non-chat, or a custom domain_key). */
export interface StandardRunData {
  output: Record<string, unknown>;
  session_id: string;
  message_id: string;
}

export interface RunIntentResult {
  data: ChatRunData | StandardRunData;
  /**
   * Absent in exactly one narrow case: a chat session that has exhausted its
   * per-session token budget short-circuits to a canned escalation message
   * (still success:true, still ChatRunData-shaped) with no metadata/usage
   * siblings at all — a real, pre-existing envelope inconsistency on this
   * endpoint, not an SDK gap.
   */
  metadata?: RunMeta;
  usage?: RunUsage;
}

/** One retrieved source, as sent in a `sources` stream event. */
export interface RunStreamSource {
  doc: string;
  section?: string;
  relevance: number;
  url?: string;
}

export type RunStreamEvent =
  /** Custom-domain intents only: the retrieved evidence, sent once before the first token. */
  | { type: 'sources'; sources: RunStreamSource[] }
  | { type: 'token'; delta: string }
  /** Sent once, first, when files were attached: what the run made of each. */
  | { type: 'attachments'; attachments: DocumentProvenance[] }
  | {
      type: 'done';
      session_id: string;
      latency_ms: number;
      input_tokens: number;
      output_tokens: number;
      cost_usd: number;
      served_by: 'platform' | 'byok';
      /** Fields below are set for custom-domain intents only. */
      request_id?: string;
      status?: 'success' | 'partial' | 'error';
      model?: string;
      /** 'live' = tokens arrived as generated; 'buffered' = the whole answer arrived as one token (see stream_buffer_reason). */
      stream_mode?: 'live' | 'buffered';
      stream_buffer_reason?: string;
      /** Validated structured output, when the intent has an output schema. */
      structured?: Record<string, unknown>;
      confidence?: number;
      /** Set when a grounding block policy replaced the answer with the fallback message. */
      blocked?: { reason: 'ungrounded' | 'hallucination'; flags: string[] };
      escalation?: { required: boolean; reason?: string };
    }
  | { type: 'error'; message: string; code?: string };

export function translateRunInput(input: RunIntentInput): Record<string, unknown> {
  return {
    ...(input.pack !== undefined && { pack: input.pack }),
    ...(input.domain !== undefined && { domain: input.domain }),
    intent: input.intent,
    ...(input.input !== undefined && { input: input.input }),
    ...(input.message !== undefined && { message: input.message }),
    ...(input.session_id !== undefined && { session_id: input.session_id }),
    ...(input.retrieval !== undefined && { retrieval: input.retrieval }),
    ...(input.guardrails !== undefined && { guardrails: input.guardrails }),
    ...(input.metadata !== undefined && { metadata: input.metadata }),
    ...(input.preferences !== undefined && { preferences: input.preferences }),
    ...(input.access !== undefined && { access: input.access }),
  };
}
