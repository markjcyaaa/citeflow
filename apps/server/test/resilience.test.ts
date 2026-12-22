import { describe, it, expect, vi } from 'vitest';
import { TokenBucketRateLimiter } from '../src/resilience/rateLimiter';
import { CircuitBreaker } from '../src/resilience/circuitBreaker';
import { TtlCache } from '../src/resilience/cache';
import { withRetry, isRetryableError } from '../src/resilience/retryPolicy';
import { ResilientProviderExecutor } from '../src/resilience/executor';
import { ProviderHttpError, assertAllowedUrl, parseRetryAfter } from '../src/providers/http';
import { FakeProvider, makeWork, DOI } from './fakes';

function makeExecutor(provider: FakeProvider, faultRef: { fault: 'none' | 'timeout' | 'rate_limit_429' | 'server_500' | 'schema_drift' }, delays?: number[]) {
  const limiter = new TokenBucketRateLimiter({ requestsPerSecond: 200 });
  const breaker = new CircuitBreaker({ failureThreshold: 5, openDurationMs: 60000 });
  const cache = new TtlCache<import('@citeflow/core').ProviderResponse>(60000);
  const executor = new ResilientProviderExecutor({
    provider,
    rateLimiter: limiter,
    breaker,
    cache,
    retry: { maxRetries: 2, baseDelayMs: 1000, sleep: async (ms: number) => { delays?.push(ms); } },
    timeoutMs: 6000,
    getFault: () => faultRef.fault,
  });
  return { executor, limiter, breaker, cache };
}

describe('rate limiter', () => {
  it('enforces the configured requests per second and concurrency 1', async () => {
    const limiter = new TokenBucketRateLimiter({ requestsPerSecond: 25 });
    let active = 0;
    let maxActive = 0;
    const started = Date.now();
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        limiter.schedule(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((r) => setTimeout(r, 5));
          active -= 1;
          return n;
        }),
      ),
    );
    const elapsed = Date.now() - started;
    expect(results).toEqual([1, 2, 3]);
    expect(maxActive).toBe(1);
    expect(elapsed).toBeGreaterThanOrEqual(60);
  });

  it('honors Retry-After penalties', async () => {
    const limiter = new TokenBucketRateLimiter({ requestsPerSecond: 100 });
    limiter.penalize(80);
    const started = Date.now();
    await limiter.schedule(async () => 'x');
    expect(Date.now() - started).toBeGreaterThanOrEqual(60);
  });
});

describe('circuit breaker', () => {
  it('opens after 5 consecutive failures, allows one half-open probe after 60s', () => {
    let now = 1000;
    const cb = new CircuitBreaker({ failureThreshold: 5, openDurationMs: 60000, now: () => now });
    for (let i = 0; i < 4; i += 1) cb.onFailure();
    expect(cb.getState()).toBe('closed');
    cb.onFailure();
    expect(cb.getState()).toBe('open');
    expect(cb.canRequest()).toBe(false);
    now += 59999;
    expect(cb.canRequest()).toBe(false);
    now += 1;
    expect(cb.getState()).toBe('half_open');
    expect(cb.canRequest()).toBe(true);
    expect(cb.canRequest()).toBe(false); // only one probe in flight
    cb.onSuccess();
    expect(cb.getState()).toBe('closed');
    expect(cb.getConsecutiveFailures()).toBe(0);
    expect(cb.canRequest()).toBe(true);
  });

  it('reopens when the half-open probe fails', () => {
    let now = 0;
    const cb = new CircuitBreaker({ failureThreshold: 5, openDurationMs: 1000, now: () => now });
    for (let i = 0; i < 5; i += 1) cb.onFailure();
    now += 1000;
    expect(cb.canRequest()).toBe(true);
    cb.onFailure();
    expect(cb.getState()).toBe('open');
    expect(cb.canRequest()).toBe(false);
  });
});

describe('retry policy', () => {
  it('retries 5xx/network/timeout with exponential backoff 1s, 2s (max 2 retries)', async () => {
    const delays: number[] = [];
    let calls = 0;
    const value = await withRetry(
      async () => {
        calls += 1;
        if (calls <= 2) throw new ProviderHttpError(503, 'boom');
        return 'ok';
      },
      { maxRetries: 2, baseDelayMs: 1000, sleep: async (ms) => { delays.push(ms); } },
    );
    expect(value).toBe('ok');
    expect(calls).toBe(3);
    expect(delays).toEqual([1000, 2000]);
    expect(isRetryableError(new ProviderHttpError(0, 'net', { code: 'NETWORK' }))).toBe(true);
    expect(isRetryableError(new ProviderHttpError(0, 'timeout', { code: 'TIMEOUT' }))).toBe(true);
    expect(isRetryableError(new ProviderHttpError(500, '500'))).toBe(true);
  });

  it('never retries 400, 404, or 429', async () => {
    for (const status of [400, 404, 429]) {
      const delays: number[] = [];
      let calls = 0;
      await expect(
        withRetry(
          async () => {
            calls += 1;
            throw new ProviderHttpError(status, 'no retry', { code: status === 429 ? 'HTTP_429' : 'HTTP_' + status });
          },
          { maxRetries: 2, baseDelayMs: 1000, sleep: async (ms) => { delays.push(ms); } },
        ),
      ).rejects.toBeInstanceOf(ProviderHttpError);
      expect(calls).toBe(1);
      expect(delays).toEqual([]);
    }
  });

  it('gives up after maxRetries and rethrows', async () => {
    const delays: number[] = [];
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw new ProviderHttpError(502, 'bad gateway');
        },
        { maxRetries: 2, baseDelayMs: 1000, sleep: async (ms) => { delays.push(ms); } },
      ),
    ).rejects.toThrow('bad gateway');
    expect(calls).toBe(3);
    expect(delays).toEqual([1000, 2000]);
  });
});

describe('TTL cache', () => {
  it('returns cached values until expiry', () => {
    let now = 0;
    const cache = new TtlCache<string>(1000, () => now);
    cache.set('k', 'v');
    expect(cache.get('k')).toBe('v');
    now = 999;
    expect(cache.get('k')).toBe('v');
    now = 1000;
    expect(cache.get('k')).toBeUndefined();
    expect(cache.size).toBe(0);
  });
});

describe('URL allowlist & Retry-After parsing', () => {
  it('validates outbound provider hosts', () => {
    expect(assertAllowedUrl('https://api.crossref.org/works').hostname).toBe('api.crossref.org');
    expect(assertAllowedUrl('https://api.openalex.org/works').hostname).toBe('api.openalex.org');
    expect(() => assertAllowedUrl('https://evil.example.com/steal')).toThrow();
    expect(() => assertAllowedUrl('http://api.crossref.org/works')).toThrow();
    expect(() => assertAllowedUrl('not a url')).toThrow();
  });

  it('parses Retry-After seconds and HTTP dates', () => {
    expect(parseRetryAfter('2')).toBe(2000);
    expect(parseRetryAfter('0')).toBe(0);
    expect(parseRetryAfter(null)).toBeUndefined();
    const future = new Date(Date.now() + 5000).toUTCString();
    const ms = parseRetryAfter(future);
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(6000);
  });
});

describe('resilient provider executor', () => {
  it('retries transient 5xx failures and succeeds', async () => {
    let attempts = 0;
    const provider = new FakeProvider('crossref', {
      lookup: async () => {
        attempts += 1;
        if (attempts <= 2) throw new ProviderHttpError(503, 'temporary');
        return [makeWork('crossref')];
      },
    });
    const delays: number[] = [];
    const { executor, breaker } = makeExecutor(provider, { fault: 'none' }, delays);
    const res = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(res.status).toBe('ok');
    expect(attempts).toBe(3);
    expect(delays).toEqual([1000, 2000]);
    expect(executor.getStats().requests).toBe(1);
    expect(executor.getStats().success).toBe(1);
    expect(breaker.getState()).toBe('closed');
  });

  it('maps exhausted timeouts to status timeout after 2 retries', async () => {
    const provider = new FakeProvider('crossref', {
      lookup: async () => {
        throw new ProviderHttpError(0, 'timed out', { code: 'TIMEOUT' });
      },
    });
    const delays: number[] = [];
    const { executor } = makeExecutor(provider, { fault: 'none' }, delays);
    const res = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(res.status).toBe('timeout');
    expect(res.errorCode).toBe('TIMEOUT');
    expect(delays).toEqual([1000, 2000]);
    expect(provider.calls.length).toBe(3);
  });

  it('honors Retry-After on 429 without retrying', async () => {
    const provider = new FakeProvider('crossref', {
      lookup: async () => {
        throw new ProviderHttpError(429, 'too many', { retryAfterMs: 5000, code: 'HTTP_429' });
      },
    });
    const { executor, limiter } = makeExecutor(provider, { fault: 'none' });
    const spy = vi.spyOn(limiter, 'penalize');
    const res = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(res.status).toBe('rate_limited');
    expect(provider.calls.length).toBe(1);
    expect(spy).toHaveBeenCalledWith(5000);
  });

  it('maps schema drift to error and caches successful lookups', async () => {
    const driftProvider = new FakeProvider('openalex', {
      lookup: async () => {
        throw new ProviderHttpError(200, 'malformed json', { code: 'SCHEMA_DRIFT' });
      },
    });
    const d = makeExecutor(driftProvider, { fault: 'none' });
    const drift = await d.executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(drift.status).toBe('error');
    expect(drift.errorCode).toBe('SCHEMA_DRIFT');
    expect(driftProvider.calls.length).toBe(1);

    const okProvider = new FakeProvider('crossref', { lookup: async () => [makeWork('crossref')] });
    const h = makeExecutor(okProvider, { fault: 'none' });
    const first = await h.executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(first.status).toBe('ok');
    const second = await h.executor.execute({ op: 'lookupByDoi', doi: DOI.toUpperCase() });
    expect(second.status).toBe('ok');
    expect(second.fromCache).toBe(true);
    expect(okProvider.calls.length).toBe(1);
    expect(h.executor.getStats().requests).toBe(1);
  });

  it('fault injection overrides cached responses so live demos stay observable', async () => {
    const provider = new FakeProvider('crossref', { lookup: async () => [makeWork('crossref')] });
    const faultRef: { fault: 'none' | 'timeout' } = { fault: 'none' };
    const { executor } = makeExecutor(provider, faultRef);
    const first = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(first.status).toBe('ok');
    faultRef.fault = 'timeout';
    const faulted = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(faulted.status).toBe('timeout');
    expect(faulted.fromCache).toBeUndefined();
    expect(provider.calls.length).toBe(1);
    faultRef.fault = 'none';
    const cachedAgain = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(cachedAgain.status).toBe('ok');
    expect(cachedAgain.fromCache).toBe(true);
  });

  it('maps not_found and does not count it as an error', async () => {
    const provider = new FakeProvider('crossref', { lookup: async () => undefined });
    const { executor, breaker } = makeExecutor(provider, { fault: 'none' });
    const res = await executor.execute({ op: 'lookupByDoi', doi: '10.9999/nope' });
    expect(res.status).toBe('not_found');
    expect(executor.getStats().notFound).toBe(1);
    expect(executor.getStats().errors).toBe(0);
    expect(breaker.getConsecutiveFailures()).toBe(0);
  });

  it('fault injection timeout trips the circuit breaker after 5 consecutive failures', async () => {
    const provider = new FakeProvider('crossref', { lookup: async () => [makeWork('crossref')] });
    const faultRef: { fault: 'none' | 'timeout' } = { fault: 'timeout' };
    const { executor, breaker } = makeExecutor(provider, faultRef);
    for (let i = 0; i < 5; i += 1) {
      const res = await executor.execute({ op: 'lookupByDoi', doi: '10.1000/fault' + i });
      expect(res.status).toBe('timeout');
      expect(res.errorCode).toBe('SIMULATED_TIMEOUT');
    }
    expect(breaker.getState()).toBe('open');
    const sixth = await executor.execute({ op: 'lookupByDoi', doi: '10.1000/fault5' });
    expect(sixth.status).toBe('circuit_open');
    expect(provider.calls.length).toBe(0); // no real outbound call was made
    const stats = executor.getStats();
    expect(stats.requests).toBe(6);
    expect(stats.errors).toBe(6);
    expect(stats.lastError).toBe('circuit_open:CIRCUIT_OPEN');
  });

  it('supports every simulated fault type and health snapshot reporting', async () => {
    const provider = new FakeProvider('openalex', { lookup: async () => [makeWork('openalex')] });
    const faultRef: { fault: 'none' | 'timeout' | 'rate_limit_429' | 'server_500' | 'schema_drift' } = { fault: 'rate_limit_429' };
    const { executor } = makeExecutor(provider, faultRef);
    expect((await executor.execute({ op: 'lookupByDoi', doi: DOI })).status).toBe('rate_limited');
    faultRef.fault = 'server_500';
    expect((await executor.execute({ op: 'lookupByDoi', doi: DOI })).errorCode).toBe('SIMULATED_SERVER_500');
    faultRef.fault = 'schema_drift';
    const drift = await executor.execute({ op: 'lookupByDoi', doi: DOI });
    expect(drift.status).toBe('error');
    expect(drift.errorCode).toBe('SCHEMA_DRIFT');
    const health = await executor.healthCheck();
    expect(health.ok).toBe(false);
    expect(health.simulatedFault).toBe('schema_drift');
    expect(health.circuitState).toBe('closed');
    faultRef.fault = 'none';
    const healthy = await executor.healthCheck();
    expect(healthy.ok).toBe(true);
  });
});
