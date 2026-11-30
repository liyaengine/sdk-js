import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';

const fixtureDomain = {
  id: 'dom_123',
  tenant_id: 'tenant_1',
  domain_key: 'billing',
  display_name: 'Billing',
  description: null,
  icon: '◆',
  color: '#6366f1',
  system_prompt: null,
  prompt_binding: null,
  context_enrichment_webhook_url: null,
  retrieval_scope: null,
  status: 'active',
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const fixtureIntent = {
  id: 'int_123',
  tenant_id: 'tenant_1',
  domain_key: 'billing',
  intent_key: 'refund-status',
  display_name: 'Refund Status',
  description: 'Answer refund status questions.',
  prompt_template: 'You are a billing assistant...',
  prompt_binding: null,
  output_schema: null,
  input_schema: null,
  guardrails_config: null,
  agent_config: null,
  execution_config: null,
  retrieval_config: null,
  cache_config: null,
  is_active: true,
  sort_order: 0,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const fixtureVersion = {
  id: 'ver_1',
  version_number: 1,
  changed_fields: ['prompt_template'],
  change_type: 'create',
  restored_from_version: null,
  created_by: null,
  actorName: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const server = setupServer(
  http.get(`${BASE_URL}/v1/domains`, () => HttpResponse.json({ success: true, data: { domains: [fixtureDomain] } })),
  http.post(`${BASE_URL}/v1/domains`, () => HttpResponse.json({ success: true, data: { domain: fixtureDomain } }, { status: 201 })),
  http.get(`${BASE_URL}/v1/domains/billing`, () =>
    HttpResponse.json({ success: true, data: { domain: { ...fixtureDomain, intents: [fixtureIntent], source_types: [] } } }),
  ),
  http.patch(`${BASE_URL}/v1/domains/billing`, () => HttpResponse.json({ success: true, data: { updated: 1 } })),
  http.delete(`${BASE_URL}/v1/domains/billing`, () => HttpResponse.json({ success: true, data: { deleted: 'billing' } })),
  http.post(`${BASE_URL}/v1/domains/billing/query`, () =>
    HttpResponse.json({ success: true, data: { results: [{ content: 'Refunds take 5-7 days.', score: 0.91 }], total: 1 } }),
  ),

  http.get(`${BASE_URL}/v1/domains/billing/intents`, () => HttpResponse.json({ success: true, data: { intents: [fixtureIntent] } })),
  http.get(`${BASE_URL}/v1/domains/billing/intents/refund-status`, () => HttpResponse.json({ success: true, data: { intent: fixtureIntent } })),
  http.post(`${BASE_URL}/v1/domains/billing/intents`, () => HttpResponse.json({ success: true, data: { intent: fixtureIntent } }, { status: 201 })),
  http.patch(`${BASE_URL}/v1/domains/billing/intents/refund-status`, () => HttpResponse.json({ success: true, data: { updated: 1 } })),
  http.delete(`${BASE_URL}/v1/domains/billing/intents/refund-status`, () => HttpResponse.json({ success: true, data: { deleted: 'refund-status' } })),

  http.get(`${BASE_URL}/v1/domains/billing/intents/refund-status/versions`, () => HttpResponse.json({ success: true, data: { versions: [fixtureVersion] } })),
  http.get(`${BASE_URL}/v1/domains/billing/intents/refund-status/versions/1`, () => HttpResponse.json({ success: true, data: { version: fixtureVersion } })),
  http.post(`${BASE_URL}/v1/domains/billing/intents/refund-status/versions/1/restore`, () => HttpResponse.json({ success: true, data: { intent: fixtureIntent } })),

  http.get(`${BASE_URL}/v1/domains/billing/sources`, () =>
    HttpResponse.json({ success: true, data: { sources: [{ id: 'src_1', tenant_id: 'tenant_1', domain_key: 'billing', slug: 'billing-faq', label: 'Billing FAQ', color: '#6366f1', created_at: '2026-01-01T00:00:00.000Z' }] } }),
  ),
  http.post(`${BASE_URL}/v1/domains/billing/sources`, () =>
    HttpResponse.json({ success: true, data: { sourceType: { id: 'src_new', tenant_id: 'tenant_1', domain_key: 'billing', slug: 'billing-faq', label: 'Billing FAQ', color: '#6366f1', created_at: '2026-01-01T00:00:00.000Z', domain_keys: ['billing'] } } }, { status: 201 }),
  ),
  http.delete(`${BASE_URL}/v1/domains/billing/sources/billing-faq`, () => HttpResponse.json({ success: true, data: { deleted: 'billing-faq' } })),
  http.post(`${BASE_URL}/v1/domains/billing/sources/billing-faq/docs`, () =>
    HttpResponse.json({ success: true, data: { document: { id: 'doc_1', name: 'faq.txt', chunks: 3, sizeKb: 2, uploadedAt: '2026-01-01T00:00:00.000Z' } } }, { status: 201 }),
  ),

  http.get(`${BASE_URL}/v1/intents`, () =>
    HttpResponse.json({
      success: true,
      data: { intents: [{ domain: 'billing', domainLabel: 'Billing', intent: 'refund-status', displayName: 'Refund Status', description: null, endpoint: '/v1/billing/refund-status', method: 'POST', inputSchema: {}, outputSchema: null }], total: 1 },
    }),
  ),

  http.post(`${BASE_URL}/v1/run`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.domain === 'chat') {
      return HttpResponse.json({
        success: true,
        data: {
          response: { content: 'Refunds take 5-7 days.', intent: 'answer_question', confidence: 0.92, sources: [], metadata: { guardrails_passed: true, grounding_verified: true, flags: [] } },
          session: { id: 'sess_1', turns: 1, memory_updated: true },
          execution: { steps: 3, latency_ms: 412, retrieval_ms: 80 },
        },
        metadata: { intent: 'answer_question', domain: 'chat', model_used: 'gpt-4o-mini', tokens_used: 120, cost_usd: 0.0012, latency_ms: 412, cached: false },
        usage: { requests_used: 11, tokens_used: 4820, requests_remaining: 989, tokens_remaining: 244_958 },
      });
    }
    return HttpResponse.json({
      success: true,
      data: { output: { answer: 'Refunds take 5-7 days.' }, session_id: 'sess_2', message_id: 'msg_1' },
      metadata: { intent: 'refund-status', domain: 'billing', model_used: 'gpt-4o-mini', tokens_used: 88, cost_usd: 0.0008, latency_ms: 301, cached: false },
      usage: { requests_used: 12, tokens_used: 4908, requests_remaining: 988, tokens_remaining: 244_870 },
    });
  }),

  http.post(`${BASE_URL}/v1/run/stream`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    if (!body.intent) {
      return HttpResponse.json({ success: false, error: { code: 'INVALID_INPUT', message: 'Missing required field: intent' } }, { status: 400 });
    }
    if (body.domain === 'locked-domain') {
      return HttpResponse.json({ success: false, error: { code: 'FEATURE_NOT_ENABLED', message: 'Custom domain packs are not available on your current plan.' } }, { status: 403 });
    }
    if (body.domain === 'legal-ops') {
      const customFrames = [
        { type: 'sources', sources: [{ doc: 'playbook', relevance: 0.81 }] },
        { type: 'token', delta: '{"overall_risk":' },
        { type: 'token', delta: '"high"}' },
        { type: 'done', session_id: 'sess_4', latency_ms: 900, input_tokens: 400, output_tokens: 9, cost_usd: 0.002, served_by: 'platform', stream_mode: 'live', structured: { overall_risk: 'high' }, confidence: 0.8 },
      ];
      return new HttpResponse(customFrames.map(f => `data: ${JSON.stringify(f)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    const frames = [
      { type: 'token', delta: 'Refunds ' },
      { type: 'token', delta: 'take 5-7 days.' },
      { type: 'done', session_id: 'sess_3', latency_ms: 300, input_tokens: 40, output_tokens: 12, cost_usd: 0.0005, served_by: 'platform' },
    ];
    const sse = frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join('');
    return new HttpResponse(sse, { headers: { 'Content-Type': 'text/event-stream' } });
  }),

  http.get(`${BASE_URL}/v1/domains/shipping-support/tools`, () =>
    HttpResponse.json({
      success: true,
      data: {
        platform_tools: [{ name: 'document_search', description: 'Search the knowledge base', enabled: true }],
        custom_tools: [{
          name: 'lookup_order', display_name: 'Order Lookup', description: 'Looks up a real order by number',
          endpoint_url: 'https://fernbankoutdoor.com/api/liya-tools/lookup-order', auth_type: 'api_key', auth_configured: true,
        }],
        web_search_configured: false,
      },
    }),
  ),
  http.patch(`${BASE_URL}/v1/domains/shipping-support/tools`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({
      success: true,
      data: {
        tools_config: {
          enabled_platform_tools: body.enabled_platform_tools ?? [],
          custom_tools: [{
            name: 'lookup_order', display_name: 'Order Lookup', description: 'Looks up a real order by number',
            endpoint_url: 'https://fernbankoutdoor.com/api/liya-tools/lookup-order', auth_type: 'api_key', auth_configured: true,
          }],
          web_search_configured: false,
        },
      },
    });
  }),
  http.post(`${BASE_URL}/v1/domains/shipping-support/tools/test`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.tool_name === 'does-not-exist') {
      return HttpResponse.json({ success: false, error: { code: 'TOOL_NOT_FOUND', message: "Custom tool 'does-not-exist' not found." } }, { status: 404 });
    }
    return HttpResponse.json({
      success: true,
      data: { status_code: 200, ok: true, body: { order_status: 'shipped', eta_days: 2 }, latency_ms: 42 },
    });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function client(): LiyaEngine {
  return new LiyaEngine({ apiKey: 'liya_test_key', baseUrl: BASE_URL });
}

describe('domains', () => {
  it('lists, creates, gets (with nested intents), updates, and deletes', async () => {
    const domains = await client().domains.list();
    expect(domains).toHaveLength(1);

    const created = await client().domains.create({ domain_key: 'billing', display_name: 'Billing', status: 'draft' });
    expect(created.domain_key).toBe('billing');

    const fetched = await client().domains.get('billing');
    expect(fetched.intents).toHaveLength(1);

    const updated = await client().domains.update('billing', { display_name: 'Billing Support', status: 'active' });
    expect(updated.updated).toBe(1);

    await expect(client().domains.delete('billing')).resolves.toBeUndefined();
  });

  it('queries a domain directly', async () => {
    const result = await client().domains.query('billing', { query: 'refund timeline' });
    expect(result.total).toBe(1);
    expect(result.results[0].content).toContain('5-7 days');
  });

  it('uploads a document to a domain source', async () => {
    const doc = await client().domains.uploadDocument('billing', 'billing-faq', { fileBase64: 'aGVsbG8=', fileName: 'faq.txt' });
    expect(doc.chunks).toBe(3);
  });
});

describe('domains.intents', () => {
  it('lists, gets one, creates, updates, and deletes an intent', async () => {
    const intents = await client().domains.intents.list('billing');
    expect(intents).toHaveLength(1);

    const fetched = await client().domains.intents.get('billing', 'refund-status');
    expect(fetched.intent_key).toBe('refund-status');

    const created = await client().domains.intents.create('billing', {
      intent_key: 'refund-status', display_name: 'Refund Status', description: 'Answer refund status questions.',
      prompt_template: 'You are a billing assistant...',
    });
    expect(created.intent_key).toBe('refund-status');

    const updated = await client().domains.intents.update('billing', 'refund-status', {
      display_name: 'Refund Status v2', agent_config: { enabled: true, max_steps: 3 }, sort_order: 2,
    });
    expect(updated.updated).toBe(1);

    await expect(client().domains.intents.delete('billing', 'refund-status')).resolves.toBeUndefined();
  });

  it('creates an intent bound to a Prompt Studio library version instead of inline text', async () => {
    const created = await client().domains.intents.create('billing', {
      intent_key: 'refund-status', display_name: 'Refund Status', description: 'Answer refund status questions.',
      prompt_binding: { kind: 'library_version', prompt_id: 'prompt_1', version_id: 'version_2', content_hash: `sha256:${'a'.repeat(64)}` },
    });
    expect(created.intent_key).toBe('refund-status');
  });
});

describe('domains.intents.versions', () => {
  it('lists, gets, and restores a version', async () => {
    const versions = await client().domains.intents.versions.list('billing', 'refund-status');
    expect(versions).toHaveLength(1);
    expect(versions[0].change_type).toBe('create');

    const version = await client().domains.intents.versions.get('billing', 'refund-status', 1);
    expect(version.version_number).toBe(1);

    const restored = await client().domains.intents.versions.restore('billing', 'refund-status', 1);
    expect(restored.intent_key).toBe('refund-status');
  });
});

describe('domains.sources', () => {
  it('lists, creates, and deletes a source', async () => {
    const sources = await client().domains.sources.list('billing');
    expect(sources).toHaveLength(1);

    const created = await client().domains.sources.create('billing', { slug: 'billing-faq', label: 'Billing FAQ' });
    expect(created.slug).toBe('billing-faq');

    await expect(client().domains.sources.delete('billing', 'billing-faq')).resolves.toBeUndefined();
  });
});

describe('intents.listAll', () => {
  it('returns the flat cross-domain catalog', async () => {
    const catalog = await client().intents.listAll();
    expect(catalog).toHaveLength(1);
    expect(catalog[0].domain).toBe('billing');
  });
});

describe('intents.run', () => {
  it('returns the full envelope — data, metadata, and usage as siblings, not just data', async () => {
    const result = await client().intents.run({ domain: 'billing', intent: 'refund-status', message: 'How long do refunds take?' });
    expect(result.data).toEqual({ output: { answer: 'Refunds take 5-7 days.' }, session_id: 'sess_2', message_id: 'msg_1' });
    expect(result.metadata).toMatchObject({ model_used: 'gpt-4o-mini', tokens_used: 88 });
    expect(result.usage).toMatchObject({ requests_remaining: 988 });
  });

  it('returns ChatRunData-shaped data for the chat domain', async () => {
    const result = await client().intents.run({ domain: 'chat', intent: 'answer_question', message: 'hi' });
    expect(result.data).toHaveProperty('response.content', 'Refunds take 5-7 days.');
    expect(result.data).toHaveProperty('session.id', 'sess_1');
  });
});

describe('intents.run structured answers', () => {
  it('types the parsed output of an intent with an output schema, next to the text', async () => {
    server.use(
      http.post(`${BASE_URL}/v1/run`, () => HttpResponse.json({
        success: true,
        data: {
          response: { content: '{"category":"duplicate"}', structured: { category: 'duplicate' }, intent: 'classify', confidence: 0.9, sources: [], metadata: { guardrails_passed: true, grounding_verified: true, flags: [] } },
          session: { id: 's1', turns: 1, memory_updated: false }, execution: { steps: 3, latency_ms: 10, retrieval_ms: 0 },
        },
      })),
    );
    const result = await client().intents.run({ domain: 'd', intent: 'classify', input: { user_id: 'u1', message: 'x' } });
    if (!('response' in result.data)) throw new Error('expected an intent answer');
    expect(result.data.response.structured?.category).toBe('duplicate');
  });
});

describe('intents.stream', () => {
  it('yields token frames in order, ending with a done frame', async () => {
    const events = [];
    for await (const event of client().intents.stream({ domain: 'chat', intent: 'answer_question', message: 'hi' })) {
      events.push(event);
    }
    expect(events).toEqual([
      { type: 'token', delta: 'Refunds ' },
      { type: 'token', delta: 'take 5-7 days.' },
      { type: 'done', session_id: 'sess_3', latency_ms: 300, input_tokens: 40, output_tokens: 12, cost_usd: 0.0005, served_by: 'platform' },
    ]);
  });

  it('streams a custom-domain intent: sources, tokens, then done with structured output', async () => {
    const events = [];
    for await (const event of client().intents.stream({ domain: 'legal-ops', intent: 'review-contract', message: 'Review this NDA' })) {
      events.push(event);
    }
    expect(events.map(e => e.type)).toEqual(['sources', 'token', 'token', 'done']);
    const done = events[3];
    expect(done.type === 'done' && done.structured).toEqual({ overall_risk: 'high' });
    expect(done.type === 'done' && done.stream_mode).toBe('live');
  });

  it('throws a typed LiyaEngineAPIError for a pre-flight rejection, without yielding any events', async () => {
    const events = [];
    await expect(async () => {
      for (;;) {
        const { value, done } = await client().intents.stream({ domain: 'locked-domain', intent: 'anything' }).next();
        if (done) break;
        events.push(value);
      }
    }).rejects.toMatchObject({ name: 'LiyaEngineAPIError', code: 'FEATURE_NOT_ENABLED', status: 403 });
    expect(events).toHaveLength(0);
  });
});

describe('domains.tools', () => {
  it('gets the tool catalog — custom tools masked, no auth_value', async () => {
    const config = await client().domains.tools.get('shipping-support');
    expect(config.platform_tools[0].name).toBe('document_search');
    expect(config.custom_tools[0].auth_configured).toBe(true);
    expect(config.custom_tools[0]).not.toHaveProperty('auth_value');
  });

  it('updates the tool catalog, replacing custom_tools', async () => {
    const { tools_config } = await client().domains.tools.update('shipping-support', {
      custom_tools: [{
        name: 'lookup_order', display_name: 'Order Lookup', description: 'Looks up a real order by number',
        endpoint_url: 'https://fernbankoutdoor.com/api/liya-tools/lookup-order', auth_type: 'api_key', auth_value: 'sk_live_...',
      }],
    });
    expect(tools_config.custom_tools[0].name).toBe('lookup_order');
  });

  it('dispatches a real request via test() and returns the endpoint response', async () => {
    const result = await client().domains.tools.test('shipping-support', 'lookup_order', { order_number: 'A1092' });
    expect(result).toEqual({ status_code: 200, ok: true, body: { order_status: 'shipped', eta_days: 2 }, latency_ms: 42 });
  });

  it('throws a typed LiyaEngineAPIError for an unknown tool name', async () => {
    await expect(client().domains.tools.test('shipping-support', 'does-not-exist')).rejects.toMatchObject({
      name: 'LiyaEngineAPIError', code: 'TOOL_NOT_FOUND', status: 404,
    });
  });
});
