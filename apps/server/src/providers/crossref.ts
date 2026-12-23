import { normalizeDoi } from '@citeflow/core';
import {
  buildCrossrefHealthUrl,
  buildCrossrefSearchUrl,
  buildCrossrefWorkUrl,
  buildProviderResponse,
  parseCrossrefEntity,
  parseCrossrefSearchResults,
} from '@citeflow/core';
import type { HealthCheckResult, MetadataProvider, ProviderResponse, TitleQuery } from './types';
import { ProviderHttpError, fetchJson } from './http';

export interface CrossrefOptions {
  baseUrl?: string;
  mailto?: string;
  timeoutMs?: number;
}

export class CrossrefProvider implements MetadataProvider {
  id = 'crossref';
  displayName = 'Crossref';
  private baseUrl: string;
  private mailto?: string;
  private timeoutMs: number;

  constructor(opts: CrossrefOptions = {}) {
    this.baseUrl = opts.baseUrl ?? 'https://api.crossref.org';
    this.mailto = opts.mailto;
    this.timeoutMs = opts.timeoutMs ?? 6000;
  }

  private headers(): Record<string, string> {
    return { 'User-Agent': this.mailto ? 'CiteFlow/1.0 (mailto:' + this.mailto + ')' : 'CiteFlow/1.0' };
  }

  async lookupByDoi(doi: string, signal?: AbortSignal): Promise<ProviderResponse> {
    const started = Date.now();
    const norm = normalizeDoi(doi);
    const url = norm ? buildCrossrefWorkUrl(norm, { baseUrl: this.baseUrl, mailto: this.mailto }) : undefined;
    if (!url) throw new ProviderHttpError(0, 'Invalid DOI', { code: 'INVALID_DOI' });
    try {
      const { data } = await fetchJson(url, { timeoutMs: this.timeoutMs, signal, headers: this.headers() });
      const work = parseCrossrefEntity(this.id, data);
      return buildProviderResponse(this.id, 'ok', work ? [work] : [], started);
    } catch (err) {
      if (err instanceof ProviderHttpError && err.status === 404) {
        return buildProviderResponse(this.id, 'not_found', [], started);
      }
      throw err;
    }
  }

  async searchByTitle(query: TitleQuery, signal?: AbortSignal): Promise<ProviderResponse> {
    const started = Date.now();
    const limit = query.limit ?? 5;
    const url = buildCrossrefSearchUrl(query.title, limit, { baseUrl: this.baseUrl, mailto: this.mailto });
    const { data } = await fetchJson(url, { timeoutMs: this.timeoutMs, signal, headers: this.headers() });
    const ranked = parseCrossrefSearchResults(this.id, data, query.title, limit);
    return buildProviderResponse(this.id, 'ok', ranked, started);
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const started = Date.now();
    try {
      const url = buildCrossrefHealthUrl({ baseUrl: this.baseUrl, mailto: this.mailto });
      await fetchJson(url, { timeoutMs: Math.min(this.timeoutMs, 5000), headers: this.headers() });
      return { ok: true, latencyMs: Date.now() - started, quotaRemaining: null };
    } catch {
      return { ok: false, latencyMs: Date.now() - started, quotaRemaining: null };
    }
  }
}
