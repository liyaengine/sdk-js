import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';
const stats = { count: 6, avg_words: 190, min_words: 120, max_words: 200 };

let body: unknown;
const server = setupServer(
  http.post(`${BASE_URL}/v1/documents`, async ({ request }) => {
    body = await request.json();
    return HttpResponse.json({ success: true, data: { id: 'd1', name: 'a.txt', category: 'document', chunks: 3, sizeKb: 1, embeddingModel: 'text-embedding-3-small', uploadedAt: '2026-01-01', collections: [], indexing: { strategy: 'fixed', chunk_size: 500, source: 'upload', description: '500-word passages' } } }, { status: 201 });
  }),
  http.post(`${BASE_URL}/v1/documents/jobs/file`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ success: true, data: { jobId: 'j1', status: 'pending' } }, { status: 202 }); }),
  http.post(`${BASE_URL}/v1/documents/jobs/url`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ success: true, data: { jobId: 'j2', status: 'pending' } }, { status: 202 }); }),
  http.post(`${BASE_URL}/v1/documents/indexing/preview`, async ({ request }) => {
    body = await request.json();
    return HttpResponse.json({ success: true, data: { options: { strategy: 'fixed', chunk_size: 200 }, description: '200-word passages', stats, samples: [{ index: 0, words: 200, text: 'First' }], current: { stats: { count: 3, avg_words: 380, min_words: 300, max_words: 400 }, description: '500-word passages' }, approximate: false, uses_embeddings: false } });
  }),
  http.post(`${BASE_URL}/v1/documents/d1/reindex`, async ({ request }) => {
    body = await request.json();
    const confirmed = (body as { confirm_replace_edits?: boolean }).confirm_replace_edits;
    if (!confirmed) return HttpResponse.json({ success: false, error: { code: 'EDITS_WOULD_BE_REPLACED', message: '2 passages have been corrected.' } }, { status: 409 });
    return HttpResponse.json({ success: true, data: { id: 'd1', chunks: 6, previous_chunks: 3, approximate: false, indexing: { strategy: 'fixed', chunk_size: 200, source: 'upload', description: '200-word passages' } } });
  }),
  http.post(`${BASE_URL}/v1/documents/crawled/reindex`, () =>
    HttpResponse.json({ success: false, error: { code: 'NOT_REINDEXABLE', message: 'This document was added from a website.' } }, { status: 409 })),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => { server.resetHandlers(); body = undefined; });
afterAll(() => server.close());

const client = () => new LiyaEngine({ apiKey: 'liya_test', baseUrl: BASE_URL, maxRetries: 0 });

describe('document indexing', () => {
  it('uploads with a chosen split and reports how it was split', async () => {
    const doc = await client().documents.upload({ fileBase64: 'aGk=', fileName: 'a.txt', indexing: { strategy: 'fixed', chunk_size: 500 } });
    expect(body).toMatchObject({ indexing: { strategy: 'fixed', chunk_size: 500 } });
    expect(doc.indexing).toMatchObject({ source: 'upload', description: '500-word passages' });
  });

  it('passes indexing on file and URL jobs', async () => {
    await client().documents.jobs.createFileJob({ fileBase64: 'aGk=', fileName: 'a.txt', indexing: { strategy: 'semantic' } });
    expect(body).toMatchObject({ indexing: { strategy: 'semantic' } });
    await client().documents.jobs.createUrlJob({ url: 'https://a.com', indexing: { strategy: 'sliding_window', chunk_size: 300, chunk_overlap: 50 } });
    expect(body).toMatchObject({ indexing: { strategy: 'sliding_window', chunk_size: 300, chunk_overlap: 50 } });
  });

  it('previews an indexed document against how it is split now', async () => {
    const p = await client().documents.previewIndexing({ document_id: 'd1', indexing: { strategy: 'fixed', chunk_size: 200 } });
    expect(body).toEqual({ document_id: 'd1', indexing: { strategy: 'fixed', chunk_size: 200 } });
    expect(p.stats.count).toBe(6);
    expect(p.current?.stats.count).toBe(3);
  });

  it('previews a file you have not uploaded, defaulting to the built-in splitter', async () => {
    await client().documents.previewIndexing({ file_base64: 'aGk=', file_name: 'a.txt' });
    expect(body).toEqual({ file_base64: 'aGk=', file_name: 'a.txt', indexing: {} });
  });

  it('re-indexes, and asks for confirmation before replacing corrected passages', async () => {
    await expect(client().documents.reindex('d1', { indexing: { strategy: 'fixed', chunk_size: 200 } })).rejects.toMatchObject({ status: 409, code: 'EDITS_WOULD_BE_REPLACED' });
    const r = await client().documents.reindex('d1', { indexing: { strategy: 'fixed', chunk_size: 200 }, confirm_replace_edits: true });
    expect(r).toMatchObject({ previous_chunks: 3, chunks: 6, indexing: { description: '200-word passages' } });
  });

  it('surfaces NOT_REINDEXABLE for a document added from a website', async () => {
    await expect(client().documents.reindex('crawled', { indexing: {} })).rejects.toMatchObject({ status: 409, code: 'NOT_REINDEXABLE' });
  });
});
