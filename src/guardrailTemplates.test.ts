import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';

const template = {
  id: 'healthcare-member', industry: 'healthcare', audience: 'customer', name: 'Healthcare · member facing',
  description: 'For assistants that talk to members and patients.',
  settings: [{ id: 'pii_mode', label: 'PII mode', value: 'Redact' }],
  topics: ['diagnose my symptoms'], reply_hint: 'Call your doctor.', workspace_settings: ['redact_healthcare_identifiers'],
};
const preview = {
  template_id: 'healthcare-member', config: { pre_llm: { content_policy: { injection_mode: 'balanced', blocked_topics: ['diagnose my symptoms'] } } },
  changes: [{ id: 'injection_mode', label: 'How injection is judged', from: 'Standard', to: 'Balanced' }],
  already_set: 3, topics_added: ['diagnose my symptoms'], topics_already_blocked: [],
};

let previewBody: unknown;
const server = setupServer(
  http.get(`${BASE_URL}/v1/guardrail-templates`, () => HttpResponse.json({ success: true, data: { templates: [template] } })),
  http.post(`${BASE_URL}/v1/guardrail-templates/healthcare-member/preview`, async ({ request }) => {
    previewBody = await request.json();
    return HttpResponse.json({ success: true, data: { preview } });
  }),
  http.post(`${BASE_URL}/v1/guardrail-templates/ghost/preview`, () =>
    HttpResponse.json({ success: false, error: { code: 'TEMPLATE_NOT_FOUND', message: 'There is no guardrail template with that id.' } }, { status: 404 })),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => { server.resetHandlers(); previewBody = undefined; });
afterAll(() => server.close());

const client = () => new LiyaEngine({ apiKey: 'liya_test', baseUrl: BASE_URL, maxRetries: 0 });

describe('guardrailTemplates', () => {
  it('lists the templates', async () => {
    const templates = await client().guardrailTemplates.list();
    expect(templates).toHaveLength(1);
    expect(templates[0].workspace_settings).toEqual(['redact_healthcare_identifiers']);
  });

  it('previews against the defaults when no config is given, and returns a config ready for guardrailPolicies.create()', async () => {
    const p = await client().guardrailTemplates.preview('healthcare-member');
    expect(previewBody).toEqual({ config: {} });
    expect(p.changes[0]).toMatchObject({ id: 'injection_mode', from: 'Standard', to: 'Balanced' });
    expect(p.config.pre_llm?.content_policy?.injection_mode).toBe('balanced');
  });

  it('previews against a policy config when one is passed', async () => {
    await client().guardrailTemplates.preview('healthcare-member', { pre_llm: { input_fields: { scan: false } } });
    expect(previewBody).toEqual({ config: { pre_llm: { input_fields: { scan: false } } } });
  });

  it('throws the API error for an unknown template', async () => {
    await expect(client().guardrailTemplates.preview('ghost')).rejects.toMatchObject({ status: 404, code: 'TEMPLATE_NOT_FOUND' });
  });
});
