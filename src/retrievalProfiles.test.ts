import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';

const config = { search_mode: 'hybrid', top_k: 4, min_similarity: 0.8, semantic_weight: 0.45, fusion_algorithm: 'rrf', rerank: true };
const profile = { id: 'p1', name: 'Policy answers', description: null, config, is_default: false, collection_count: 2, created_at: '2026-01-01', updated_at: '2026-01-01' };

let body: unknown;
const server = setupServer(
  http.get(`${BASE_URL}/v1/retrieval-profiles`, () => HttpResponse.json({ success: true, data: { profiles: [profile] } })),
  http.get(`${BASE_URL}/v1/retrieval-profiles/p1`, () => HttpResponse.json({ success: true, data: { profile } })),
  http.post(`${BASE_URL}/v1/retrieval-profiles/preview`, async ({ request }) => {
    body = await request.json();
    return HttpResponse.json({ success: true, data: {
      applied: { config, source: 'draft', profile: null },
      results: [{ rank: 1, content: 'Refunds within 30 days', similarity: 0.9, meaning_score: 0.9, keyword_score: 3, rerank_score: 0.8, found_by: ['meaning', 'keywords'], document: { id: 'd1', name: 'Refunds', category: 'policy' }, collections: [{ slug: 'h', label: 'Handbook' }] }],
      metrics: { latency_ms: 90, returned: 1, top_similarity: 0.9, lowest_similarity: 0.9, documents_searched: 3, collections_searched: 2, reranked: true },
    } });
  }),
  http.post(`${BASE_URL}/v1/retrieval-profiles`, async ({ request }) => {
    body = await request.json();
    const input = body as { name: string };
    if (input.name === 'dup') return HttpResponse.json({ success: false, error: { code: 'PROFILE_NAME_TAKEN', message: 'A retrieval profile named "dup" already exists.' } }, { status: 409 });
    return HttpResponse.json({ success: true, data: { profile } }, { status: 201 });
  }),
  http.patch(`${BASE_URL}/v1/retrieval-profiles/p1`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ success: true, data: { profile } }); }),
  http.delete(`${BASE_URL}/v1/retrieval-profiles/p1`, () => HttpResponse.json({ success: true, data: { id: 'p1', collections_reset: 2 } })),
  http.post(`${BASE_URL}/v1/collections/query`, async ({ request }) => {
    body = await request.json();
    return HttpResponse.json({ success: true, data: { results: [], total: 0, retrieval: { profile: { id: 'p1', name: 'Policy answers' }, source: 'request' } } });
  }),
  http.patch(`${BASE_URL}/v1/collections/c1`, async ({ request }) => {
    body = await request.json();
    return HttpResponse.json({ success: true, data: { collection: { id: 'c1', retrieval_profile_id: 'p1' } } });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => { server.resetHandlers(); body = undefined; });
afterAll(() => server.close());

const client = () => new LiyaEngine({ apiKey: 'liya_test', baseUrl: BASE_URL, maxRetries: 0 });

describe('retrievalProfiles', () => {
  it('lists and gets profiles', async () => {
    expect((await client().retrievalProfiles.list())[0].config.top_k).toBe(4);
    expect((await client().retrievalProfiles.get('p1')).name).toBe('Policy answers');
  });

  it('creates with only the settings you pass, and surfaces a duplicate name', async () => {
    const p = await client().retrievalProfiles.create({ name: 'Policy answers', config: { top_k: 4 }, is_default: false });
    expect(body).toEqual({ name: 'Policy answers', config: { top_k: 4 }, is_default: false });
    expect(p.id).toBe('p1');
    await expect(client().retrievalProfiles.create({ name: 'dup' })).rejects.toMatchObject({ status: 409, code: 'PROFILE_NAME_TAKEN' });
  });

  it('updates, and clears a description with null', async () => {
    await client().retrievalProfiles.update('p1', { description: null, is_default: true });
    expect(body).toEqual({ description: null, is_default: true });
  });

  it('deletes and reports how many collections fell back', async () => {
    expect(await client().retrievalProfiles.delete('p1')).toEqual({ id: 'p1', collections_reset: 2 });
  });

  it('previews unsaved settings against real content and explains each passage', async () => {
    const out = await client().retrievalProfiles.preview({ query: 'refund window', config: { top_k: 3 } });
    expect(body).toEqual({ query: 'refund window', config: { top_k: 3 } });
    expect(out.applied.source).toBe('draft');
    expect(out.results[0]).toMatchObject({ meaning_score: 0.9, found_by: ['meaning', 'keywords'], document: { name: 'Refunds' } });
    expect(out.metrics.reranked).toBe(true);
  });

  it('collections.query takes a profile_id and reports which settings ran', async () => {
    const out = await client().collections.query({ query: 'q', profile_id: 'p1' });
    expect(body).toEqual({ query: 'q', profile_id: 'p1' });
    expect(out.retrieval).toEqual({ profile: { id: 'p1', name: 'Policy answers' }, source: 'request' });
  });

  it('collections.update sets and clears a collection\'s profile', async () => {
    await client().collections.update('c1', { retrieval_profile_id: 'p1' });
    expect(body).toEqual({ retrieval_profile_id: 'p1' });
    await client().collections.update('c1', { retrieval_profile_id: null });
    expect(body).toEqual({ retrieval_profile_id: null });
  });
});
