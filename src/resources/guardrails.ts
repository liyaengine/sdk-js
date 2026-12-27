import type { HttpClient } from '../http.js';
import type { GuardrailIssue } from './guardrailPolicies.js';

/** What to do with a checked text, in one word. `modify` means the text was changed (for example redacted); `flag` means something was noted and let through. */
export type GuardrailAction = 'allow' | 'flag' | 'modify' | 'block';

export interface GuardrailCheckInput {
  /** `pre_llm` for a user message, `post_llm` for a model answer. */
  stage: 'pre_llm' | 'post_llm';
  /** The text, or for `post_llm` an object shaped like `{ message, actions }`. */
  content: string | Record<string, unknown>;
  /** A saved policy. Omit to use the workspace's default. */
  policy_id?: string;
  /** With `post_llm`: your assistant's own instructions, so an answer that repeats them can be caught. */
  system_prompt?: string;
}

export interface GuardrailCheckBatchInput extends Omit<GuardrailCheckInput, 'content'> {
  /** Up to 20 pieces, each checked on its own. */
  items: Array<string | Record<string, unknown>>;
}

export interface GuardrailCheckUsage {
  items: number;
  characters: number;
  /** Policy model calls this check made. The rules call no model, so this is 0 unless the platform has the policy model on. */
  model_calls: number;
  input_tokens?: number;
  output_tokens?: number;
  /** What those calls cost at the model's list price. It is also added to the project's usage and monthly cost. */
  cost_usd: number;
  /** Policy model calls still running when the response was sent. A rule that stops a message early can return before the model answers; the call still finishes and is billed to the project. */
  model_calls_pending?: number;
  /** False when `model_calls_pending` is above 0, so the figures leave those calls out. */
  cost_complete?: boolean;
}

/** The verdict on one text. Act on `action`; read `categories` for why. */
export interface GuardrailVerdict {
  /** False when a stage blocked the content. A pass and a block both come back as 200. */
  passed: boolean;
  action: GuardrailAction;
  /** The issue codes behind the decision. Empty for `allow`. */
  categories: string[];
  /** True when a check could not run in full (a model did not answer). It is not a decision: an ordinary message is still `allow`. */
  degraded: boolean;
  /** When `action` is `block`: a sentence that is safe to show instead of calling a model. */
  reply?: string;
  latency_ms: number;
  /** For `pre_llm`: the text after any redaction. */
  content?: string;
  /** For `post_llm`: the answer after any stage changed it. */
  response?: string | Record<string, unknown>;
  issues: GuardrailIssue[];
  /** For `pre_llm` when blocked. The same sentence as `reply`. */
  fallback?: string;
  /** For `post_llm`: true when asking the model again with stricter instructions may help. */
  should_retry?: boolean;
}

export interface GuardrailCheckResult extends GuardrailVerdict { usage: GuardrailCheckUsage }
export interface GuardrailCheckBatchResult { results: GuardrailVerdict[]; usage: GuardrailCheckUsage }

/**
 * The stateless guardrail check: screen text from your own systems against a policy, with no intent, agent or domain involved. The rules
 * call no model and cost nothing. A request over 200,000 characters in total is refused with 413 `CONTENT_TOO_LARGE`.
 */
export class GuardrailsResource {
  constructor(private readonly http: HttpClient) {}

  /** Check one text. */
  async check(input: GuardrailCheckInput): Promise<GuardrailCheckResult> {
    return this.http.post<GuardrailCheckResult>('/v1/guardrails/check', input);
  }

  /** Check up to 20 texts in one call. The verdicts come back in order. */
  async checkMany(input: GuardrailCheckBatchInput): Promise<GuardrailCheckBatchResult> {
    return this.http.post<GuardrailCheckBatchResult>('/v1/guardrails/check', input);
  }
}
