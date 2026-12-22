import type { NormalizedWork } from '@citeflow/core';
import { normalizeDoi } from '@citeflow/core';
import type { HealthCheckResult, MetadataProvider, ProviderResponse, TitleQuery } from '../src/providers/types';
import { buildProviderResponse } from '../src/providers/response';

export const TITLE = 'Recommending Products When Consumers Learn Their Preference Weights';
export const DOI = '10.1287/mksc.2018.1144';

export function makeWork(providerId: string, overrides: Partial<NormalizedWork> = {}): NormalizedWork {
  return {
    providerId,
    externalId: providerId + '-1',
    url: 'https://doi.org/' + DOI,
    doi: DOI,
    title: TITLE,
    authors: ['Dzyabura, Daria', 'Hauser, John R.'],
    year: 2019,
    venue: 'Marketing Science',
    ...overrides,
  };
}

export interface FakeProviderHandlers {
  lookup?: (doi: string) => Promise<NormalizedWork[] | undefined>;
  search?: (query: TitleQuery) => Promise<NormalizedWork[] | undefined>;
  healthOk?: boolean;
}

/** Test double implementing MetadataProvider. Handlers may throw ProviderHttpError. */
export class FakeProvider implements MetadataProvider {
  id: string;
  displayName: string;
  calls: string[] = [];
  private handlers: FakeProviderHandlers;

  constructor(id: string, handlers: FakeProviderHandlers = {}) {
    this.id = id;
    this.displayName = 'Fake ' + id;
    this.handlers = handlers;
  }

  async lookupByDoi(doi: string): Promise<ProviderResponse> {
    const started = Date.now();
    this.calls.push('lookup:' + (normalizeDoi(doi) ?? doi));
    if (!this.handlers.lookup) return buildProviderResponse(this.id, 'not_found', [], started);
    const res = await this.handlers.lookup(doi);
    if (res === undefined) return buildProviderResponse(this.id, 'not_found', [], started);
    return buildProviderResponse(this.id, 'ok', res, started);
  }

  async searchByTitle(query: TitleQuery): Promise<ProviderResponse> {
    const started = Date.now();
    this.calls.push('search:' + query.title.toLowerCase());
    if (!this.handlers.search) return buildProviderResponse(this.id, 'not_found', [], started);
    const res = await this.handlers.search(query);
    if (res === undefined) return buildProviderResponse(this.id, 'not_found', [], started);
    return buildProviderResponse(this.id, 'ok', res, started);
  }

  async healthCheck(): Promise<HealthCheckResult> {
    return { ok: this.handlers.healthOk ?? true, latencyMs: 2, quotaRemaining: null };
  }
}

export function standardFakes() {
  const crossref = new FakeProvider('crossref', {
    lookup: async (doi) => ((normalizeDoi(doi) ?? '') === DOI ? [makeWork('crossref')] : undefined),
    search: async (q) => (q.title.toLowerCase().includes('recommending products') ? [makeWork('crossref')] : undefined),
  });
  const openalex = new FakeProvider('openalex', {
    lookup: async (doi) => ((normalizeDoi(doi) ?? '') === DOI ? [makeWork('openalex', { authors: ['Daria Dzyabura', 'John R. Hauser'] })] : undefined),
    search: async (q) => (q.title.toLowerCase().includes('recommending products') ? [makeWork('openalex', { authors: ['Daria Dzyabura', 'John R. Hauser'] })] : undefined),
  });
  return { crossref, openalex };
}
