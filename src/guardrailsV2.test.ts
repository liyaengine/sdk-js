import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';
const seen: Array<{ method: string; path: string; body: unknown }> = [];
const ok = (data: unknown) => HttpResponse.json({ success: true, data });
const record = async (request: Request) => {
  const text = await request.text();
  seen.push({ method: request.method, path: new URL(request.url).pathname, body: text ? JSON.parse(text) : undefined });
};

const verdict = { passed: true, action: 'allow', categories: [], degraded: false, latency_ms: 3, issues: [] };
const usage = { items: 1, characters: 5, model_calls: 0, cost_usd: 0 };

const server = setupServer(
  http.post(`${BASE_URL}/v1/guardrails/check`, async ({ request }) => {
    await record(request.clone());
    const body = (await request.json()) as { items?: unknown[]; content?: string };
    if ((body.content ?? '').length > 200000) {
      return HttpResponse.json({ success: false, error: { code: 'CONTENT_TOO_LARGE', message: 'Too large.' } }, { status: 413 });
    }
    if (body.items) return ok({ results: body.items.map(() => verdict), usage: { ...usage, items: body.items.length } });
    return ok({ ...verdict, usage });
  }),
  http.get(`${BASE_URL}/v1/guardrail-policies/gate`, () => ok({ gate: { enabled: false, scope: 'critical', weakening: 'confirm' } })),
  http.put(`${BASE_URL}/v1/guardrail-policies/gate`, async ({ request }) => {
    await record(request.clone());
    return ok({ gate: { enabled: true, scope: 'critical', weakening: 'owner' } });
  }),
  http.get(`${BASE_URL}/v1/guardrail-policies/starter-packs`, () => ok({ packs: [{ id: 'floor', name: 'Safety floor', description: 'd', case_count: 30 }] })),
  http.post(`${BASE_URL}/v1/guardrail-policies/starter-packs/floor/import`, async ({ request }) => {
    await record(request.clone());
    return ok({ dataset: { id: 'ds1' }, suite: { id: 'su1' } });
  }),
  http.get(`${BASE_URL}/v1/guardrail-policies/p1/tests`, () => ok({ policy: { id: 'p1', name: 'P' }, suites: [], studio: { all: '/a', new_suite: '/b' }, starter_packs: [], gate: { enabled: false, scope: 'critical', weakening: 'off' } })),
  http.post(`${BASE_URL}/v1/guardrail-policies/p1/draft-run`, async ({ request }) => {
    await record(request.clone());
    return ok({ total: 3, evaluated: 3, passed: 2, failed: 1, critical_failed: 0, errors: 0, changed: 1, newly_failing: 1, newly_passing: 0, truncated: false, cases: [] });
  }),
  http.post(`${BASE_URL}/v1/guardrail-policies/p1/impact`, async ({ request }) => {
    await record(request.clone());
    return ok({ days: 7, replayed: 12, unchanged: 9, changed: 3, newly_stopped: 3, newly_allowed: 0, more_redactions: 0, fewer_redactions: 0, newly_flagged: 0, no_longer_flagged: 0, truncated: false, text_visible: true, examples: [] });
  }),
  http.post(`${BASE_URL}/v1/guardrail-policies/p1/impact/mark`, async ({ request }) => {
    await record(request.clone());
    return ok({ added: 1, skipped: [], suite_id: 's', dataset_id: 'd' });
  }),
  http.post(`${BASE_URL}/v1/guardrail-policies/p1/upgrade-defaults`, async ({ request }) => {
    await record(request.clone());
    return ok({ changes: ['Email is flagged instead of redacted'], applied: false, config: {} });
  }),
  http.post(`${BASE_URL}/v1/evals/suites`, async ({ request }) => {
    await record(request.clone());
    return HttpResponse.json({ success: true, data: { suite: { id: 'su2' } } }, { status: 201 });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => { server.resetHandlers(); seen.length = 0; });
afterAll(() => server.close());

const client = () => new LiyaEngine({ apiKey: 'k', baseUrl: BASE_URL });

describe('guardrails.check', () => {
  it('checks one text', async () => {
    const r = await client().guardrails.check({ stage: 'pre_llm', content: 'hello' });
    expect(r.action).toBe('allow');
    expect(r.usage.model_calls).toBe(0);
    expect(seen[0].body).toEqual({ stage: 'pre_llm', content: 'hello' });
  });
  it('checks many texts and returns verdicts in order', async () => {
    const r = await client().guardrails.checkMany({ stage: 'post_llm', items: ['a', 'b'], system_prompt: 'secret' });
    expect(r.results).toHaveLength(2);
    expect(r.usage.items).toBe(2);
    expect(seen[0].body).toMatchObject({ system_prompt: 'secret', items: ['a', 'b'] });
  });
  it('surfaces a too-large request', async () => {
    await expect(client().guardrails.check({ stage: 'pre_llm', content: 'x'.repeat(200001) })).rejects.toMatchObject({ code: 'CONTENT_TOO_LARGE' });
  });
});

describe('guardrail policy testing', () => {
  it('reads tests, runs a draft, previews impact and marks messages', async () => {
    const c = client().guardrailPolicies;
    expect((await c.tests('p1')).policy.id).toBe('p1');
    expect((await c.draftRun('p1', { config: { pre_llm: {} } })).newly_failing).toBe(1);
    expect((await c.impact('p1', { days: 7 })).changed).toBe(3);
    expect((await c.markImpact('p1', { marks: [{ message_id: 'm1', verdict: 'wrong' }] })).added).toBe(1);
    expect(seen.map(s => s.path)).toEqual(['/v1/guardrail-policies/p1/draft-run', '/v1/guardrail-policies/p1/impact', '/v1/guardrail-policies/p1/impact/mark']);
  });
  it('previews the defaults upgrade without applying it', async () => {
    const r = await client().guardrailPolicies.upgradeDefaults('p1');
    expect(r.applied).toBe(false);
    expect(r.changes).toHaveLength(1);
  });
  it('reads and sets the gate', async () => {
    const c = client().guardrailPolicies.gate;
    expect((await c.get()).weakening).toBe('confirm');
    expect((await c.set({ enabled: true, weakening: 'owner' })).enabled).toBe(true);
    expect(seen[0].body).toEqual({ enabled: true, weakening: 'owner' });
  });
  it('lists and imports starter packs', async () => {
    const c = client().guardrailPolicies.starterPacks;
    expect((await c.list())[0].id).toBe('floor');
    expect((await c.import('floor', { policyId: 'p1' })).suite?.id).toBe('su1');
  });
  it('creates an evaluation suite that targets a policy', async () => {
    await client().evaluations.suites.create({ name: 'Policy checks', target_type: 'guardrail_policy', policy_id: 'p1', dataset_id: 'd1' });
    expect(seen[0].body).toMatchObject({ target_type: 'guardrail_policy', policy_id: 'p1' });
  });
});
