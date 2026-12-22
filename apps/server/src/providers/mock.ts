import type { NormalizedWork } from '@citeflow/core';
import { normalizeDoi, titleSimilarity } from '@citeflow/core';
import type { HealthCheckResult, MetadataProvider, ProviderResponse, TitleQuery } from './types';
import { buildProviderResponse } from './response';

/** Deterministic offline provider used by tests and optional local demos. */
export class MockProvider implements MetadataProvider {
  id: string;
  displayName: string;
  private works: NormalizedWork[];

  constructor(works: NormalizedWork[] = [], opts: { id?: string; displayName?: string } = {}) {
    this.works = works;
    this.id = opts.id ?? 'mock';
    this.displayName = opts.displayName ?? 'Mock Provider';
  }

  async lookupByDoi(doi: string): Promise<ProviderResponse> {
    const started = Date.now();
    const d = normalizeDoi(doi);
    const found = d ? this.works.filter((w) => normalizeDoi(w.doi) === d) : [];
    return buildProviderResponse(this.id, found.length > 0 ? 'ok' : 'not_found', found, started);
  }

  async searchByTitle(query: TitleQuery): Promise<ProviderResponse> {
    const started = Date.now();
    const limit = query.limit ?? 5;
    const ranked = this.works
      .map((w) => ({ w, sim: titleSimilarity(query.title, w.title) }))
      .filter((x) => x.sim >= 0.3)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, limit)
      .map((x) => x.w);
    return buildProviderResponse(this.id, 'ok', ranked, started);
  }

  async healthCheck(): Promise<HealthCheckResult> {
    return { ok: true, latencyMs: 1, quotaRemaining: null };
  }
}
