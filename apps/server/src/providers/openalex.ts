import { normalizeDoi } from '@citeflow/core';
import {
  buildOpenAlexHealthUrl,
  buildOpenAlexSearchUrl,
  buildOpenAlexWorkUrl,
  buildProviderResponse,
  parseOpenAlexEntity,
  parseOpenAlexSearchResults,
} from '@citeflow/core';
import type { HealthCheckResult, MetadataProvider, ProviderResponse, TitleQuery } from './types';
import { ProviderHttpError, fetchJson } from './http';

export interface OpenAlexOptions {
  baseUrl?: string;
  apiKey?: string;
  mailto?: string;
  timeoutMs?: number;
}

export class OpenAlexProvider implements MetadataProvider {
  id = 'openalex';
  displayName = 'OpenAlex';
  private baseUrl: string;
  private apiKey?: string;
  private mailto?: string;
  private timeoutMs: number;

  constructor(opts: OpenAlexOptions = {}) {
    this.baseUrl = opts.baseUrl ?? 'https://api.openalex.org';
    this.apiKey = opts.apiKey;
    this.mailto = opts.mailto;
    this.timeoutMs = opts.timeoutMs ?? 6000;
  }

  async lookupByDoi(doi: string, signal?: AbortSignal): Promise<ProviderResponse> {
    const started = Date.now();
    const norm = normalizeDoi(doi);
    const url = norm
      ? buildOpenAlexWorkUrl(norm, { baseUrl: this.baseUrl, apiKey: this.apiKey, mailto: this.mailto })
      : undefined;
    if (!url) throw new ProviderHttpError(0, 'Invalid DOI', { code: 'INVALID_DOI' });
    try {
      const { data } = await fetchJson(url, { timeoutMs: this.timeoutMs, signal });
      const work = parseOpenAlexEntity(this.id, data);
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
    const url = buildOpenAlexSearchUrl(query.title, limit, {
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      mailto: this.mailto,
    });
    const { data } = await fetchJson(url, { timeoutMs: this.timeoutMs, signal });
    const ranked = parseOpenAlexSearchResults(this.id, data, query.title, limit);
    return buildProviderResponse(this.id, 'ok', ranked, started);
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const started = Date.now();
    try {
      const url = buildOpenAlexHealthUrl({ baseUrl: this.baseUrl, apiKey: this.apiKey, mailto: this.mailto });
      await fetchJson(url, { timeoutMs: Math.min(this.timeoutMs, 5000) });
      return { ok: true, latencyMs: Date.now() - started, quotaRemaining: null };
    } catch {
      return { ok: false, latencyMs: Date.now() - started, quotaRemaining: null };
    }
  }
}
