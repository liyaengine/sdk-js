import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine, LiyaEngineAPIError, attachmentFromBytes } from './index.js';
import type { RunAttachment } from './index.js';

const BASE_URL = 'https://api.test.liyaengine.ai';
let sent: any;
let auth: string | null = null;

const provenance = { file_name: 'lab.jpg', format: 'image', ai_read_pages: [1], warnings: ['Text was transcribed from this image with AI. Spot-check it for accuracy.'], second_read: 'checked', document_id: 'doc_1', retained_until: '2026-12-15T10:00:00.000Z' };
const original = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x10]);

const server = setupServer(
  http.post(`${BASE_URL}/v1/agents/care-assistant/run`, async ({ request }) => {
    sent = await request.json();
    return HttpResponse.json({ success: true, data: { run_id: 'run_1', session_id: 's1', history_truncated: false, status: 'completed', output: 'HbA1c is high.', steps: 1, total_cost: 0.01, total_latency_ms: 900, attachments: [provenance] } });
  }),
  http.post(`${BASE_URL}/v1/agents/closed/run`, () => HttpResponse.json({ success: false, error: { code: 'DOCUMENTS_NOT_ACCEPTED', message: 'This agent does not accept documents.' } }, { status: 422 })),
  http.post(`${BASE_URL}/v1/run`, async ({ request }) => {
    sent = await request.json();
    return HttpResponse.json({ success: true, data: { output: 'ok' }, metadata: { intent: 'extract', domain: 'clinical-ops', model_used: 'm', tokens_used: 1, cost_usd: 0, latency_ms: 1, cached: false, attachments: [provenance] } });
  }),
  http.get(`${BASE_URL}/v1/agents/care-assistant/runs/run_1/documents`, () => HttpResponse.json({ success: true, data: { documents: [{ id: 'doc_1', file_name: 'lab.jpg', mime_type: 'image/jpeg', size_bytes: 7, pages: null, ai_read_pages: [1], provenance, created_at: '2026-12-14T10:00:00.000Z', expires_at: '2026-12-15T10:00:00.000Z' }] } })),
  http.get(`${BASE_URL}/v1/agents/care-assistant/runs/run_1/documents/doc_1`, ({ request }) => {
    auth = request.headers.get('authorization');
    return new HttpResponse(original, { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Content-Disposition': 'attachment; filename="lab.jpg"' } });
  }),
  http.get(`${BASE_URL}/v1/agents/care-assistant/runs/run_1/documents/gone`, () => HttpResponse.json({ success: false, error: { code: 'DOCUMENT_NOT_FOUND', message: "Document 'gone' was not found, or has expired." } }, { status: 404 })),
  http.delete(`${BASE_URL}/v1/agents/care-assistant/runs/run_1/documents/doc_1`, ({ request }) => { sent = { deleted: request.url }; return HttpResponse.json({ success: true, data: { deleted: true } }); }),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => { server.resetHandlers(); sent = undefined; });
afterAll(() => server.close());

const client = () => new LiyaEngine({ apiKey: 'liya_test', baseUrl: BASE_URL, maxRetries: 0 });

it('attachmentFromBytes encodes bytes as base64, including large and binary content', () => {
  const att = attachmentFromBytes('scan.pdf', original);
  expect(att).toEqual({ file_name: 'scan.pdf', file_base64: Buffer.from(original).toString('base64') });
  const big = new Uint8Array(200_000).map((_, i) => i % 251);
  expect(attachmentFromBytes('big.bin', big).file_base64).toBe(Buffer.from(big).toString('base64'));
  expect(attachmentFromBytes('ab.png', original.buffer.slice(0) as ArrayBuffer).file_base64).toBe(Buffer.from(original).toString('base64'));
});

it('sends attachments in an agent run and returns what the run made of them', async () => {
  const attachments: RunAttachment[] = [attachmentFromBytes('lab.jpg', original)];
  const result = await client().agents.run('care-assistant', { input: { message: 'Explain this', user_id: 'p1', attachments } });
  expect(sent.input.attachments).toEqual(attachments);
  expect(result.attachments?.[0]).toMatchObject({ file_name: 'lab.jpg', ai_read_pages: [1], second_read: 'checked', document_id: 'doc_1' });
});

it('throws the documents refusal as an API error with its code', async () => {
  await expect(client().agents.run('closed', { input: { message: 'x', attachments: [attachmentFromBytes('a.pdf', original)] } }))
    .rejects.toMatchObject({ status: 422, code: 'DOCUMENTS_NOT_ACCEPTED' });
});

it('sends attachments to an intent and returns the provenance in metadata', async () => {
  const res = await client().intents.run({ domain: 'clinical-ops', intent: 'extract', input: { user_id: 'u1', attachments: [attachmentFromBytes('lab.jpg', original)] } });
  expect(sent.input.attachments).toHaveLength(1);
  expect(res.metadata?.attachments?.[0].file_name).toBe('lab.jpg');
});

it('lists the originals kept for a run', async () => {
  const docs = await client().agents.listRunDocuments('care-assistant', 'run_1');
  expect(docs).toHaveLength(1);
  expect(docs[0]).toMatchObject({ id: 'doc_1', size_bytes: 7, mime_type: 'image/jpeg' });
  expect('content' in docs[0]).toBe(false);
});

it('downloads a kept original byte for byte, with its name and type, using the same auth', async () => {
  const doc = await client().agents.downloadRunDocument('care-assistant', 'run_1', 'doc_1');
  expect(doc.fileName).toBe('lab.jpg');
  expect(doc.contentType).toBe('image/jpeg');
  expect(Array.from(doc.data)).toEqual(Array.from(original));
  expect(auth).toBe('Bearer liya_test');
});

it('throws the API error when a kept document is gone or expired', async () => {
  const err = await client().agents.downloadRunDocument('care-assistant', 'run_1', 'gone').catch(e => e);
  expect(err).toBeInstanceOf(LiyaEngineAPIError);
  expect(err).toMatchObject({ status: 404, code: 'DOCUMENT_NOT_FOUND' });
});

it('deletes a kept original', async () => {
  await client().agents.deleteRunDocument('care-assistant', 'run_1', 'doc_1');
  expect(sent.deleted).toContain('/v1/agents/care-assistant/runs/run_1/documents/doc_1');
});
