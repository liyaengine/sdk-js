import { HttpClient } from './http.js';
import { CollectionsResource } from './resources/collections.js';
import { AgentsResource } from './resources/agents.js';
import { WorkflowsResource } from './resources/workflows.js';
import { EvaluationsResource } from './resources/evaluations.js';
import { DomainsResource, IntentsResource } from './resources/domains.js';
import { DocumentsResource } from './resources/documents.js';
import { FilesResource } from './resources/files.js';
import { GuardrailPoliciesResource } from './resources/guardrailPolicies.js';
import { GuardrailsResource } from './resources/guardrails.js';
import { GuardrailTemplatesResource } from './resources/guardrailTemplates.js';
import { RetrievalProfilesResource } from './resources/retrievalProfiles.js';
import { DataSourcesResource } from './resources/dataSources.js';
import { PromptsResource } from './resources/prompts.js';
import { TracesResource } from './resources/traces.js';
import { GapsResource } from './resources/gaps.js';
import { CorrectionsResource } from './resources/corrections.js';
import { HealingResource } from './resources/healing.js';
import { MemoryResource } from './resources/memory.js';

export interface LiyaEngineOptions {
  /** Your tenant's API key (`liya_...`). Required. */
  apiKey: string;
  /** Override the API host — defaults to production. Useful for local/staging. */
  baseUrl?: string;
  /** Per-request timeout in ms. Default 30s. */
  timeoutMs?: number;
  /** Retries on 429/5xx responses and network failures. Default 2. */
  maxRetries?: number;
  /** Inject a custom fetch implementation (tests, non-standard runtimes). */
  fetch?: typeof fetch;
}

const DEFAULT_BASE_URL = 'https://api.liyaengine.ai';

export class LiyaEngine {
  readonly collections: CollectionsResource;
  readonly agents: AgentsResource;
  readonly workflows: WorkflowsResource;
  readonly evaluations: EvaluationsResource;
  readonly domains: DomainsResource;
  readonly intents: IntentsResource;
  readonly documents: DocumentsResource;
  readonly files: FilesResource;
  readonly guardrailPolicies: GuardrailPoliciesResource;
  /** The stateless guardrail check. */
  readonly guardrails: GuardrailsResource;
  readonly guardrailTemplates: GuardrailTemplatesResource;
  readonly retrievalProfiles: RetrievalProfilesResource;
  readonly dataSources: DataSourcesResource;
  readonly prompts: PromptsResource;
  readonly traces: TracesResource;
  readonly gaps: GapsResource;
  readonly corrections: CorrectionsResource;
  readonly healing: HealingResource;
  readonly memory: MemoryResource;

  constructor(options: LiyaEngineOptions) {
    if (!options.apiKey) {
      throw new Error('LiyaEngine: apiKey is required.');
    }
    const http = new HttpClient({
      apiKey: options.apiKey,
      baseUrl: options.baseUrl ?? DEFAULT_BASE_URL,
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      fetch: options.fetch,
    });
    this.collections = new CollectionsResource(http);
    this.agents = new AgentsResource(http);
    this.workflows = new WorkflowsResource(http);
    this.evaluations = new EvaluationsResource(http);
    this.domains = new DomainsResource(http);
    this.intents = new IntentsResource(http);
    this.documents = new DocumentsResource(http);
    this.files = new FilesResource(http);
    this.guardrailPolicies = new GuardrailPoliciesResource(http);
    this.guardrails = new GuardrailsResource(http);
    this.guardrailTemplates = new GuardrailTemplatesResource(http);
    this.retrievalProfiles = new RetrievalProfilesResource(http);
    this.dataSources = new DataSourcesResource(http);
    this.prompts = new PromptsResource(http);
    this.traces = new TracesResource(http);
    this.gaps = new GapsResource(http);
    this.corrections = new CorrectionsResource(http);
    this.healing = new HealingResource(http);
    this.memory = new MemoryResource(http);
  }
}
