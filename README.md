# @liyaengine/sdk

Official TypeScript/JavaScript client for the [Liya Engine](https://liyaengine.ai) public API.

> **Status: early access.** This SDK currently covers Domains, Intents, Collections, Documents, Agents, Workflows, Evaluations, direct intent execution, Guardrail Policies, Prompt Studio, and Traces. More resources ship incrementally — see [Roadmap](#roadmap).

## Install

```bash
npm install @liyaengine/sdk
```

## Quickstart

```ts
import { LiyaEngine } from '@liyaengine/sdk';

const client = new LiyaEngine({ apiKey: process.env.LIYA_API_KEY! });

const collection = await client.collections.create({
  slug: 'contracts',
  label: 'Contracts',
  domain_keys: ['legal-ops'],
});

const collections = await client.collections.list();
```

Get an API key from your [Liya Engine dashboard](https://app.liyaengine.ai) under Settings → API Keys.

## Domains & Intents

A Domain is the top-level container most tenants configure first; Intents live under it.

```ts
const domain = await client.domains.create({
  domain_key: 'billing',
  display_name: 'Billing',
});

const intent = await client.domains.intents.create('billing', {
  intent_key: 'refund-status',
  display_name: 'Refund Status',
  description: 'Answer refund-status questions.',
  prompt_template: 'You are a billing assistant. Question: {{message}}',
  // Agent mode, per-intent execution/retrieval/cache overrides — optional:
  agent_config: { enabled: true, max_steps: 3 },
});

const oneIntent = await client.domains.intents.get('billing', 'refund-status');

// Every update creates a restorable version snapshot automatically.
const versions = await client.domains.intents.versions.list('billing', 'refund-status');
await client.domains.intents.versions.restore('billing', 'refund-status', versions[0].version_number);

// Direct retrieval — no LLM call, useful for testing knowledge scoping.
const { results } = await client.domains.query('billing', { query: 'refund timeline' });
```

> `domains.update()`/`domains.intents.update()` return `{ updated: number }`, not the updated object — call `get()`/`list()` again for the fresh state. Attach a Guardrail Policy via `client.guardrailPolicies.attach(policyId, 'intent', intent.id)` — it's not a field on `domains.intents.update()` itself. To bind an intent's prompt to a Prompt Studio library version instead of inline text, pass `prompt_binding: { kind: 'library_version', prompt_id, version_id, content_hash }` in place of `prompt_template` — editing `prompt_template` directly afterward without also passing `prompt_binding` silently detaches the binding.

## Domain Tools

The custom webhook tools an agent-mode intent (`agent_config.enabled: true`) can call mid-conversation — e.g. a real order-status lookup against your own backend. Every custom tool is dispatched by one generic platform tool, `webhook_sender`; the LLM calls `webhook_sender({tool_name, payload})`, and `webhook_sender` looks up `tool_name` in the domain's `custom_tools` to find the real endpoint.

```ts
// 1. Define the tool on the domain.
await client.domains.tools.update('shipping-support', {
  // webhook_sender must be explicitly enabled here — defining custom_tools
  // alone does nothing, since it's webhook_sender that actually dispatches them.
  enabled_platform_tools: ['webhook_sender'],
  custom_tools: [{
    name: 'lookup_order',
    display_name: 'Order Lookup',
    description: 'Looks up a real order by number and returns its current status. Call with {"order_number": "..."}.',
    endpoint_url: 'https://fernbankoutdoor.com/api/liya-tools/lookup-order',
    auth_type: 'api_key',
    auth_value: process.env.LIYA_TOOL_SHARED_SECRET!, // write-only — never returned by get()
  }],
});

// 2. Verify the endpoint actually works before wiring it into a live intent.
const testResult = await client.domains.tools.test('shipping-support', 'lookup_order', { order_number: 'A1092' });

// 3. Point the intent at 'webhook_sender' — NOT 'lookup_order'. agent_config.tools
// is a platform-tool allowlist; 'lookup_order' is only ever an *argument* the
// model passes to webhook_sender at call time, never an entry in this array.
await client.domains.intents.update('shipping-support', 'track-order', {
  agent_config: { enabled: true, tools: ['webhook_sender'], max_steps: 3 },
});

const { custom_tools } = await client.domains.tools.get('shipping-support');
// custom_tools[0].auth_configured === true — the real credential is never returned, only whether one is set.
```

> **Two real footguns, easy to hit on the first try — both now rejected server-side instead of failing silently:** (1) `enabled_platform_tools` must include `'webhook_sender'` — the API rejects `custom_tools.update()` with `400 WEBHOOK_SENDER_NOT_ENABLED` if you set `custom_tools` without it, since a domain with only `custom_tools` defined and no platform tool enabled would otherwise register *zero* tools and the model would just apologize (or worse, quietly fabricate a plausible-looking answer if your prompt insists it report a result). (2) `agent_config.tools` takes platform tool names, so it's `['webhook_sender']`, never `['lookup_order']` — the API rejects `intents.create()`/`intents.update()` with `400 INVALID_AGENT_TOOL` if a custom tool's own name appears there, since it's an argument passed to `webhook_sender` at call time, not an allowlist entry. Beyond that: there's no JSON-schema parameter definition for a custom tool today — `description` is the *only* thing the model sees to decide when and how to call it, so be explicit about the fields you expect. `custom_tools` in `update()` REPLACES the entire array, not a per-tool patch. Omit `auth_value` on an update to preserve the existing stored credential; it's encrypted separately and never round-trips back to a reader.

## Run

The primary way to actually invoke an intent — built-in pack or custom domain — and get a real, LLM-generated response back. `agents.run()` and a domain's public `/v1/{domain}/{intent}` route both reach this same endpoint under the hood; call it directly when you don't need an Agent's multi-turn orchestration on top.

```ts
const result = await client.intents.run({
  domain: 'billing',
  intent: 'refund-status',
  message: 'How long do refunds take?',
});

console.log(result.data);     // ChatRunData | StandardRunData, depending on domain
console.log(result.metadata); // { model_used, tokens_used, cost_usd, latency_ms, cached, ... }
console.log(result.usage);    // { requests_remaining, tokens_remaining, ... }
```

Or stream it token by token:

```ts
for await (const event of client.intents.stream({ domain: 'billing', intent: 'refund-status', message: 'How long do refunds take?' })) {
  if (event.type === 'token') process.stdout.write(event.delta);
  if (event.type === 'done') console.log('\n', event.session_id, event.cost_usd);
  if (event.type === 'error') throw new Error(event.message);
}
```

> **Streaming works for built-in packs and custom-domain intents.** A custom-domain stream sends a `{type:'sources'}` event before the first token when retrieval ran, and its `done` event carries `structured`, `confidence`, `blocked` and `stream_mode`. If the intent's guardrail policy needs the whole answer before release (grounding block, structured-output retry), the answer arrives as one `token` event with `done.stream_mode === 'buffered'`. Pre-flight rejections (feature not enabled, quota) throw a `LiyaEngineAPIError` before any event; once a stream *has* opened, every other failure arrives as an in-band `{type:'error'}` event, not a thrown error — always check `event.type` in your loop, not just try/catch. Neither method defaults `domain` sensibly if you omit both `domain` and `pack` — it falls back to `'hiring'`, a historical default carried over from the API itself — pass one explicitly.

## Collections

```ts
await client.collections.list();
await client.collections.get(id);
await client.collections.create({ slug, label, domain_keys }); // omit/empty domain_keys for a general (domain-less) collection
await client.collections.update(id, { label, tags, visibility });
await client.collections.delete(id);

// Direct retrieval — no Domain, Intent, or Agent needed at all. Omit
// collection_ids to search every general collection the tenant owns.
const { results, total } = await client.collections.query({ query: 'PTO policy', top_k: 5 });

// Reference documents into a collection — never copies them, never touches embeddings.
await client.collections.documents.attach(collectionId, documentId);
await client.collections.documents.list(collectionId); // returns CollectionDocumentSummary[], a narrower shape than Document — see below
await client.collections.documents.detach(collectionId, documentId);

// Scope a collection's knowledge to a domain.
await client.collections.domains.attach(collectionId, 'legal-ops');
await client.collections.domains.detach(collectionId, 'legal-ops');

// Live aggregation — no rollup table, always reflects current state.
const stats = await client.collections.analytics(collectionId);

// What references this collection — domains, intents, agents (indirect via
// domain). `workflows` is always null: no workflow↔collection link exists.
const refs = await client.collections.connections(collectionId);
```

Full field reference: [Collections API](/docs/api-reference/collections).

## Documents

The tenant-wide knowledge pool collections reference (a document can belong to zero, one, or many collections — attaching never copies it or touches its embeddings).

```ts
await client.documents.list();
const doc = await client.documents.get(id); // includes the full chunkList
await client.documents.delete(id);

// Synchronous — blocks until extraction/chunking/embedding finishes. If
// collectionIds names exactly one collection, that collection's own
// chunking/embedding defaults pre-fill the upload.
const uploaded = await client.documents.upload({
  fileBase64: '...',
  fileName: 'refund-policy.pdf',
  category: 'policy',
  collectionIds: [collectionId],
});

// Push a URL or inline content — upserts by a deterministic source_id.
await client.documents.push({ url: 'https://example.com/faq', title: 'FAQ' });
```

> Unlike `list()`/`get()`, `upload()`'s response has no `uploadedBy` field — a real, pre-existing API asymmetry, not an SDK gap. Call `get(id)` afterward if you need it. Similarly, `collections.documents.list()` returns `CollectionDocumentSummary` (`id`/`name`/`chunks`/`sizeKb`/`embeddingModel`/`uploadedAt` only) rather than a full `Document` — no `category`, `uploadedBy`, or `collections` field; call `documents.get(id)` for the complete record.

For large files or a multi-page crawl, use the async job queue instead — it returns immediately and you poll for completion:

```ts
const { jobId } = await client.documents.jobs.createUrlJob({ url: 'https://example.com', depth: 2 });
// ...or: await client.documents.jobs.createFileJob({ fileBase64, fileName });

const status = await client.documents.jobs.get(jobId); // pending | running | completed | failed | cancelled
await client.documents.jobs.list({ status: 'running' });
await client.documents.jobs.cancel(jobId);
```

> Cancellation is cooperative (checked between page fetches / chunk embeds), not instant, and there is no crash-recovery sweep — if the process running a job restarts mid-run, the job is left "running" indefinitely rather than auto-retried. Poll `get(jobId)` for terminal status; don't assume `cancel()` stops it immediately.

### Read a file without storing it

```ts
import { readFile } from 'node:fs/promises';

// Same parser as document uploads; images and scanned PDF pages are
// transcribed through your model routing on paid plans. Nothing is stored.
const parsed = await client.files.parse({
  fileName: 'acord-125.pdf',
  fileBase64: (await readFile('acord-125.pdf')).toString('base64'),
});
// parsed.text, parsed.pages, parsed.warnings, parsed.transcribed_pages
```

### Flagged chunks

A chunk that accumulates enough human corrections (a support agent repeatedly overriding an AI answer that cited it) gets flagged for review — content worth updating or removing. Read/resolve only; whatever caused the flag is product-internal logic with no SDK surface.

```ts
const flagged = await client.documents.listFlaggedChunks();
await client.documents.resolveFlaggedChunk(flagged[0].id);
```

### Choosing how a document is split

Each document can be split its own way: `strategy` (`fixed`, `sliding_window`, `semantic`), `chunk_size` in words (100 to 2000) and `chunk_overlap` (sliding window only). It wins over the collection's defaults. Leave `indexing` out and a single collection's defaults apply, else the built-in splitter.

```ts
await client.documents.upload({ fileBase64, fileName: 'policy.pdf', indexing: { strategy: 'fixed', chunk_size: 300 } });

// See where the splits would fall, before or after uploading. Stores nothing.
const preview = await client.documents.previewIndexing({ document_id: id, indexing: { strategy: 'sliding_window', chunk_size: 300, chunk_overlap: 50 } });
// preview.stats, preview.samples, preview.current (how it is split now)

// Split an indexed document again. New passages are embedded first, then swapped in one step.
await client.documents.reindex(id, { indexing: { strategy: 'fixed', chunk_size: 200 } });
// 409 EDITS_WOULD_BE_REPLACED when passages were corrected: pass confirm_replace_edits: true to go ahead.
// 409 NOT_REINDEXABLE for documents added from a website or a sync.
```

`document.indexing` reports how a document was split and where the settings came from (`upload`, `collection` or `built_in`).

## Retrieval profiles

A profile is a named set of search settings (`search_mode`, `top_k`, `min_similarity`, `semantic_weight`, `fusion_algorithm`, `rerank`). A search uses the profile named on the request, else the one on the collection, else the workspace default, else the built-in settings. Creating and changing profiles needs a full-access key.

```ts
const profile = await client.retrievalProfiles.create({ name: 'Policy answers', config: { top_k: 4, min_similarity: 0.8, semantic_weight: 0.45 } });
await client.collections.update(collectionId, { retrieval_profile_id: profile.id }); // null clears it

const { results, retrieval } = await client.collections.query({ query: 'refund window', profile_id: profile.id });
// retrieval.source: 'request' | 'collection' | 'workspace_default' | 'built_in'

// Try settings on your real content before saving them. Explains each passage; changes nothing, no query quota.
const preview = await client.retrievalProfiles.preview({ query: 'refund window', config: { top_k: 3 } });
// preview.results[0]: { meaning_score, keyword_score, rerank_score, found_by, document, collections }
```

> **Minimum match in hybrid mode.** `min_similarity` filters meaning matches; a passage that contains the exact words in the query is kept either way. Use `search_mode: 'semantic'` for one strict bar.

> **Result order.** `collections.query` now returns results in the search pipeline's own order (hybrid ranking, then re-rank) instead of re-sorting by raw similarity. `similarity` still reports the real meaning similarity.

## Data sources

A data source keeps documents in step with a database (`postgres`, `mysql`), a bucket (`s3`, including S3-compatible storage), a JSON API (`rest_api`), a website (`web_crawl`) or a connected app (`app`: Notion, Google Drive or Confluence, read through the sign-in made on the Integrations page). Each row, file, record or page becomes a document. Creating, testing and syncing need a full-access key.

```ts
// Check it first: connects, reads a few records, shows the documents they would become. Nothing is saved.
const check = await client.dataSources.test({
  provider: 'postgres',
  config: { host: 'db.example.com', database: 'kb', user: 'reader', table: 'public.articles', id_field: 'id', title_field: 'title', content_fields: ['body'] },
  secret: { password: process.env.KB_DB_PASSWORD },
});
// check.ok, check.message (why it failed, if it did), check.preview

const source = await client.dataSources.create({
  provider: 'postgres', name: 'Support articles', config: { /* as above */ }, secret: { password: '...' },
  collection_ids: [collectionId], frequency: 'daily',
});
await client.dataSources.sync(source.id);               // returns at once
const runs = await client.dataSources.runs(source.id);  // added, updated, unchanged, removed, failed, truncated, problems
await client.dataSources.delete(source.id);             // keeps its documents; { deleteDocuments: true } removes them too
```

Credentials are encrypted and never returned (`has_secret` says whether any are saved). Changed records are re-indexed and unchanged ones skipped, and documents the source drops are removed only when a refresh read the **whole** source. Data sources can only reach public addresses.

Data source documents are kept out of the default Documents list, so a source with thousands of records does not bury the files added by hand. Page through them with `documents.listPage`:

```ts
const page = await client.documents.listPage({ page: 1, pageSize: 25, source: 'all', q: 'refund', includeSources: true });
// page.documents (each has dataSource when a source brought it in), page.total, page.totals, page.sources
```

## Access control on retrieval

Restrict a document to groups, and tell each request which groups the end user belongs to. Retrieval then returns unrestricted documents plus the ones the user's groups share, on every path (runs, agents, `collections.query`, `domains.query`).

```ts
// 1. Label documents (omit for unrestricted; null clears a label).
await client.documents.upload({ fileBase64, fileName: 'pay-bands.pdf', accessGroups: ['hr'] });
await client.documents.setAccess(docId, ['hr', 'finance']); // relabel, no re-embedding

// 2. Turn enforcement on for the domain.
await client.domains.update('hr-assistant', { retrieval_access: 'enforce' });

// 3. Send the end user's groups from your server (never from user input).
await client.intents.run({
  domain: 'hr-assistant',
  intent: 'answer',
  input: { user_id: 'emp_42', message: 'What is the L5 band?' },
  access: { groups: ['hr'] },
});
```

On an enforcing domain, a request with no `access` sees unrestricted documents only. `access` is a top-level field and is never part of the prompt. Groups are your own strings (up to 50 per request, 64 characters each).

## Agents

```ts
const agent = await client.agents.create({
  agent_key: 'support-triage',
  name: 'Support Triage',
  goal: 'Triage incoming support tickets and route them to the right team.',
});

// Agents are created in draft status — deploy to activate for execution.
await client.agents.deploy(agent.agent_key);

const result = await client.agents.run(agent.agent_key, {
  input: { message: 'My order hasn\'t arrived yet.' },
});

const history = await client.agents.listRuns(agent.agent_key);

// Name your own conversations: no need to store our session_id. The first call
// with a key starts the conversation, later calls continue it. Needs
// input.user_id; a key belongs to one user.
await client.agents.run(agent.agent_key, {
  session_key: 'conv_55',
  input: { user_id: 'cust_812', message: 'I can\'t pay this month.' },
});
const thread = await client.agents.listRuns(agent.agent_key, { session_key: 'conv_55', user_id: 'cust_812' });

// runStream() — real-time step progress instead of a single awaited result.
// Step-level, not token-level: the agent orchestration loop has no
// streaming synthesis call, so there's no token delta to forward. What
// streams is orchestration progress itself — a `step` event the instant
// each llm_call/tool_execution happens — with the complete final answer
// arriving in one `done` event, never token-chunked.
for await (const event of client.agents.runStream(agent.agent_key, { input: { message: 'Where is my order?' } })) {
  if (event.type === 'step') console.log(event.step.type, event.step.tool_name ?? event.step.model);
  if (event.type === 'done') console.log(event.output);
  if (event.type === 'error') console.error(event.code, event.message);
}
```

## Workflows

```ts
const workflow = await client.workflows.create({
  name: 'Lead Intake',
  steps: [{ step_type: 'trigger', config: { trigger_subtype: 'webhook' } }],
});

// Workflows are created in draft status — deploy to publish and make them
// callable. Deploying a webhook-triggered workflow for the first time mints
// its webhook secret; capture it immediately, it is never returned again.
const { webhook_url, webhook_secret } = await client.workflows.deploy(workflow.workflow_key);

// Roll the secret with a grace window so in-flight senders don't break.
await client.workflows.rotateWebhookSecret(workflow.workflow_key, 300);

// Flip a deployed workflow on/off without touching its definition.
await client.workflows.toggle(workflow.workflow_key);

const result = await client.workflows.run(workflow.workflow_key, {
  input: { email: 'ada@example.com' },
});

const history = await client.workflows.listRuns(workflow.workflow_key);

// runStream() — real-time step progress, same step-level-not-token-level
// reasoning as agents.runStream(): no step type in a Workflow streams
// tokens, so a `step` event fires as each one is traced, and `done`
// carries the complete trace in one piece.
for await (const event of client.workflows.runStream(workflow.workflow_key, { input: { email: 'ada@example.com' } })) {
  if (event.type === 'step') console.log(event.step.stepType, event.step.success);
  if (event.type === 'done') console.log(event.status, event.trace);
}
```

> `deploy()` and `rotateWebhookSecret()` return the plaintext webhook secret exactly once. Store it immediately — subsequent reads (`get`, `list`) only ever expose `trigger_config.has_secret`.

### Files in a run

```ts
// Up to 10 files, 18 MB per run. The API reads each one before the run
// starts and adds attachment_texts and attachments_text to the run input,
// so an intent step can map {{trigger.attachments_text}}. The bytes are
// never stored.
await client.workflows.run('submission-triage', {
  input: {
    email_text: 'Please quote the attached risk.',
    attachments: [{ file_name: 'acord-125.pdf', file_base64: pdfBase64 }],
  },
});
```

### Scheduled and event triggers

```ts
// Run every weekday at 07:00 Chicago time, with static input for each run.
await client.workflows.create({
  name: 'Daily regulatory digest',
  steps: [
    { step_type: 'trigger', config: { trigger_subtype: 'schedule', cron: '0 7 * * 1-5', timezone: 'America/Chicago', input: { region: 'US' } } },
    // ...
  ],
});

// Run whenever a document lands in a collection.
await client.workflows.create({
  name: 'Map new regulation to policies',
  steps: [
    { step_type: 'trigger', config: { trigger_subtype: 'event', event_type: 'document.ingested', filter: { collection_id: 'col_123' } } },
    // ...
  ],
});

const catalog = await client.workflows.triggerCatalog(); // event types + allowed filters
```

Schedules start when the workflow is deployed and run at most every 5 minutes; missed slots during downtime aren't replayed. Event payload fields reach steps as `{{trigger.*}}`, plus `{{trigger.event_id}}` for de-duplicating actions. A workflow never receives its own `workflow.*` events, and event chains stop after 3 hops.

### Approval steps

An `approval` step pauses the run (`status: 'awaiting_approval'`, with `approval_id`) until someone decides. Approve continues down the step's success branch; reject follows its failure branch, or ends the run as `rejected`.

```ts
const run = await client.workflows.run('refunds', { input: { order_id: '1042', amount: 120 } });
if (run.status === 'awaiting_approval') {
  // e.g. from a Slack button handler — decided_by names the person in the audit log
  const { run: resumed } = await client.workflows.approvals.decide(run.approval_id!, {
    decision: 'approve', note: 'Within policy', decided_by: 'jane@acme.com',
  });
  console.log(resumed.status); // 'completed', or 'awaiting_approval' again for a second approval step
}

const waiting = await client.workflows.approvals.list({ status: 'pending' });
```

## Evaluations

> **New in 0.23.0:** `guardrailTemplates`, `session_key` on `agents.run()` and `agents.listRuns()`, `structured` on an intent's run response, `output_text` and `output_structured` on each evaluation result, and the newer policy settings (`injection_mode`, `ml_unavailable`, `input_fields`, `blocked_topic_message`) on `GuardrailPolicyConfig`. Nothing is removed or renamed.

A Suite binds a Dataset to one intent, agent or workflow; `suites.run()` runs it for real and scores what it produces. `runs.submit()`/`evaluations.score()` score a response you already generated yourself — no intent execution involved.

> **Upgrading to 0.22.0:** suites can now target an agent or workflow, so `EvalSuite.intent_key` and `domain_key` are `string | null`. Code that reads `suite.intent_key` as a string needs a null check (use `suite.target_type` to tell the target kinds apart).

```ts
const dataset = await client.evaluations.datasets.create({
  name: 'Support Replies',
  cases: [{ input: { message: 'Where is my order?' } }],
});

const suite = await client.evaluations.suites.create({
  name: 'Order Status Suite',
  domain_key: 'support',
  intent_key: 'order-status',
  dataset_id: dataset.id,
});

// Runs are always async — poll for status/results.
const run = await client.evaluations.suites.run(suite.id);
const result = await client.evaluations.runs.get(run.id);

// A failed run can be resumed — already-scored cases are skipped.
await client.evaluations.runs.resume(run.id);

// Score a response you already generated, no dataset/suite required.
const scored = await client.evaluations.score({
  input: { message: 'Where is my order?' },
  output: 'Your order shipped yesterday and should arrive by Friday.',
});
```

> `custom_scorer_webhook_secret` on a Suite is write-only — it's never returned; only a `custom_scorer_webhook_secret_set` boolean comes back on reads.

### Release gate — the CI-facing endpoint

A suite can carry a `gate_policy` — thresholds a run must clear (pass rate, mean score, or a plain pass/fail outcome). `checkGate()` is the call a CI pipeline step actually wants: it triggers a real run and blocks until the gate resolves, so you get a synchronous pass/fail instead of hand-rolling run-then-poll logic yourself.

```ts
await client.evaluations.suites.update(suite.id, {
  gate_policy: { schema_version: 1, require_passed_outcome: true, min_pass_rate: 0.8 },
});

// Blocks (default up to 60s, capped at 280s) until the gate resolves.
const gate = await client.evaluations.suites.checkGate(suite.id, { max_wait_seconds: 90 });

if (gate.timed_out) {
  // Took longer than max_wait_seconds — poll runs.get(gate.run_id) yourself from here,
  // don't call checkGate() again (that starts a second run).
} else if (gate.gate_decision === 'failed') {
  console.error('Release blocked:', gate.gate_failure_reasons);
  process.exit(1);
}

// A cheap read of the last finished run's result, without triggering a new one.
const status = await client.evaluations.suites.getGate(suite.id);
```

A suite with no `gate_policy` always resolves `gate_decision: 'not_configured'` — it never blocks a pipeline on its own until you set one.

### Run an agent or a workflow, not only an intent

A suite runs one thing: an intent (as above), an agent or a workflow. `client.evaluations.targets.list()` returns what you can choose, with what running each could do.

```ts
const targets = await client.evaluations.targets.list();   // intents, agents, workflows, and prompts with the intents bound to them

const agentSuite = await client.evaluations.suites.create({
  name: 'Deal desk agent',
  target_type: 'agent',
  agent_id: targets.agents[0].id,
  dataset_id: dataset.id,
});
const workflowSuite = await client.evaluations.suites.create({
  name: 'Ticket triage',
  target_type: 'workflow',
  workflow_id: targets.workflows[0].id,
  dataset_id: dataset.id,
});
```

An agent or workflow **really runs** during an evaluation (a draft can be tested before it is switched on). If it could do something real, such as call one of your actions, send a notification or start a workflow, the request is refused until you accept exactly that list:

```ts
try {
  await client.evaluations.suites.create({ name: 'Mailer', target_type: 'agent', agent_id, dataset_id });
} catch (e) {
  if (e instanceof LiyaEngineAPIError && e.code === 'SIDE_EFFECTS_NOT_ACKNOWLEDGED') {
    console.log((e.details as { side_effects: { label: string }[] }).side_effects.map(r => r.label));
    // After a person has reviewed them:
    await client.evaluations.suites.create({ name: 'Mailer', target_type: 'agent', agent_id, dataset_id, acknowledge_side_effects: true });
  }
}
```

If the agent later gains a capability, runs are refused with `SIDE_EFFECTS_CHANGED` until you accept the new list with `suites.update(id, { acknowledge_side_effects: true })`. A target that is edited while a run is going stops that run (results from two versions are never combined). A model cannot be forced on an agent or workflow, and models cannot be compared on one. A prompt is tested through an intent that uses it: pick one from `targets.prompts[].bound_intents`.

## Guardrail Policies

> **New in 0.26.0:** `guardrails.check()` / `checkMany()` (the standalone guardrail check, with `items`, `system_prompt`, `degraded` and `usage`), policy test cases and the Evaluation Studio (`guardrailPolicies.tests()`, a `guardrail_policy` suite target), `draftRun()`, `impact()` and `markImpact()` to try a change before publishing, the optional publish `gate`, `starterPacks`, `upgradeDefaults()`, and the full policy settings on `GuardrailPolicyConfig` (personal data by type, custom patterns, topic actions, context scan, floor reply, children and teens profile, answer checks). `acknowledge_weakening` and `weakening_reason` on `update()`. Nothing is removed or renamed.

```ts
const v = await client.guardrails.check({ stage: 'pre_llm', content: userMessage });
if (v.action === 'block') return v.reply;          // safe to show; the model was never called
if (v.degraded) log('a check did not run in full'); // not a decision: an ordinary message is still 'allow'

// Try a change before it is live.
const run = await client.guardrailPolicies.draftRun(policy.id, { config: draft });
const impact = await client.guardrailPolicies.impact(policy.id, { config: draft, days: 7 });
await client.guardrailPolicies.gate.set({ enabled: true, scope: 'critical' }); // refuse a publish that breaks a test case
```


The tenant-configurable safety config that replaces a single hardcoded, global pipeline every tenant used to share identically — PII detection, content policy, schema/action validation, and hallucination checks, all tunable per policy. Every tenant always has exactly one `is_default` policy; a domain/intent/agent/action with no policy attached falls through to it.

```ts
const strict = await client.guardrailPolicies.create({
  name: 'Strict — Billing',
  config: {
    pre_llm: { pii: { enabled: true, mode: 'redact' } },
    post_llm: { hallucination_check: { enabled: true } },
  },
});

// attach()/detach() is the ONLY way to set a consumer's guardrail_policy_id —
// it's not a field on that consumer's own create()/update() call.
await client.guardrailPolicies.attach(strict.id, 'agent', copilot.id);

// Dry-run a saved policy or an unsaved draft config against real content
// before wiring it in — runs the actual pipeline, same stages a live
// request would hit.
const check = await client.guardrailPolicies.test({
  policy_id: strict.id,
  stage: 'pre_llm',
  content: 'My email is jane@example.com, please refund my order.',
});
console.log(check.passed, check.content); // false, redacted content

// Check-volume analytics and version history come with every policy.
const stats = await client.guardrailPolicies.analytics(strict.id, 30);
const versions = await client.guardrailPolicies.versions.list(strict.id);
```

### Templates

A template is a starting point for one industry (general, financial services, healthcare) and one audience (customer or staff). Previewing saves nothing: it returns the settings and what they would change. Create a policy from `preview.config` to apply it.

```ts
const templates = await client.guardrailTemplates.list(); // ids like 'financial-staff', 'healthcare-member'

const preview = await client.guardrailTemplates.preview('healthcare-member');
console.log(preview.changes.map((c) => `${c.label}: ${c.from} -> ${c.to}`));

const policy = await client.guardrailPolicies.create({ name: 'Member help', config: preview.config });
await client.guardrailPolicies.attach(policy.id, 'agent', agent.id);
```

Pass a policy's `config` as the second argument to preview a template against it instead of the defaults.

> The platform's ML classifier (for injection detection and grounding/hallucination checks) isn't a field on `config` — it's an infrastructure capability that activates automatically whenever it's configured tenant-wide, layered on top of `content_policy.injection_detection` and `post_llm.hallucination_check`. There's nothing to toggle for it specifically.

## Prompt Studio

A versioned, immutably-pinned prompt library. A prompt's content only ever changes by adding a new version — never by editing one in place — and `publish()` promotes one exact version to the tenant's production pointer. AI-authoring (draft/improve a prompt with Prompt Copilot) is dashboard-only; this SDK covers list/get/create + versioning + publish.

```ts
// Creates the prompt AND its immutable version 1 in one call.
const prompt = await client.prompts.create({
  prompt_key: 'refund-policy',
  name: 'Refund Policy',
  content: 'Answer {{question}} using only the approved refund policy below.',
  variables: [{ name: 'question', type: 'string', required: true }],
});

// Content only changes by adding a new version — never in place.
const v2 = await client.prompts.versions.create(prompt.id, {
  content: 'Answer {{question}} using only the approved refund policy below. Always cite the clause.',
});

// Publishing promotes one exact version to production — existing consumers
// bound via prompt_binding stay pinned to their own version until repointed.
await client.prompts.publish(prompt.id, { version_id: v2.id });

// Bind an intent's prompt to this library version instead of inline text.
await client.domains.intents.update('billing', 'refund-status', {
  prompt_binding: { kind: 'library_version', prompt_id: prompt.id, version_id: v2.id, content_hash: v2.content_hash },
});
```

> Editing `prompt_template` directly on a bound intent afterward, without also passing `prompt_binding`, silently detaches the binding — see the Domains & Intents section above.

## Traces

Read-only access to execution traces — the same data and filters as the dashboard's Trace Explorer. Requires a secret API key: a trace holds prompts and responses, so public embed tokens are refused (`EMBED_TOKEN_NOT_ALLOWED`). Comments, bookmarks and replay stay in the dashboard.

```ts
// Flagged calls in a domain over a window, slowest first.
const { traces, pagination } = await client.traces.list({
  domain: 'support',
  flagged: true,
  from: new Date('2026-10-01'),
  sort: 'latency',
  limit: 50,
});

// The full trace for a request. The id is the message_id that run() returned.
const trace = await client.traces.get(traces[0].traceId);
trace.retrievedContext;  // every retrieved chunk with its source and similarity score
trace.observations;      // the trace as a tree of steps with timing

// One row per request, agent run or workflow run, with what each run started nested inside.
await client.traces.list({ scope: 'traces', kind: 'workflow', nested: true });

// An agent or workflow run's steps.
await client.traces.getRun('agent', 'run_123');

// Totals over every trace matching the filters, not just a page.
const stats = await client.traces.stats({ domain: 'support' }); // defaults to the last 30 days
stats.latencyMs.p95;
stats.issuesByCategory;
```

Filters: `domain`, `intent`, `flagged`, `issue` (`safety` | `validation` | `grounding` | `other`), `from`, `to`, `userId`, `sessionId`, `model`, `minLatencyMs`, `fromCache`, `capture`, `q`, plus `limit`, `offset`, `sort` and `order`. Traces are retained for the period your plan includes.

## Error handling

Every failed request throws `LiyaEngineAPIError`, a real `Error` subclass carrying the API's `code`, `message`, and HTTP `status`:

```ts
import { LiyaEngineAPIError } from '@liyaengine/sdk';

try {
  await client.collections.create({ slug: 'contracts', label: 'Contracts', domain_keys: ['legal-ops'] });
} catch (err) {
  if (err instanceof LiyaEngineAPIError && err.code === 'SLUG_CONFLICT') {
    // handle the conflict
  }
  throw err;
}
```

Network failures and timeouts throw `LiyaEngineNetworkError` instead. Requests are retried automatically on `429`/`5xx` responses and transient network errors (2 retries by default).

## Configuration

```ts
new LiyaEngine({
  apiKey: 'liya_...',
  baseUrl: 'https://api.liyaengine.ai', // override for local/staging
  timeoutMs: 30_000,
  maxRetries: 2,
});
```

## Roadmap

- [x] Domains & Intents (full CRUD parity with the dashboard, prompt binding, agent/execution/retrieval/cache config, versioning, direct retrieval query, narrow document upload — guardrail policy attachment via `guardrailPolicies.attach()`)
- [x] Collections
- [x] Agents (full CRUD, deploy, run, run/session history, real-time step streaming via `runStream()`)
- [x] Workflows (full CRUD, toggle, deploy, webhook secret rotate, run, run history, real-time step streaming via `runStream()`, schedule and event triggers, approval steps)
- [x] Evaluations (Datasets/Cases/Suites/Runs/Reviews CRUD, suite execution, cancel/resume, statistical + pairwise compare, standalone scoring, CI-facing release gate)
- [x] Full KBaaS (document list/get/delete/upload/push, async ingestion jobs + URL crawl, collection↔document/domain attach-detach, analytics/connections)
- [x] Run / Run (streaming) — built-in packs and custom-domain intents
- [x] Domain agentic tool configuration (previously dashboard-only)
- [x] Guardrail Policies (full CRUD, attach/detach, live test console, versioning, analytics — previously dashboard-only)
- [x] Flagged-chunk review (read/resolve — the corrections that cause a flag are dashboard-only, product-internal logic)
- [x] Prompt Studio (list/get/create + versioning + publish — AI-authoring stays dashboard-only)
- [x] Traces (list/filter, get one, agent and workflow run traces, statistics — read-only; comments, bookmarks and replay stay dashboard-only)

Full docs: https://liyaengine.ai/docs/sdks/javascript

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

## License

MIT
