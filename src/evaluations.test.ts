import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { LiyaEngine } from './client.js';

const BASE_URL = 'https://api.test.liyaengine.ai';

const fixtureDataset = {
  id: 'ds_123',
  tenant_id: 'tenant_1',
  name: 'Support Replies',
  description: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const fixtureCase = {
  id: 'case_123',
  tenant_id: 'tenant_1',
  dataset_id: 'ds_123',
  input: { q: 'hi' },
  message: null,
  expected_output: null,
  notes: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const fixtureSuite = {
  id: 'suite_123',
  tenant_id: 'tenant_1',
  name: 'Refund Suite',
  domain_key: 'support',
  intent_key: 'refund',
  dataset_id: 'ds_123',
  custom_scorer_expression: null,
  custom_scorer_label: null,
  custom_scorer_webhook_url: null,
  custom_scorer_webhook_secret_set: false,
  baseline_run_id: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const fixtureRun = {
  id: 'run_123',
  tenant_id: 'tenant_1',
  suite_id: 'suite_123',
  domain_key: 'support',
  intent_key: 'refund',
  execution_mode: 'liya_intent',
  triggered_by: 'api',
  status: 'pending',
  stage: null,
  progress: 0,
  mean_score: null,
  dimension_scores: null,
  cases_total: 1,
  cases_passed: 0,
  started_at: '2026-01-01T00:00:00.000Z',
  completed_at: null,
  error: null,
  judge_total_cost_usd: null,
  judge_model: null,
  judge_calls: null,
  judge_failures: null,
  judge_cap_reached: false,
  model_override: null,
};

const server = setupServer(
  http.get(`${BASE_URL}/v1/evals/datasets`, () => HttpResponse.json({ success: true, data: { datasets: [fixtureDataset] } })),
  http.post(`${BASE_URL}/v1/evals/datasets`, () =>
    HttpResponse.json({ success: true, data: { id: 'ds_new', name: 'New Dataset', description: null, case_count: 0, created_at: '2026-01-01T00:00:00.000Z' } }, { status: 201 }),
  ),
  // Registered before /datasets/:id — mirrors the real API's Express route
  // order (a literal "templates" segment would otherwise be swallowed as :id).
  http.get(`${BASE_URL}/v1/evals/datasets/templates`, () =>
    HttpResponse.json({ success: true, data: { templates: [{ id: 'tpl_1', name: 'Starter', description: null, case_count: 3, example_cases: [] }] } }),
  ),
  http.post(`${BASE_URL}/v1/evals/datasets/templates/:id/clone`, () =>
    HttpResponse.json({ success: true, data: { dataset: { ...fixtureDataset, id: 'ds_cloned' } } }, { status: 201 }),
  ),
  http.get(`${BASE_URL}/v1/evals/datasets/:id`, () => HttpResponse.json({ success: true, data: { dataset: { ...fixtureDataset, cases: [fixtureCase] } } })),
  http.patch(`${BASE_URL}/v1/evals/datasets/:id`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({ success: true, data: { dataset: { ...fixtureDataset, ...body } } });
  }),
  http.delete(`${BASE_URL}/v1/evals/datasets/:id`, () => HttpResponse.json({ success: true })),
  http.post(`${BASE_URL}/v1/evals/datasets/:id/import`, () => HttpResponse.json({ success: true, data: { imported: 2 } }, { status: 201 })),

  http.post(`${BASE_URL}/v1/evals/datasets/:id/cases`, () => HttpResponse.json({ success: true, data: { case: fixtureCase } }, { status: 201 })),
  http.patch(`${BASE_URL}/v1/evals/cases/:caseId`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({ success: true, data: { case: { ...fixtureCase, ...body } } });
  }),
  http.delete(`${BASE_URL}/v1/evals/cases/:caseId`, () => HttpResponse.json({ success: true })),

  http.get(`${BASE_URL}/v1/evals/suites`, () => HttpResponse.json({ success: true, data: { suites: [fixtureSuite] } })),
  http.post(`${BASE_URL}/v1/evals/suites`, () => HttpResponse.json({ success: true, data: { suite: fixtureSuite } }, { status: 201 })),
  http.patch(`${BASE_URL}/v1/evals/suites/:id`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({ success: true, data: { suite: { ...fixtureSuite, ...body } } });
  }),
  http.delete(`${BASE_URL}/v1/evals/suites/:id`, () => HttpResponse.json({ success: true })),
  http.patch(`${BASE_URL}/v1/evals/suites/:id/baseline`, () => HttpResponse.json({ success: true, data: { suite: { ...fixtureSuite, baseline_run_id: 'run_123' } } })),
  http.post(`${BASE_URL}/v1/evals/suites/:id/run`, () => HttpResponse.json({ success: true, data: { run: fixtureRun } }, { status: 202 })),
  http.get(`${BASE_URL}/v1/evals/suites/:id/runs`, () => HttpResponse.json({ success: true, data: { runs: [fixtureRun] } })),
  http.post(`${BASE_URL}/v1/evals/suites/:id/compare-models`, () =>
    HttpResponse.json({ success: true, data: { run_a: { ...fixtureRun, id: 'run_a', model_override: 'gpt-4o-mini' }, run_b: { ...fixtureRun, id: 'run_b', model_override: 'gpt-4o' } } }, { status: 202 }),
  ),
  http.get(`${BASE_URL}/v1/evals/suites/:id/gate`, () => HttpResponse.json({
    success: true,
    data: { gate: {
      suite_id: 'suite_123', gate_configured: true, run_id: 'run_123', run_status: 'completed',
      gate_decision: 'passed', gate_failure_reasons: [], evaluation_outcome: 'passed',
      mean_score: 4.5, cases_total: 3, cases_passed: 3, completed_at: '2026-01-01T00:00:00.000Z',
    } },
  })),
  http.post(`${BASE_URL}/v1/evals/suites/:id/gate/check`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.max_wait_seconds === 1) {
      return HttpResponse.json({
        success: true,
        data: { gate: {
          run_id: 'run_timeout', run_status: 'running', gate_decision: 'not_configured',
          gate_failure_reasons: [], evaluation_outcome: null, mean_score: null,
          cases_total: 3, cases_passed: 1, timed_out: true,
        } },
      }, { status: 202 });
    }
    return HttpResponse.json({
      success: true,
      data: { gate: {
        run_id: 'run_456', run_status: 'completed', gate_decision: 'failed',
        gate_failure_reasons: ['Pass rate 66.7% is below 80.0%.'], evaluation_outcome: 'failed',
        mean_score: 2.1, cases_total: 3, cases_passed: 2, timed_out: false,
      } },
    });
  }),

  http.post(`${BASE_URL}/v1/evals/results/:resultId/reviews`, () =>
    HttpResponse.json({ success: true, data: { review: { id: 'rev_1', tenant_id: 'tenant_1', run_result_id: 'result_1', reviewer_id: 'key_1', verdict: 'agree', corrected_score: null, note: null, created_at: '2026-01-01T00:00:00.000Z' } } }, { status: 201 }),
  ),
  http.delete(`${BASE_URL}/v1/evals/reviews/:id`, () => HttpResponse.json({ success: true })),

  http.get(`${BASE_URL}/v1/evals/runs`, () => HttpResponse.json({ success: true, data: { runs: [fixtureRun] } })),
  http.post(`${BASE_URL}/v1/evals/runs`, () => HttpResponse.json({ success: true, data: { run_id: 'run_ext' } }, { status: 202 })),
  http.get(`${BASE_URL}/v1/evals/runs/:id`, ({ params }) => {
    if (params.id === 'missing') {
      return HttpResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'not found' } }, { status: 404 });
    }
    return HttpResponse.json({
      success: true,
      data: { id: 'run_123', status: 'completed', stage: null, progress: 100, mean_score: 4.5, dimension_scores: { llm_coherence: 4.5 }, cases_total: 1, cases_passed: 1, started_at: '2026-01-01T00:00:00.000Z', completed_at: '2026-01-01T00:01:00.000Z', error: null, results: [{ case_id: 'case_123', passed: true, scores: [], latency_ms: 100, error: null }] },
    });
  }),
  http.post(`${BASE_URL}/v1/evals/runs/:id/cancel`, () => HttpResponse.json({ success: true, data: { run: { ...fixtureRun, status: 'cancelled' } } })),
  http.post(`${BASE_URL}/v1/evals/runs/:id/resume`, () => HttpResponse.json({ success: true, data: { run: { ...fixtureRun, status: 'pending' } } })),
  http.get(`${BASE_URL}/v1/evals/runs/:id/compare`, () =>
    HttpResponse.json({ success: true, data: { comparison: { run_a: {}, run_b: {}, score_delta: {}, winner: 'run_a', summary: 'Run A wins.' }, run_a: {}, run_b: {} } }),
  ),
  http.post(`${BASE_URL}/v1/evals/runs/:id/compare-pairwise`, () =>
    HttpResponse.json({ success: true, data: { comparison: { cases_compared: 1, total_cost_usd: 0.001, unmatched_cases: 0 }, run_a: {}, run_b: {} } }),
  ),

  http.post(`${BASE_URL}/v1/evals/score`, () =>
    HttpResponse.json({ success: true, data: { passed: true, score: 4, checks: [{ check_type: 'llm_coherence', passed: true, judge_score: 4 }] } }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function client(): LiyaEngine {
  return new LiyaEngine({ apiKey: 'liya_test_key', baseUrl: BASE_URL });
}

describe('evaluations.datasets', () => {
  it('lists datasets', async () => {
    const datasets = await client().evaluations.datasets.list();
    expect(datasets).toHaveLength(1);
    expect(datasets[0].name).toBe('Support Replies');
  });

  it('gets a dataset with its cases', async () => {
    const dataset = await client().evaluations.datasets.get('ds_123');
    expect(dataset.cases).toHaveLength(1);
  });

  it('creates a dataset', async () => {
    const created = await client().evaluations.datasets.create({ name: 'New Dataset' });
    expect(created.id).toBe('ds_new');
  });

  it('updates a dataset', async () => {
    const updated = await client().evaluations.datasets.update('ds_123', { name: 'Renamed' });
    expect(updated.name).toBe('Renamed');
  });

  it('deletes a dataset', async () => {
    await expect(client().evaluations.datasets.delete('ds_123')).resolves.toBeUndefined();
  });

  it('imports cases', async () => {
    const imported = await client().evaluations.datasets.importCases('ds_123', [{ input: { q: 'a' } }, { input: { q: 'b' } }]);
    expect(imported).toBe(2);
  });

  it('lists and clones templates', async () => {
    const templates = await client().evaluations.datasets.templates.list();
    expect(templates).toHaveLength(1);
    const cloned = await client().evaluations.datasets.templates.clone('tpl_1');
    expect(cloned.id).toBe('ds_cloned');
  });
});

describe('evaluations.cases', () => {
  it('creates, updates, and deletes a case', async () => {
    const created = await client().evaluations.cases.create('ds_123', { input: { q: 'hi' } });
    expect(created.id).toBe('case_123');
    const updated = await client().evaluations.cases.update('case_123', { notes: 'flagged' });
    expect(updated.notes).toBe('flagged');
    await expect(client().evaluations.cases.delete('case_123')).resolves.toBeUndefined();
  });
});

describe('evaluations.suites', () => {
  it('lists, creates, updates, and deletes a suite', async () => {
    const suites = await client().evaluations.suites.list();
    expect(suites[0].custom_scorer_webhook_secret_set).toBe(false);

    const created = await client().evaluations.suites.create({ name: 'Refund Suite', domain_key: 'support', intent_key: 'refund', dataset_id: 'ds_123' });
    expect(created.id).toBe('suite_123');

    const updated = await client().evaluations.suites.update('suite_123', { name: 'Renamed Suite' });
    expect(updated.name).toBe('Renamed Suite');

    await expect(client().evaluations.suites.delete('suite_123')).resolves.toBeUndefined();
  });

  it('sets a baseline', async () => {
    const suite = await client().evaluations.suites.setBaseline('suite_123', 'run_123');
    expect(suite.baseline_run_id).toBe('run_123');
  });

  it('runs a suite and lists its runs', async () => {
    const run = await client().evaluations.suites.run('suite_123');
    expect(run.status).toBe('pending');
    const runs = await client().evaluations.suites.listRuns('suite_123');
    expect(runs).toHaveLength(1);
  });

  it('compares two models', async () => {
    const { run_a, run_b } = await client().evaluations.suites.compareModels('suite_123', 'gpt-4o-mini', 'gpt-4o');
    expect(run_a.model_override).toBe('gpt-4o-mini');
    expect(run_b.model_override).toBe('gpt-4o');
  });

  it('reads the latest gate status without triggering a run', async () => {
    const gate = await client().evaluations.suites.getGate('suite_123');
    expect(gate.gate_decision).toBe('passed');
    expect(gate.run_id).toBe('run_123');
  });

  it('runs and awaits the release gate, returning a resolved decision', async () => {
    const gate = await client().evaluations.suites.checkGate('suite_123', { max_wait_seconds: 90 });
    expect(gate.timed_out).toBe(false);
    expect(gate.gate_decision).toBe('failed');
    expect(gate.gate_failure_reasons).toContain('Pass rate 66.7% is below 80.0%.');
  });

  it('reports timed_out when max_wait_seconds elapses before the gate resolves', async () => {
    const gate = await client().evaluations.suites.checkGate('suite_123', { max_wait_seconds: 1 });
    expect(gate.timed_out).toBe(true);
    expect(gate.run_id).toBe('run_timeout');
  });
});

describe('evaluations.reviews', () => {
  it('creates and deletes a review', async () => {
    const review = await client().evaluations.reviews.create('result_1', { verdict: 'agree' });
    expect(review.verdict).toBe('agree');
    await expect(client().evaluations.reviews.delete('rev_1')).resolves.toBeUndefined();
  });
});

describe('evaluations.runs', () => {
  it('lists runs', async () => {
    const runs = await client().evaluations.runs.list();
    expect(runs).toHaveLength(1);
  });

  it('submits an external run', async () => {
    const { run_id } = await client().evaluations.runs.submit({ cases: [{ input: { q: 'a' }, output: 'the answer' }] });
    expect(run_id).toBe('run_ext');
  });

  it('gets run detail and results', async () => {
    const run = await client().evaluations.runs.get('run_123');
    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(1);
  });

  it('throws a typed 404 for an unknown run', async () => {
    await expect(client().evaluations.runs.get('missing')).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('cancels and resumes a run', async () => {
    const cancelled = await client().evaluations.runs.cancel('run_123');
    expect(cancelled.status).toBe('cancelled');
    const resumed = await client().evaluations.runs.resume('run_123');
    expect(resumed.status).toBe('pending');
  });

  it('compares statistically and pairwise', async () => {
    const stat = await client().evaluations.runs.compare('run_123', 'run_456');
    expect(stat.comparison.winner).toBe('run_a');
    const pairwise = await client().evaluations.runs.comparePairwise('run_123', 'run_456');
    expect(pairwise.comparison.cases_compared).toBe(1);
  });
});

describe('evaluations.score', () => {
  it('scores a pair synchronously', async () => {
    const result = await client().evaluations.score({ input: { q: 'hi' }, output: 'hello there' });
    expect(result.passed).toBe(true);
    expect(result.score).toBe(4);
  });
});

describe('evaluations suites that run an agent or a workflow', () => {
  const email = { kind: 'email', count: 1, label: 'Can send a notification email' };
  let seen: { url: string; body: unknown } | null = null;
  const capture = async (request: Request) => ({ url: request.url, body: request.method === 'GET' ? null : await request.json() });

  it('creates an agent suite with the agent id and no intent, and the acknowledgement when it is given', async () => {
    server.use(http.post(`${BASE_URL}/v1/evals/suites`, async ({ request }) => {
      seen = await capture(request);
      return HttpResponse.json({ success: true, data: { suite: { ...fixtureSuite, target_type: 'agent', target_id: 'ag_1', domain_key: null, intent_key: null, side_effects_acknowledged: true } } }, { status: 201 });
    }));
    const suite = await client().evaluations.suites.create({ name: 'Mailer checks', target_type: 'agent', agent_id: 'ag_1', dataset_id: 'ds_123', acknowledge_side_effects: true });
    expect(seen?.body).toEqual({ name: 'Mailer checks', target_type: 'agent', agent_id: 'ag_1', dataset_id: 'ds_123', acknowledge_side_effects: true });
    expect(suite).toMatchObject({ target_type: 'agent', target_id: 'ag_1', intent_key: null, side_effects_acknowledged: true });
  });

  it('creates a workflow suite', async () => {
    server.use(http.post(`${BASE_URL}/v1/evals/suites`, async ({ request }) => {
      seen = await capture(request);
      return HttpResponse.json({ success: true, data: { suite: { ...fixtureSuite, target_type: 'workflow', target_id: 'wf_1' } } }, { status: 201 });
    }));
    await client().evaluations.suites.create({ name: 'Triage', target_type: 'workflow', workflow_id: 'wf_1', dataset_id: 'ds_123' });
    expect(seen?.body).toMatchObject({ target_type: 'workflow', workflow_id: 'wf_1' });
  });

  it('still creates an intent suite exactly as before, with no target_type', async () => {
    server.use(http.post(`${BASE_URL}/v1/evals/suites`, async ({ request }) => {
      seen = await capture(request);
      return HttpResponse.json({ success: true, data: { suite: fixtureSuite } }, { status: 201 });
    }));
    await client().evaluations.suites.create({ name: 'Refunds', domain_key: 'support', intent_key: 'refund', dataset_id: 'ds_123' });
    expect(seen?.body).toEqual({ name: 'Refunds', domain_key: 'support', intent_key: 'refund', dataset_id: 'ds_123' });
  });

  it('surfaces a refusal for unacknowledged side effects with what could happen', async () => {
    server.use(http.post(`${BASE_URL}/v1/evals/suites`, () => HttpResponse.json(
      { success: false, error: { code: 'SIDE_EFFECTS_NOT_ACKNOWLEDGED', message: 'Running this agent really runs it: can send a notification email.', details: { side_effects: [email] } } }, { status: 409 },
    )));
    const error = await client().evaluations.suites.create({ name: 'Mailer', target_type: 'agent', agent_id: 'ag_1', dataset_id: 'ds_123' }).catch(e => e);
    expect(error).toMatchObject({ name: 'LiyaEngineAPIError', status: 409, code: 'SIDE_EFFECTS_NOT_ACKNOWLEDGED', details: { side_effects: [email] } });
  });

  it('filters suites by target, and acknowledges on update', async () => {
    server.use(
      http.get(`${BASE_URL}/v1/evals/suites`, ({ request }) => { seen = { url: request.url, body: null }; return HttpResponse.json({ success: true, data: { suites: [] } }); }),
      http.patch(`${BASE_URL}/v1/evals/suites/suite_123`, async ({ request }) => { seen = await capture(request); return HttpResponse.json({ success: true, data: { suite: fixtureSuite } }); }),
    );
    await client().evaluations.suites.list({ target_type: 'agent', target_id: 'ag_1' });
    expect(new URL(seen!.url).searchParams.get('target_type')).toBe('agent');
    expect(new URL(seen!.url).searchParams.get('target_id')).toBe('ag_1');
    await client().evaluations.suites.update('suite_123', { acknowledge_side_effects: true });
    expect(seen?.body).toEqual({ acknowledge_side_effects: true });
  });

  it('lists what a suite can run', async () => {
    const options = { intents: [], agents: [{ id: 'ag_1', key: 'mailer', name: 'Mailer', status: 'draft', domain_key: null, side_effects: [email] }], workflows: [], prompts: [{ id: 'p_1', key: 'voice', name: 'Voice', status: 'published', bound_intents: [{ domain_key: 'support', intent_key: 'answer', name: 'Answer' }] }] };
    server.use(http.get(`${BASE_URL}/v1/evals/targets`, () => HttpResponse.json({ success: true, data: options })));
    const listed = await client().evaluations.targets.list();
    expect(listed.agents[0].side_effects[0].kind).toBe('email');
    expect(listed.prompts[0].bound_intents[0].intent_key).toBe('answer');
  });

  it('does not accept a suite with no target to run, at compile time', () => {
    // @ts-expect-error an agent suite needs agent_id
    const noAgent: Parameters<ReturnType<typeof client>['evaluations']['suites']['create']>[0] = { name: 'x', target_type: 'agent', dataset_id: 'd' };
    // @ts-expect-error an intent suite needs domain_key and intent_key
    const noIntent: Parameters<ReturnType<typeof client>['evaluations']['suites']['create']>[0] = { name: 'x', dataset_id: 'd' };
    expect([noAgent, noIntent]).toHaveLength(2);
  });
});

describe('evaluations.runs.get answers', () => {
  it('returns each result with the answer ready to use, not only the engine response', async () => {
    server.use(
      http.get(`${BASE_URL}/v1/evals/runs/run_x`, () => HttpResponse.json({
        success: true,
        data: { id: 'run_x', status: 'completed', stage: null, progress: 100, mean_score: 4, dimension_scores: null, cases_total: 1, cases_passed: 1, started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z', error: null, evaluation_outcome: 'passed', gate_decision: null, gate_failure_reasons: null,
          results: [{ case_id: 'c1', passed: true, scores: [], output: '{"response":{}}', output_text: '{"category":"duplicate"}', output_structured: { category: 'duplicate' }, latency_ms: 10, error: null }] },
      })),
    );
    const run = await client().evaluations.runs.get('run_x');
    expect(run.results[0].output_structured?.category).toBe('duplicate');
    expect(run.results[0].output_text).toBe('{"category":"duplicate"}');
  });
});
