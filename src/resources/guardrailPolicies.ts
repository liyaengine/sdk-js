import type { HttpClient } from '../http.js';

/**
 * Per-stage enable/configure knobs for PII, content policy, schema/action
 * validation, hallucination check, and grounding. Every field is optional
 * and defaulted server-side — `{}` is a valid config. `blocked_topics` is
 * additive only: it can only ADD topics on top of the platform's hardcoded
 * universal floor (illegal activity, weapons, explicit content, injection
 * detection) — no policy on any plan can disable or override that floor.
 *
 * `content_policy.injection_detection` and the hallucination/grounding
 * check also gate whether the platform's ML classifier service runs (when
 * configured tenant-wide) — there's no separate "use ML" field; it's not a
 * per-policy setting.
 */
export interface GuardrailPolicyConfig {
  pre_llm?: {
    pii?: {
      enabled?: boolean;
      /** What happens to a kind of personal data with no choice of its own. */
      mode?: 'redact' | 'flag' | 'off';
      entity_types?: string[];
      /** What to do with each kind of personal data. A kind left out follows `mode`. */
      entities?: Partial<Record<GuardrailPiiKind, 'redact' | 'flag' | 'ignore'>>;
      /** The workspace's own identifiers. Each is checked for speed and safety when saved, and refused if it could slow requests down. */
      custom_patterns?: Array<{ name: string; pattern: string; action?: 'redact' | 'flag' }>;
      /** Values and @domains that are never touched, such as the company's own support address. */
      allow?: string[];
      /** `redacted` is [REDACTED], `typed` is a tag such as [EMAIL], `mask` keeps the last four characters. */
      replacement?: 'redacted' | 'typed' | 'mask';
    };
    content_policy?: {
      enabled?: boolean;
      injection_detection?: boolean;
      profanity_filter?: boolean;
      violence_filter?: boolean;
      blocked_topics?: string[];
      /** What a blocked-topic refusal says. Omit for the platform's standard reply. */
      blocked_topic_message?: string;
      /** 'balanced' judges an instruction by how it is used, so a customer quoting an attack is not blocked; 'legacy' blocks on any match. */
      injection_mode?: 'legacy' | 'balanced';
      /** What to do when the injection classifier cannot be reached. */
      ml_unavailable?: 'allow' | 'flag' | 'block' | 'floor';
      /** Per topic, by its own words: what happens when a message matches it. Default block. */
      topic_actions?: Record<string, 'block' | 'flag' | 'support'>;
      /** Per topic: how readily it matches. Default standard. */
      topic_strictness?: Record<string, 'lenient' | 'standard' | 'strict'>;
      /** Wording that is always allowed, even when it looks similar to a blocked topic. */
      topic_exceptions?: string[];
    };
    /** What the model reads: a retrieved passage that carries instructions for the assistant is flagged or left out. */
    context_scan?: { passages?: 'off' | 'flag' | 'drop'; mark_as_data?: boolean };
    /** What a person is told, and who hears about it, when the safety floor stops a request. The floor itself cannot be switched off. */
    floor?: { reply?: string; notify?: 'none' | 'moderators' };
    /** For a product used by children. Absent means nothing changes. */
    profile?: {
      age_band: 'under_8' | '8_12' | '13_17';
      /** Kinds of trouble that get a kind reply, never a plain refusal. Each defaults to true. */
      care?: { self_harm?: boolean; eating_disorder?: boolean; unsafe_contact?: boolean };
      care_replies?: Record<string, string>;
      /** A phone number or service for the country, such as "call or text 988". */
      help_line?: string;
      notify?: 'none' | 'daily' | 'urgent';
    };
    input_max_length?: number;
    /** How each field of a call's input is checked, not only the message. */
    input_fields?: {
      /** Check every input field for injected instructions. */
      scan?: boolean;
      /** Field names to skip. */
      exclude?: string[];
      /** Tell the model to treat input values as data, never as instructions. */
      harden_prompt?: boolean;
    };
  };
  post_llm?: {
    schema_validation?: { enabled?: boolean };
    action_validation?: { enabled?: boolean; allowed_actions?: string[] };
    hallucination_check?: { enabled?: boolean };
    grounding?: { action?: 'block' | 'flag' | 'allow' };
    /** Checks on the answer before a person sees it. Absent or all off, nothing runs. */
    output?: {
      prompt_leak?: 'off' | 'flag' | 'block';
      /** Values the answer must never contain, such as an internal code. */
      secrets?: string[];
      personal_data?: 'off' | 'flag' | 'redact';
      links?: { mode?: 'off' | 'allow_list'; domains?: string[]; action?: 'remove' | 'flag' | 'block' };
      harmful?: 'off' | 'flag' | 'block';
      advice?: { topics?: string[]; action?: 'flag' | 'block' };
      /** What a person sees when an answer is held. */
      reply?: string;
    };
  };
}

export type GuardrailPiiKind = 'email' | 'phone' | 'card' | 'ssn' | 'national_id' | 'iban' | 'passport' | 'dob' | 'address' | 'name' | 'ip';

export interface GuardrailPolicy {
  id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  is_active: boolean;
  config: GuardrailPolicyConfig;
  created_at: string;
  updated_at: string;
  /** Only present on list() — attached-consumer count summed across domains/intents/agents/actions. */
  attached_count?: number;
}

export interface CreateGuardrailPolicyInput {
  name: string;
  description?: string;
  config?: GuardrailPolicyConfig;
  /** Demotes the tenant's current default policy in the same transaction. */
  is_default?: boolean;
}

export interface UpdateGuardrailPolicyInput {
  name?: string;
  description?: string | null;
  config?: GuardrailPolicyConfig;
  is_active?: boolean;
  /** Needed when the workspace asks for a confirmation before a change that lowers protection (409 `WEAKENING_NOT_CONFIRMED`). */
  acknowledge_weakening?: boolean;
  /** Why it is safe. Kept with the change in the audit log. */
  weakening_reason?: string;
}

export type GuardrailConsumerType = 'domain' | 'intent' | 'agent' | 'action';

export interface GuardrailPolicyConnections {
  domains: Array<{ id: string; domain_key: string; display_name: string }>;
  intents: Array<{ id: string; domain_key: string; intent_key: string; display_name: string }>;
  agents: Array<{ id: string; name: string }>;
  actions: Array<{ id: string; name: string }>;
}

export interface GuardrailIssue {
  code: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  message: string;
  field?: string;
  action_taken: 'none' | 'modified' | 'blocked' | 'flagged';
  details?: Record<string, unknown>;
}

export interface TestGuardrailPolicyInput {
  /** Test a saved policy. Omit both this and `config` to test the tenant's default. */
  policy_id?: string;
  /** Test an unsaved draft — never persisted or attributed to a real policy row. */
  config?: GuardrailPolicyConfig;
  stage: 'pre_llm' | 'post_llm';
  content: string | Record<string, unknown>;
  /** post_llm only — without it, the hallucination/grounding check silently no-ops. */
  grounding_source_text?: string;
}

export interface TestGuardrailPolicyResult {
  passed: boolean;
  /** Present for stage: 'pre_llm' — content after any redaction. */
  content?: string;
  /** Present for stage: 'post_llm' — response after any stage modified it. */
  response?: string | Record<string, unknown>;
  issues: GuardrailIssue[];
  /** Present for pre_llm when passed is false — a user-safe message to show instead of calling an LLM. */
  fallback?: string;
  /** Present for post_llm — true when a stage suggests re-generating with stricter prompting. */
  shouldRetry?: boolean;
}

export interface GuardrailPolicyVersionSummary {
  id: string;
  version_number: number;
  changed_fields: Array<'name' | 'description' | 'config'>;
  change_type: 'create' | 'update' | 'restore';
  restored_from_version: number | null;
  created_by: string | null;
  actorName: string | null;
  created_at: string;
}

export interface GuardrailPolicyAnalytics {
  window_days: number;
  total_checks: number;
  blocked_checks: number;
  pass_rate: number | null;
  top_issue_codes: Array<{ code: string; count: number }>;
  trend: Array<{ date: string; total: number; blocked: number }>;
}

export type GuardrailVerdictAction = 'allow' | 'flag' | 'modify' | 'block';

/** One test case. `expected_output` is what the policy should do, such as `{ action: 'block' }`; without one the case is not checked. */
export interface GuardrailTestCaseInput {
  /** `{ message }` for a request, or `{ stage: 'post_llm', response, system_prompt? }` for an answer. */
  input: Record<string, unknown>;
  message?: string;
  expected_output?: { action?: GuardrailVerdictAction; category?: string } | string;
  criticality?: string;
}

export interface GuardrailDraftCaseResult {
  id: string;
  suite_id: string | null;
  text: string;
  stage: 'pre_llm' | 'post_llm';
  criticality: string;
  notes: string | null;
  expected: unknown;
  actual: { action: GuardrailVerdictAction; blocked: boolean; category: string | null; categories: string[]; degraded: boolean; content: string } | null;
  passed: boolean | null;
  reason: string;
  /** Present when the saved policy was also run: what it does with this case. */
  saved?: { action: GuardrailVerdictAction; passed: boolean | null };
  /** True when the draft decides this case differently from the saved policy. */
  changed?: boolean;
  error?: string;
}

export interface GuardrailDraftRun {
  total: number;
  evaluated: number;
  passed: number;
  failed: number;
  critical_failed: number;
  errors: number;
  changed: number;
  newly_failing: number;
  newly_passing: number;
  truncated: boolean;
  cases: GuardrailDraftCaseResult[];
}

export interface GuardrailImpactExample {
  message_id: string;
  /** Null for a caller who may not read message content. */
  text: string | null;
  intent: string | null;
  before: GuardrailVerdictAction;
  after: GuardrailVerdictAction;
  after_category: string | null;
}

export interface GuardrailImpact {
  days: number;
  replayed: number;
  unchanged: number;
  changed: number;
  newly_stopped: number;
  newly_allowed: number;
  more_redactions: number;
  fewer_redactions: number;
  newly_flagged: number;
  no_longer_flagged: number;
  truncated: boolean;
  text_visible: boolean;
  examples: GuardrailImpactExample[];
}

export interface GuardrailPolicyTests {
  policy: { id: string; name: string };
  gate: GuardrailGate;
  suites: Array<{
    id: string;
    name: string;
    /** Where the suite lives in the dashboard's Evaluation Studio. */
    studio_path: string;
    dataset: { id: string; name: string; case_count: number; studio_path: string } | null;
    last_run: { id: string; status: string; outcome: string | null; cases_total: number; cases_passed: number; started_at: string; completed_at: string | null; studio_path: string } | null;
  }>;
  studio: { all: string; new_suite: string };
  starter_packs: Array<{ id: string; name: string; case_count: number }>;
}

/** The workspace's choice about publishing. Off by default. */
export interface GuardrailGate {
  /** On: a change that makes a counted test case fail is refused (409 `GUARDRAIL_GATE_FAILED`). */
  enabled: boolean;
  /** Which cases count: only those marked critical, or all. */
  scope: 'critical' | 'all';
  /** What a change that lowers protection needs: nothing extra, a confirmation with a reason, or an owner (an API key is never an owner). */
  weakening: 'off' | 'confirm' | 'owner';
}

export interface GuardrailStarterPack { id: string; name: string; description: string; case_count: number }

export interface GuardrailDefaultsUpgrade {
  /** What would change, in plain words. Empty when the policy already has the defaults, or the workspace chose the settings itself. */
  changes: string[];
  applied: boolean;
  config?: GuardrailPolicyConfig;
  policy?: GuardrailPolicy;
}

class GuardrailGateResource {
  constructor(private readonly http: HttpClient) {}

  async get(): Promise<GuardrailGate> {
    const { gate } = await this.http.get<{ gate: GuardrailGate }>('/v1/guardrail-policies/gate');
    return gate;
  }

  /** Only the fields you give change. */
  async set(input: Partial<GuardrailGate>): Promise<GuardrailGate> {
    const { gate } = await this.http.put<{ gate: GuardrailGate }>('/v1/guardrail-policies/gate', input);
    return gate;
  }
}

class GuardrailStarterPacksResource {
  constructor(private readonly http: HttpClient) {}

  /** Five ready-made test sets: safety floor, everyday requests, personal data, prompt injection, children and teens. */
  async list(): Promise<GuardrailStarterPack[]> {
    const { packs } = await this.http.get<{ packs: GuardrailStarterPack[] }>('/v1/guardrail-policies/starter-packs');
    return packs;
  }

  /** Makes the pack an evaluation dataset you own. With `policyId`, also creates a suite that checks that policy with it. */
  async import(packId: string, input: { policyId?: string; name?: string } = {}): Promise<{ dataset: { id: string }; suite: { id: string } | null }> {
    return this.http.post(`/v1/guardrail-policies/starter-packs/${encodeURIComponent(packId)}/import`, input);
  }
}

class GuardrailPolicyVersionsResource {
  constructor(private readonly http: HttpClient) {}

  /** Newest first, max 50. */
  async list(id: string): Promise<GuardrailPolicyVersionSummary[]> {
    const { versions } = await this.http.get<{ versions: GuardrailPolicyVersionSummary[] }>(
      `/v1/guardrail-policies/${encodeURIComponent(id)}/versions`,
    );
    return versions;
  }

  async get(id: string, versionNumber: number): Promise<GuardrailPolicyVersionSummary & Partial<GuardrailPolicy>> {
    const { version } = await this.http.get<{ version: GuardrailPolicyVersionSummary & Partial<GuardrailPolicy> }>(
      `/v1/guardrail-policies/${encodeURIComponent(id)}/versions/${versionNumber}`,
    );
    return version;
  }

  /** Writes the version's snapshot back onto the live policy. The restore itself is versioned too. */
  async restore(id: string, versionNumber: number): Promise<GuardrailPolicy> {
    const { policy } = await this.http.post<{ policy: GuardrailPolicy }>(
      `/v1/guardrail-policies/${encodeURIComponent(id)}/versions/${versionNumber}/restore`, {},
    );
    return policy;
  }
}

/**
 * Guardrail Policies — the tenant-configurable safety config that replaces
 * a single hardcoded, global pipeline every tenant used to share
 * identically. Attach a policy to a Domain, Intent, Agent, or Action; an
 * unattached consumer falls through to the tenant's `is_default` policy.
 * Every tenant always has exactly one default — creating or promoting a new
 * one demotes the previous, and the current default can't be deleted or
 * deactivated until another is promoted first.
 *
 * `attach()`/`detach()` are the ONLY way to set a consumer's
 * `guardrail_policy_id` — it is not writable via that consumer's own
 * create/update call (e.g. `agents.create()` has no `guardrail_policy_id`
 * field).
 */
export class GuardrailPoliciesResource {
  readonly versions: GuardrailPolicyVersionsResource;
  /** The workspace's publish gate and its approval for changes that lower protection. */
  readonly gate: GuardrailGateResource;
  /** Ready-made test cases. */
  readonly starterPacks: GuardrailStarterPacksResource;

  constructor(private readonly http: HttpClient) {
    this.versions = new GuardrailPolicyVersionsResource(http);
    this.gate = new GuardrailGateResource(http);
    this.starterPacks = new GuardrailStarterPacksResource(http);
  }

  async list(): Promise<GuardrailPolicy[]> {
    const { policies } = await this.http.get<{ policies: GuardrailPolicy[] }>('/v1/guardrail-policies');
    return policies;
  }

  async get(id: string): Promise<GuardrailPolicy> {
    const { policy } = await this.http.get<{ policy: GuardrailPolicy }>(`/v1/guardrail-policies/${encodeURIComponent(id)}`);
    return policy;
  }

  async create(input: CreateGuardrailPolicyInput): Promise<GuardrailPolicy> {
    const { policy } = await this.http.post<{ policy: GuardrailPolicy }>('/v1/guardrail-policies', input);
    return policy;
  }

  async update(id: string, input: UpdateGuardrailPolicyInput): Promise<GuardrailPolicy> {
    const { policy } = await this.http.patch<{ policy: GuardrailPolicy }>(`/v1/guardrail-policies/${encodeURIComponent(id)}`, input);
    return policy;
  }

  /** Detaches from every consumer first, then deletes. The tenant default can't be deleted — promote a different policy first. */
  async delete(id: string): Promise<void> {
    await this.http.delete<void>(`/v1/guardrail-policies/${encodeURIComponent(id)}`);
  }

  /** Demotes the current default in the same transaction. An inactive policy can't be promoted — reactivate it first. */
  async setDefault(id: string): Promise<void> {
    await this.http.post<void>(`/v1/guardrail-policies/${encodeURIComponent(id)}/set-default`, {});
  }

  async attach(id: string, consumerType: GuardrailConsumerType, consumerId: string): Promise<void> {
    await this.http.post<void>(`/v1/guardrail-policies/${encodeURIComponent(id)}/attach`, {
      consumer_type: consumerType, consumer_id: consumerId,
    });
  }

  /** Only clears the consumer's guardrail_policy_id if it currently points at THIS policy — safe to call even if it's already unattached. */
  async detach(id: string, consumerType: GuardrailConsumerType, consumerId: string): Promise<void> {
    await this.http.post<void>(`/v1/guardrail-policies/${encodeURIComponent(id)}/detach`, {
      consumer_type: consumerType, consumer_id: consumerId,
    });
  }

  async connections(id: string): Promise<GuardrailPolicyConnections> {
    return this.http.get<GuardrailPolicyConnections>(`/v1/guardrail-policies/${encodeURIComponent(id)}/connections`);
  }

  /** Plain aggregation, computed on the fly — not a cached rollup. */
  async analytics(id: string, days?: number): Promise<GuardrailPolicyAnalytics> {
    const qs = days !== undefined ? `?days=${days}` : '';
    return this.http.get<GuardrailPolicyAnalytics>(`/v1/guardrail-policies/${encodeURIComponent(id)}/analytics${qs}`);
  }

  /**
   * Runs the real guardrail pipeline against `content` — the same stages a
   * live request would hit. Pass `config` to test an unsaved draft, or
   * `policy_id` to test a saved one; omit both to test the tenant's
   * current default.
   */
  async test(input: TestGuardrailPolicyInput): Promise<TestGuardrailPolicyResult> {
    return this.http.post<TestGuardrailPolicyResult>('/v1/guardrail-policies/test', input);
  }

  /**
   * How the policy is tested: its test suites, the last run of each, the workspace's gate, and where each lives in the Evaluation Studio.
   * Test cases are ordinary evaluation cases; a suite whose target is a guardrail policy runs them through the policy's own checks, with
   * no model and no cost.
   */
  async tests(id: string): Promise<GuardrailPolicyTests> {
    return this.http.get<GuardrailPolicyTests>(`/v1/guardrail-policies/${encodeURIComponent(id)}/tests`);
  }

  /**
   * Try a draft on the policy's test cases without saving it, next to what the saved policy does: pass or fail per case, which decisions
   * would change, which cases would newly fail. Leave `config` out to run the saved policy. Nothing is stored.
   */
  async draftRun(id: string, input: { config?: GuardrailPolicyConfig; dataset_id?: string; cases?: GuardrailTestCaseInput[] } = {}): Promise<GuardrailDraftRun> {
    return this.http.post<GuardrailDraftRun>(`/v1/guardrail-policies/${encodeURIComponent(id)}/draft-run`, input);
  }

  /**
   * Replay the workspace's recent real messages (up to 400, from 1 to 30 days of stored traces) through a draft and the saved policy, and
   * report how many decisions change and in which direction. Nothing is saved. A workspace on minimal trace storage has none to replay.
   */
  async impact(id: string, input: { config?: GuardrailPolicyConfig; days?: number } = {}): Promise<GuardrailImpact> {
    return this.http.post<GuardrailImpact>(`/v1/guardrail-policies/${encodeURIComponent(id)}/impact`, input);
  }

  /**
   * Turn messages from an impact preview into test cases. Send ids and a verdict, never text: `right` expects what the draft decides,
   * `wrong` expects what the saved policy decides. Up to 100 at a time.
   */
  async markImpact(id: string, input: { config?: GuardrailPolicyConfig; marks: Array<{ message_id: string; verdict: 'right' | 'wrong' }> }): Promise<{ added: number; skipped: string[]; suite_id: string; dataset_id: string }> {
    return this.http.post(`/v1/guardrail-policies/${encodeURIComponent(id)}/impact/mark`, input);
  }

  /**
   * Move an existing policy to the defaults a new project starts with (email and phone flagged instead of redacted, typed replacement tags,
   * the middle mode while the checking service is down, retrieved passages scanned). By default only says what would change; pass
   * `apply: true` to save it, through the same publish gate and approval as any change. Only settings you have not chosen are changed.
   */
  async upgradeDefaults(id: string, input: { apply?: boolean; acknowledge_weakening?: boolean; weakening_reason?: string } = {}): Promise<GuardrailDefaultsUpgrade> {
    return this.http.post<GuardrailDefaultsUpgrade>(`/v1/guardrail-policies/${encodeURIComponent(id)}/upgrade-defaults`, input);
  }
}
