import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';
const run = { id: 'r1', status: 'completed', trigger: 'automatic', started_at: '2026-11-30T10:00:00Z', completed_at: '2026-11-30T10:00:42Z', added: 3, updated: 2, unchanged: 40, removed: 1, failed: 0, truncated: false, error_message: null, problems: [] };
const source = { id: 's1', name: 'Support articles', provider: 'postgres', status: 'synced', error_message: null, location: 'db.example.com / kb / articles', config: { host: 'db.example.com' }, has_secret: true, collection_ids: ['c1'], category: null, indexing: null, frequency: 'daily', delete_missing: true, next_sync_at: null, last_synced_at: null, doc_count: 45, syncing: false, created_at: '2026-11-01', last_run: run };

let body: unknown;
let url: string | undefined;
const server = setupServer(
  http.get(`${BASE_URL}/v1/data-sources`, () => HttpResponse.json({ success: true, data: { data_sources: [source] } })),
  http.get(`${BASE_URL}/v1/data-sources/s1`, () => HttpResponse.json({ success: true, data: { data_source: source } })),
  http.post(`${BASE_URL}/v1/data-sources/test`, async ({ request }) => {
    body = await request.json();
    return HttpResponse.json({ success: true, data: { ok: false, message: 'The database rejected the user name or password.', preview: [] } });
  }),
  http.post(`${BASE_URL}/v1/data-sources`, async ({ request }) => {
    body = await request.json();
    if ((body as { name: string }).name === 'dup') return HttpResponse.json({ success: false, error: { code: 'DATA_SOURCE_NAME_TAKEN', message: 'taken' } }, { status: 409 });
    return HttpResponse.json({ success: true, data: { data_source: source } }, { status: 201 });
  }),
  http.patch(`${BASE_URL}/v1/data-sources/s1`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ success: true, data: { data_source: source } }); }),
  http.delete(`${BASE_URL}/v1/data-sources/s1`, ({ request }) => { url = request.url; return HttpResponse.json({ success: true, data: { id: 's1', documents_deleted: 0, documents_kept: 45 } }); }),
  http.post(`${BASE_URL}/v1/data-sources/s1/sync`, () => HttpResponse.json({ success: true, data: { started: true } }, { status: 202 })),
  http.post(`${BASE_URL}/v1/data-sources/busy/sync`, () => HttpResponse.json({ success: false, error: { code: 'SYNC_IN_PROGRESS', message: 'already syncing' } }, { status: 409 })),
  http.get(`${BASE_URL}/v1/data-sources/s1/runs`, ({ request }) => { url = request.url; return HttpResponse.json({ success: true, data: { runs: [run] } }); }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => { server.resetHandlers(); body = undefined; url = undefined; });
afterAll(() => server.close());

const client = () => new LiyaEngine({ apiKey: 'liya_test', baseUrl: BASE_URL, maxRetries: 0 });

describe('dataSources', () => {
  it('lists and gets sources, and never sees credentials', async () => {
    const all = await client().dataSources.list();
    expect(all[0]).toMatchObject({ name: 'Support articles', has_secret: true, doc_count: 45 });
    expect(JSON.stringify(all)).not.toMatch(/password/i);
    expect((await client().dataSources.get('s1')).last_run?.added).toBe(3);
  });

  it('creates a source with its credentials, and surfaces a duplicate name', async () => {
    await client().dataSources.create({ provider: 'postgres', name: 'Support articles', config: { host: 'db.example.com', table: 'articles', id_field: 'id' }, secret: { password: 'pw' }, frequency: 'daily', collection_ids: ['c1'] });
    expect(body).toMatchObject({ provider: 'postgres', secret: { password: 'pw' }, frequency: 'daily', collection_ids: ['c1'] });
    await expect(client().dataSources.create({ provider: 'web_crawl', name: 'dup', config: { url: 'https://a.com' } })).rejects.toMatchObject({ status: 409, code: 'DATA_SOURCE_NAME_TAKEN' });
  });

  it('a failed connection test returns ok:false with the reason, it does not throw', async () => {
    const r = await client().dataSources.test({ provider: 'postgres', config: { host: 'x' }, secret: { password: 'bad' }, sample: 2 });
    expect(body).toMatchObject({ provider: 'postgres', sample: 2 });
    expect(r).toEqual({ ok: false, message: 'The database rejected the user name or password.', preview: [] });
  });

  it('updates, syncing and reading history', async () => {
    await client().dataSources.update('s1', { frequency: 'weekly', indexing: null });
    expect(body).toEqual({ frequency: 'weekly', indexing: null });
    expect(await client().dataSources.sync('s1')).toEqual({ started: true });
    await expect(client().dataSources.sync('busy')).rejects.toMatchObject({ status: 409, code: 'SYNC_IN_PROGRESS' });
    expect((await client().dataSources.runs('s1', { limit: 5 }))[0]).toMatchObject({ added: 3, removed: 1, truncated: false });
    expect(url).toContain('limit=5');
  });

  it('delete keeps the documents unless asked', async () => {
    expect((await client().dataSources.delete('s1')).documents_kept).toBe(45);
    expect(url).toContain('delete_documents=false');
    await client().dataSources.delete('s1', { deleteDocuments: true });
    expect(url).toContain('delete_documents=true');
  });
});
