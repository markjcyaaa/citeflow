import type { NormalizedWork } from '@citeflow/core';
import { normalizeDoi, titleSimilarity } from '@citeflow/core';
import type { HealthCheckResult, MetadataProvider, ProviderResponse, TitleQuery } from './types';
import { ProviderHttpError, fetchJson } from './http';
import { buildProviderResponse } from './response';
import { parseOpenAlexWork } from './normalize';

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
    this.baseUrl = (opts.baseUrl ?? 'https://api.openalex.org').replace(/\/$/, '');
    this.apiKey = opts.apiKey;
    this.mailto = opts.mailto;
    this.timeoutMs = opts.timeoutMs ?? 6000;
  }

  /** Attach api_key and polite-pool mailto. The URL is never logged. */
  private withAuth(u: URL): URL {
    if (this.apiKey) u.searchParams.set('api_key', this.apiKey);
    if (this.mailto) u.searchParams.set('mailto', this.mailto);
    return u;
  }

  async lookupByDoi(doi: string, signal?: AbortSignal): Promise<ProviderResponse> {
    const started = Date.now();
    const norm = normalizeDoi(doi);
    if (!norm) throw new ProviderHttpError(0, 'Invalid DOI', { code: 'INVALID_DOI' });
    const encoded = norm.split('/').map(encodeURIComponent).join('/');
    const u = this.withAuth(new URL(this.baseUrl + '/works/https://doi.org/' + encoded));
    try {
      const { data } = await fetchJson(u.toString(), { timeoutMs: this.timeoutMs, signal });
      const work = parseOpenAlexWork(this.id, data);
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
    const u = this.withAuth(new URL(this.baseUrl + '/works'));
    u.searchParams.set('filter', 'title.search:' + query.title);
    u.searchParams.set('per-page', String(Math.min(25, Math.max(limit * 2, 5))));
    const { data } = await fetchJson(u.toString(), { timeoutMs: this.timeoutMs, signal });
    const results: any[] = Array.isArray((data as any)?.results) ? (data as any).results : [];
    const works: NormalizedWork[] = [];
    for (const item of results) {
      const w = parseOpenAlexWork(this.id, item);
      if (w) works.push(w);
    }
    const ranked = works
      .map((w) => ({ w, sim: titleSimilarity(query.title, w.title) }))
      .filter((x) => x.sim >= 0.3)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, limit)
      .map((x) => x.w);
    return buildProviderResponse(this.id, 'ok', ranked, started);
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const started = Date.now();
    try {
      const u = this.withAuth(new URL(this.baseUrl + '/works'));
      u.searchParams.set('per-page', '1');
      u.searchParams.set('select', 'id');
      await fetchJson(u.toString(), { timeoutMs: Math.min(this.timeoutMs, 5000) });
      return { ok: true, latencyMs: Date.now() - started, quotaRemaining: null };
    } catch {
      return { ok: false, latencyMs: Date.now() - started, quotaRemaining: null };
    }
  }
}
