import {
  buildCrossrefSearchUrl,
  buildCrossrefWorkUrl,
  buildOpenAlexSearchUrl,
  buildOpenAlexWorkUrl,
  buildProviderResponse,
  parseCrossrefEntity,
  parseCrossrefSearchResults,
  parseOpenAlexEntity,
  parseOpenAlexSearchResults,
  verifyEntryWith,
} from '@citeflow/core';
import type {
  BibEntry,
  CircuitState,
  ProviderHealthSnapshot,
  ProviderQuery,
  ProviderResponse,
  ProviderStats,
  VerificationRecord,
} from '@citeflow/core';
import type { BatchProgressEvent, VerificationTransport, VerifySingleOptions } from './types';
import { abortableDelay, createAbortError, isAbortError } from './shared';

const FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 60_000;

type HttpFailureKind = 'not_found' | 'rate_limited' | 'timeout' | 'error';

class BrowserHttpError extends Error {
  status: number;
  code: string;
  kind: HttpFailureKind;

  constructor(status: number, code: string, kind: HttpFailureKind) {
    super(code);
    this.name = 'BrowserHttpError';
    this.status = status;
    this.code = code;
    this.kind = kind;
  }
}

async function fetchJson(
  url: string,
  opts: { signal?: AbortSignal; timeoutMs: number },
): Promise<unknown> {
  if (opts.signal?.aborted) throw createAbortError();
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  if (opts.signal) opts.signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, opts.timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    } catch (err) {
      if (opts.signal?.aborted || isAbortError(err)) throw createAbortError();
      if (timedOut) throw new BrowserHttpError(0, 'TIMEOUT', 'timeout');
      throw new BrowserHttpError(0, 'NETWORK', 'error');
    }
    if (res.status === 404) throw new BrowserHttpError(404, 'NOT_FOUND', 'not_found');
    if (res.status === 429) throw new BrowserHttpError(429, 'HTTP_429', 'rate_limited');
    if (!res.ok) throw new BrowserHttpError(res.status, 'HTTP_' + res.status, 'error');
    try {
      return (await res.json()) as unknown;
    } catch (err) {
      if (opts.signal?.aborted || isAbortError(err)) throw createAbortError();
      throw new BrowserHttpError(res.status, 'SCHEMA_DRIFT', 'error');
    }
  } finally {
    clearTimeout(timer);
    if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
  }
}

/** Serializes outbound browser requests with a polite 1 req/s spacing. */
class RateQueue {
  private nextSlot = 0;
  private intervalMs: number;

  constructor(intervalMs: number) {
    this.intervalMs = intervalMs;
  }

  async schedule<T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    if (signal?.aborted) throw createAbortError();
    const now = Date.now();
    const startAt = Math.max(now, this.nextSlot);
    this.nextSlot = startAt + this.intervalMs;
    const waitMs = startAt - now;
    if (waitMs > 0) await abortableDelay(waitMs, signal);
    if (signal?.aborted) throw createAbortError();
    return task();
  }
}

interface ProviderState {
  stats: ProviderStats;
  consecutiveFailures: number;
  circuitOpenUntil?: number;
  lastLatencyMs: number;
}

interface ProviderAdapter {
  lookupByDoi(doi: string, signal?: AbortSignal): Promise<ProviderResponse>;
  searchByTitle(title: string, limit: number, signal?: AbortSignal): Promise<ProviderResponse>;
}

export interface BrowserDirectOptions {
  mailto?: string;
  openalexApiKey?: string;
  timeoutMs?: number;
  rateIntervalMs?: number;
}

function emptyStats(): ProviderStats {
  return { requests: 0, success: 0, notFound: 0, errors: 0, totalLatencyMs: 0, avgLatencyMs: 0, lastLatencyMs: 0 };
}

/**
 * GitHub Pages default transport: browsers call Crossref and OpenAlex directly.
 * URL building and response normalization come from the shared @citeflow/core helpers.
 */
export class BrowserDirectTransport implements VerificationTransport {
  mode = 'browser_direct' as const;
  private adapters: Record<string, ProviderAdapter> = {};
  private providerIds: string[] = [];
  private states: Record<string, ProviderState> = {};
  private rate: RateQueue;
  private timeoutMs: number;

  constructor(options: BrowserDirectOptions = {}) {
    const env = import.meta.env as Record<string, string | undefined>;
    const mailto = options.mailto ?? env.VITE_CROSSREF_MAILTO ?? 'citeflow@example.com';
    const apiKey = options.openalexApiKey ?? env.VITE_OPENALEX_API_KEY;
    this.rate = new RateQueue(options.rateIntervalMs ?? 1000);
    this.timeoutMs = options.timeoutMs ?? 6000;

    this.adapters = {
      crossref: {
        lookupByDoi: (doi, signal) => {
          const url = buildCrossrefWorkUrl(doi, { mailto });
          if (!url) return Promise.resolve(this.failureResponse('crossref', 'error', 0, 'INVALID_DOI'));
          return this.execute('crossref', url, signal, (data) => {
            const work = parseCrossrefEntity('crossref', data);
            return work ? [work] : [];
          });
        },
        searchByTitle: (title, limit, signal) =>
          this.execute('crossref', buildCrossrefSearchUrl(title, limit, { mailto }), signal, (data) =>
            parseCrossrefSearchResults('crossref', data, title, limit),
          ),
      },
      openalex: {
        lookupByDoi: (doi, signal) => {
          const url = buildOpenAlexWorkUrl(doi, { mailto, apiKey });
          if (!url) return Promise.resolve(this.failureResponse('openalex', 'error', 0, 'INVALID_DOI'));
          return this.execute('openalex', url, signal, (data) => {
            const work = parseOpenAlexEntity('openalex', data);
            return work ? [work] : [];
          });
        },
        searchByTitle: (title, limit, signal) =>
          this.execute('openalex', buildOpenAlexSearchUrl(title, limit, { mailto, apiKey }), signal, (data) =>
            parseOpenAlexSearchResults('openalex', data, title, limit),
          ),
      },
    };

    this.providerIds = Object.keys(this.adapters);
    for (const id of this.providerIds) {
      this.states[id] = { stats: emptyStats(), consecutiveFailures: 0, lastLatencyMs: 0 };
    }
  }

  private failureResponse(
    providerId: string,
    status: ProviderResponse['status'],
    latencyMs: number,
    errorCode: string,
  ): ProviderResponse {
    return {
      providerId,
      ok: false,
      status,
      latencyMs,
      fetchedAt: new Date().toISOString(),
      candidates: [],
      errorCode,
      errorParams: { providerId },
    };
  }

  private circuitState(state: ProviderState): CircuitState {
    if (state.circuitOpenUntil == null) return 'closed';
    return Date.now() < state.circuitOpenUntil ? 'open' : 'half_open';
  }

  private recordSuccess(state: ProviderState, response: ProviderResponse): void {
    state.stats.requests += 1;
    state.stats.totalLatencyMs += response.latencyMs;
    state.stats.avgLatencyMs = Math.round(state.stats.totalLatencyMs / state.stats.requests);
    state.stats.lastLatencyMs = response.latencyMs;
    state.lastLatencyMs = response.latencyMs;
    if (response.status === 'not_found') state.stats.notFound += 1;
    else state.stats.success += 1;
    state.consecutiveFailures = 0;
    state.circuitOpenUntil = undefined;
  }

  private recordFailure(state: ProviderState, response: ProviderResponse): void {
    state.stats.requests += 1;
    state.stats.errors += 1;
    state.stats.totalLatencyMs += response.latencyMs;
    state.stats.avgLatencyMs = Math.round(state.stats.totalLatencyMs / state.stats.requests);
    state.stats.lastLatencyMs = response.latencyMs;
    state.lastLatencyMs = response.latencyMs;
    state.stats.lastError = response.status + (response.errorCode ? ':' + response.errorCode : '');
    state.stats.lastErrorAt = response.fetchedAt;
    state.consecutiveFailures += 1;
    if (state.consecutiveFailures >= FAILURE_THRESHOLD) {
      state.circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
    }
  }

  private async execute(
    providerId: string,
    url: string,
    signal: AbortSignal | undefined,
    parseCandidates: (data: unknown) => ProviderResponse['candidates'],
  ): Promise<ProviderResponse> {
    if (signal?.aborted) throw createAbortError();
    const state = this.states[providerId];
    if (this.circuitState(state) === 'open') {
      return this.failureResponse(providerId, 'circuit_open', 0, 'CIRCUIT_OPEN');
    }
    return this.rate.schedule(signal, async () => {
      if (signal?.aborted) throw createAbortError();
      const started = Date.now();
      try {
        const data = await fetchJson(url, { signal, timeoutMs: this.timeoutMs });
        const response = buildProviderResponse(providerId, 'ok', parseCandidates(data), started);
        this.recordSuccess(state, response);
        return response;
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) throw createAbortError();
        const latencyMs = Math.max(0, Date.now() - started);
        if (err instanceof BrowserHttpError) {
          if (err.kind === 'not_found') {
            const response = buildProviderResponse(providerId, 'not_found', [], started);
            this.recordSuccess(state, response);
            return response;
          }
          const response = this.failureResponse(providerId, err.kind, latencyMs, err.code);
          this.recordFailure(state, response);
          return response;
        }
        const response = this.failureResponse(providerId, 'error', latencyMs, 'QUERY_ERROR');
        this.recordFailure(state, response);
        return response;
      }
    });
  }

  private async query(q: ProviderQuery, signal?: AbortSignal): Promise<ProviderResponse> {
    if (signal?.aborted) throw createAbortError();
    const adapter = this.adapters[q.providerId];
    if (!adapter) return this.failureResponse(q.providerId, 'error', 0, 'UNKNOWN_PROVIDER');
    if (q.op === 'lookupByDoi') return adapter.lookupByDoi(q.doi ?? '', signal);
    return adapter.searchByTitle(q.title ?? '', q.limit ?? 5, signal);
  }

  async verifySingle(
    entry: BibEntry,
    signal?: AbortSignal,
    options?: VerifySingleOptions,
  ): Promise<VerificationRecord> {
    const { record } = await verifyEntryWith(entry, (q) => this.query(q, signal), {
      activeProviderIds: this.providerIds,
      forceTitleSearch: options?.strategy === 'title',
    });
    if (signal?.aborted) throw createAbortError();
    return record;
  }

  async verifyBatch(
    entries: BibEntry[],
    options?: { signal?: AbortSignal; onProgress?: (event: BatchProgressEvent) => void },
  ): Promise<VerificationRecord[]> {
    const records: VerificationRecord[] = [];
    for (const entry of entries) {
      if (options?.signal?.aborted) throw createAbortError();
      const record = await this.verifySingle(entry, options?.signal);
      if (options?.signal?.aborted) throw createAbortError();
      records.push(record);
      options?.onProgress?.({
        entryId: entry.id,
        record,
        completed: records.length,
        total: entries.length,
      });
    }
    return records;
  }

  async getProviderHealth(): Promise<Record<string, ProviderHealthSnapshot>> {
    const out: Record<string, ProviderHealthSnapshot> = {};
    for (const providerId of this.providerIds) {
      const state = this.states[providerId];
      const circuitState = this.circuitState(state);
      const ok = circuitState === 'closed' && state.consecutiveFailures === 0;
      const snapshot: ProviderHealthSnapshot = {
        providerId,
        ok,
        latencyMs: state.lastLatencyMs,
        quotaRemaining: null,
        circuitState,
        consecutiveFailures: state.consecutiveFailures,
        stats: { ...state.stats },
        checkedAt: new Date().toISOString(),
      };
      if (circuitState === 'open') snapshot.healthErrorCode = 'circuit_breaker_open';
      out[providerId] = snapshot;
    }
    return out;
  }
}
