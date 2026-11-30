import type { HttpClient } from '../http.js';
import type { GuardrailPolicyConfig } from './guardrailPolicies.js';

export type GuardrailTemplateId =
  | 'general-customer'
  | 'general-staff'
  | 'financial-customer'
  | 'financial-staff'
  | 'healthcare-member'
  | 'healthcare-staff'
  | (string & {});

/** One setting a template wants, as a person would read it ("How injection is judged": "Balanced"). */
export interface GuardrailTemplateSetting {
  id: string;
  label: string;
  value: string;
}

export interface GuardrailTemplate {
  id: GuardrailTemplateId;
  industry: 'general' | 'financial_services' | 'healthcare' | (string & {});
  /** Members and patients are `customer`: the person on the other end is the public. */
  audience: 'customer' | 'staff' | (string & {});
  name: string;
  description: string;
  settings: GuardrailTemplateSetting[];
  /** Topics the template adds to a policy's blocked list. */
  topics: string[];
  /** A suggested reply for blocked requests, when the template has one. */
  reply_hint: string | null;
  /** Workspace-wide settings the template recommends but cannot change itself (they are changed in Settings). */
  workspace_settings: Array<'redact_financial_identifiers' | 'redact_healthcare_identifiers' | (string & {})>;
}

export interface GuardrailTemplateChange {
  id: string;
  label: string;
  from: string;
  to: string;
}

export interface GuardrailTemplatePreview {
  template_id: GuardrailTemplateId;
  /** The settings with the template applied: pass it as `config` to `guardrailPolicies.create()`. */
  config: GuardrailPolicyConfig;
  /** What applying the template changes, setting by setting. */
  changes: GuardrailTemplateChange[];
  /** How many of the template's settings the starting config already had. */
  already_set: number;
  topics_added: string[];
  topics_already_blocked: string[];
}

/**
 * Industry and audience starting points for a guardrail policy. Previewing never saves anything:
 * create a policy from `preview.config` to apply it, then `guardrailPolicies.attach()` it.
 */
export class GuardrailTemplatesResource {
  constructor(private readonly http: HttpClient) {}

  async list(): Promise<GuardrailTemplate[]> {
    const { templates } = await this.http.get<{ templates: GuardrailTemplate[] }>('/v1/guardrail-templates');
    return templates;
  }

  /**
   * What the template would change. Pass an existing policy's `config` to preview against it;
   * omit it to preview against the defaults.
   */
  async preview(id: GuardrailTemplateId, config: GuardrailPolicyConfig = {}): Promise<GuardrailTemplatePreview> {
    const { preview } = await this.http.post<{ preview: GuardrailTemplatePreview }>(
      `/v1/guardrail-templates/${encodeURIComponent(id)}/preview`,
      { config },
    );
    return preview;
  }
}
