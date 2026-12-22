import type { NormalizedWork } from '@citeflow/core';
import { normalizeDoi, titleSimilarity } from '@citeflow/core';
import type { HealthCheckResult, MetadataProvider, ProviderResponse, TitleQuery } from './types';
import { ProviderHttpError, fetchJson } from './http';
import { buildProviderResponse } from './response';
import { parseCrossrefWork } from './normalize';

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
    this.baseUrl = (opts.baseUrl ?? 'https://api.crossref.org').replace(/\/$/, '');
    this.mailto = opts.mailto;
    this.timeoutMs = opts.timeoutMs ?? 6000;
  }

  private headers(): Record<string, string> {
    return { 'User-Agent': this.mailto ? 'CiteFlow/1.0 (mailto:' + this.mailto + ')' : 'CiteFlow/1.0' };
  }

  private addMailto(u: URL): URL {
    if (this.mailto) u.searchParams.set('mailto', this.mailto);
    return u;
  }

  async lookupByDoi(doi: string, signal?: AbortSignal): Promise<ProviderResponse> {
    const started = Date.now();
    const norm = normalizeDoi(doi);
    if (!norm) throw new ProviderHttpError(0, 'Invalid DOI', { code: 'INVALID_DOI' });
    const u = this.addMailto(new URL(this.baseUrl + '/works/' + encodeURIComponent(norm)));
    try {
      const { data } = await fetchJson(u.toString(), { timeoutMs: this.timeoutMs, signal, headers: this.headers() });
      const work = parseCrossrefWork(this.id, (data as any)?.message);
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
    const u = this.addMailto(new URL(this.baseUrl + '/works'));
    u.searchParams.set('query.bibliographic', query.title);
    u.searchParams.set('rows', String(Math.min(20, Math.max(limit * 2, 5))));
    u.searchParams.set('select', 'DOI,title,subtitle,author,issued,published-print,published-online,container-title,URL,type');
    const { data } = await fetchJson(u.toString(), { timeoutMs: this.timeoutMs, signal, headers: this.headers() });
    const items: any[] = Array.isArray((data as any)?.message?.items) ? (data as any).message.items : [];
    const works: NormalizedWork[] = [];
    for (const item of items) {
      const w = parseCrossrefWork(this.id, item);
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
      const u = this.addMailto(new URL(this.baseUrl + '/works'));
      u.searchParams.set('rows', '0');
      await fetchJson(u.toString(), { timeoutMs: Math.min(this.timeoutMs, 5000), headers: this.headers() });
      return { ok: true, latencyMs: Date.now() - started, quotaRemaining: null };
    } catch {
      return { ok: false, latencyMs: Date.now() - started, quotaRemaining: null };
    }
  }
}
