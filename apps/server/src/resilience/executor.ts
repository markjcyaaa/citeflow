import type {
  CircuitState,
  FaultType,
  ProviderHealthSnapshot,
  ProviderResponse,
  ProviderStats,
} from '@citeflow/core';
import { normalizeDoi, normalizeTitle } from '@citeflow/core';
import type { MetadataProvider, TitleQuery } from '../providers/types';
import { ProviderHttpError } from '../providers/http';
import type { Logger } from '../logger';
import { TokenBucketRateLimiter, defaultSleep } from './rateLimiter';
import { CircuitBreaker } from './circuitBreaker';
import { TtlCache } from './cache';
import { isRetryableError } from './retryPolicy';

export type ExecuteRequest =
  | { op: 'lookupByDoi'; doi: string }
  | { op: 'searchByTitle'; query: TitleQuery };

export interface ResilientExecutorDeps {
  provider: MetadataProvider;
  rateLimiter: TokenBucketRateLimiter;
  breaker: CircuitBreaker;
  cache: TtlCache<ProviderResponse>;
  retry: { maxRetries: number; baseDelayMs: number; sleep?: (ms: number) => Promise<void> };
  timeoutMs: number;
  getFault: (providerId: string) => FaultType;
  logger?: Logger;
  now?: () => number;
}

/**
 * Wraps a MetadataProvider with rate limiting, retry/backoff, circuit breaking,
 * TTL caching, fault injection, and per-provider telemetry.
 */
export class ResilientProviderExecutor {
  readonly provider: MetadataProvider;
  private deps: ResilientExecutorDeps;
  private stats: ProviderStats = {
    requests: 0,
    success: 0,
    notFound: 0,
    errors: 0,
    totalLatencyMs: 0,
    avgLatencyMs: 0,
    lastLatencyMs: 0,
  };

  constructor(deps: ResilientExecutorDeps) {
    this.deps = deps;
    this.provider = deps.provider;
  }

  getStats(): ProviderStats {
    return { ...this.stats };
  }

  getCircuitState(): CircuitState {
    return this.deps.breaker.getState();
  }

  private finish(response: ProviderResponse): ProviderResponse {
    this.stats.requests += 1;
    this.stats.totalLatencyMs += response.latencyMs;
    this.stats.avgLatencyMs = Math.round(this.stats.totalLatencyMs / this.stats.requests);
    this.stats.lastLatencyMs = response.latencyMs;
    if (response.status === 'ok' || response.status === 'not_found') {
      this.stats.success += 1;
      if (response.status === 'not_found') this.stats.notFound += 1;
    } else {
      this.stats.errors += 1;
      this.stats.lastError = response.status + (response.errorCode ? ':' + response.errorCode : '');
      this.stats.lastErrorAt = response.fetchedAt;
    }
    return response;
  }

  private simulateFault(providerId: string, fault: FaultType): ProviderResponse {
    const base = {
      providerId,
      ok: false,
      latencyMs: 0,
      fetchedAt: new Date().toISOString(),
      candidates: [] as ProviderResponse['candidates'],
    };
    switch (fault) {
      case 'timeout':
        return { ...base, status: 'timeout', errorCode: 'SIMULATED_TIMEOUT', errorParams: { fault } };
      case 'rate_limit_429':
        return { ...base, status: 'rate_limited', errorCode: 'SIMULATED_RATE_LIMIT_429', errorParams: { fault } };
      case 'server_500':
        return { ...base, status: 'error', errorCode: 'SIMULATED_SERVER_500', errorParams: { fault } };
      case 'schema_drift':
        return { ...base, status: 'error', errorCode: 'SCHEMA_DRIFT', errorParams: { fault } };
      default:
        return { ...base, status: 'error', errorCode: 'SIMULATED_ERROR', errorParams: { fault } };
    }
  }

  private toFailureResponse(providerId: string, err: unknown, latencyMs: number): ProviderResponse {
    const fetchedAt = new Date().toISOString();
    if (err instanceof ProviderHttpError) {
      if (err.code === 'TIMEOUT') {
        return { providerId, ok: false, status: 'timeout', latencyMs, fetchedAt, candidates: [], errorCode: 'TIMEOUT' };
      }
      if (err.status === 429) {
        return { providerId, ok: false, status: 'rate_limited', latencyMs, fetchedAt, candidates: [], errorCode: 'HTTP_429' };
      }
      return {
        providerId,
        ok: false,
        status: 'error',
        latencyMs,
        fetchedAt,
        candidates: [],
        errorCode: err.code,
        ...(err.status > 0 ? { errorParams: { httpStatus: err.status } } : {}),
      };
    }
    return { providerId, ok: false, status: 'error', latencyMs, fetchedAt, candidates: [], errorCode: 'UNKNOWN_ERROR' };
  }

  async execute(req: ExecuteRequest): Promise<ProviderResponse> {
    const providerId = this.provider.id;
    const cacheKey =
      req.op === 'lookupByDoi'
        ? 'doi:' + (normalizeDoi(req.doi) ?? req.doi)
        : 'search:' + normalizeTitle(req.query.title) + '|' + String(req.query.limit ?? 5);

    if (!this.deps.breaker.canRequest()) {
      const resp: ProviderResponse = {
        providerId,
        ok: false,
        status: 'circuit_open',
        latencyMs: 0,
        fetchedAt: new Date().toISOString(),
        candidates: [],
        errorCode: 'CIRCUIT_OPEN',
        errorParams: { providerId },
      };
      return this.finish(resp);
    }

    // Fault simulation must stay observable for live demos, so it overrides cached responses.
    const fault = this.deps.getFault(providerId);
    if (fault && fault !== 'none') {
      const simulated = this.simulateFault(providerId, fault);
      this.deps.breaker.onFailure();
      return this.finish(simulated);
    }

    const cached = this.deps.cache.get(cacheKey);
    if (cached) {
      return { ...cached, latencyMs: 0, fromCache: true, fetchedAt: new Date().toISOString() };
    }

    const started = Date.now();
    const maxRetries = this.deps.retry.maxRetries;
    let lastErr: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const resp = await this.deps.rateLimiter.schedule(() => {
          if (req.op === 'lookupByDoi') return this.provider.lookupByDoi(req.doi);
          return this.provider.searchByTitle(req.query);
        });
        const normalized: ProviderResponse = {
          ...resp,
          providerId,
          latencyMs: Math.max(resp.latencyMs || 0, Date.now() - started),
          fetchedAt: resp.fetchedAt || new Date().toISOString(),
        };
        if (normalized.status === 'ok' || normalized.status === 'not_found') {
          this.deps.breaker.onSuccess();
          this.finish(normalized);
          this.deps.cache.set(cacheKey, normalized);
          return normalized;
        }
        // Provider returned a failure status without throwing.
        this.deps.breaker.onFailure();
        return this.finish(normalized);
      } catch (err) {
        lastErr = err;
        if (err instanceof ProviderHttpError) {
          if (err.status === 429) {
            const retryAfterMs = err.retryAfterMs ?? 1000;
            this.deps.rateLimiter.penalize(retryAfterMs);
            break;
          }
          if (isRetryableError(err) && attempt < maxRetries) {
            const delay = this.deps.retry.baseDelayMs * Math.pow(2, attempt);
            const sleep = this.deps.retry.sleep ?? defaultSleep;
            this.deps.logger?.warn('provider request failed; retrying', {
              providerId,
              attempt: attempt + 1,
              errorCode: err.code,
              delayMs: delay,
            });
            await sleep(delay);
            continue;
          }
        }
        break;
      }
    }

    const failure = this.toFailureResponse(providerId, lastErr, Date.now() - started);
    this.deps.breaker.onFailure();
    this.deps.logger?.warn('provider request failed', {
      providerId,
      status: failure.status,
      errorCode: failure.errorCode,
      latencyMs: failure.latencyMs,
    });
    return this.finish(failure);
  }

  async healthCheck(): Promise<ProviderHealthSnapshot> {
    const providerId = this.provider.id;
    const fault = this.deps.getFault(providerId);
    const circuitState = this.deps.breaker.getState();
    let ok = false;
    let latencyMs = 0;
    let quotaRemaining: number | null = null;
    let healthErrorCode: ProviderHealthSnapshot['healthErrorCode'];
    let healthErrorParams: ProviderHealthSnapshot['healthErrorParams'];

    if (fault && fault !== 'none') {
      ok = false;
      healthErrorCode = 'fault_simulation_active';
      healthErrorParams = { fault };
    } else if (circuitState === 'open') {
      ok = false;
      healthErrorCode = 'circuit_breaker_open';
    } else {
      const started = Date.now();
      try {
        const res = await this.provider.healthCheck();
        ok = res.ok;
        latencyMs = res.latencyMs ?? Math.max(0, Date.now() - started);
        quotaRemaining = res.quotaRemaining ?? null;
        if (!ok) healthErrorCode = 'health_check_failed';
      } catch (err) {
        ok = false;
        latencyMs = Math.max(0, Date.now() - started);
        healthErrorCode = 'health_check_error';
        healthErrorParams = { errorCode: err instanceof ProviderHttpError ? err.code : 'UNKNOWN_ERROR' };
      }
    }

    const snapshot: ProviderHealthSnapshot = {
      providerId,
      ok,
      latencyMs,
      quotaRemaining,
      circuitState,
      consecutiveFailures: this.deps.breaker.getConsecutiveFailures(),
      stats: this.getStats(),
      simulatedFault: fault && fault !== 'none' ? fault : 'none',
      checkedAt: new Date().toISOString(),
    };
    if (healthErrorCode) snapshot.healthErrorCode = healthErrorCode;
    if (healthErrorParams) snapshot.healthErrorParams = healthErrorParams;
    return snapshot;
  }
}
