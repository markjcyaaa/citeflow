import type { FaultConfig, FaultType, ProviderHealthSnapshot, ProviderResponse, ProviderStats, StructuredParams } from '@citeflow/core';
import type { ServerConfig } from './config';
import type { Logger } from './logger';
import { createLogger } from './logger';
import type { MetadataProvider, TitleQuery } from './providers/types';
import { CrossrefProvider } from './providers/crossref';
import { OpenAlexProvider } from './providers/openalex';
import { MockProvider } from './providers/mock';
import { MetadataProviderRegistry } from './providers/registry';
import { ResilientProviderExecutor } from './resilience/executor';
import { TokenBucketRateLimiter } from './resilience/rateLimiter';
import { CircuitBreaker } from './resilience/circuitBreaker';
import { TtlCache } from './resilience/cache';

/** Language-neutral error thrown when a provider id is not registered. */
export class ProviderRegistryError extends Error {
  code = 'UNKNOWN_PROVIDER';
  params: StructuredParams;
  constructor(providerId: string) {
    super('UNKNOWN_PROVIDER');
    this.name = 'ProviderRegistryError';
    this.params = { providers: [providerId] };
  }
}

export interface ProviderQueryInput {
  providerId: string;
  op: 'lookupByDoi' | 'searchByTitle';
  doi?: string;
  title?: string;
  authors?: string[];
  year?: number;
  limit?: number;
}

export interface ProviderRuntime {
  config: ServerConfig;
  defaultProviderIds: string[];
  providerIds(): string[];
  hasProvider(id: string): boolean;
  query(q: ProviderQueryInput): Promise<ProviderResponse>;
  setFault(providerId: string, fault: FaultType): void;
  setFaults(faults: FaultConfig): void;
  getFaults(): FaultConfig;
  health(): Promise<Record<string, ProviderHealthSnapshot>>;
  stats(providerId: string): ProviderStats | undefined;
  executors: Map<string, ResilientProviderExecutor>;
}

export function createRuntime(
  config: ServerConfig,
  options: { logger?: Logger; providers?: MetadataProvider[] } = {},
): ProviderRuntime {
  const logger = options.logger ?? createLogger({ secrets: [config.openalexApiKey], level: config.nodeEnv === 'test' ? 'silent' : 'info' });
  const registry = new MetadataProviderRegistry();
  const providers: MetadataProvider[] =
    options.providers ??
    [
      new CrossrefProvider({ baseUrl: config.crossrefBaseUrl, mailto: config.crossrefMailto, timeoutMs: config.requestTimeoutMs }),
      new OpenAlexProvider({ baseUrl: config.openalexBaseUrl, apiKey: config.openalexApiKey, mailto: config.crossrefMailto, timeoutMs: config.requestTimeoutMs }),
      new MockProvider(),
    ];
  for (const p of providers) registry.register(p);

  const faults = new Map<string, FaultType>();
  const executors = new Map<string, ResilientProviderExecutor>();
  for (const p of registry.list()) {
    executors.set(
      p.id,
      new ResilientProviderExecutor({
        provider: p,
        rateLimiter: new TokenBucketRateLimiter({ requestsPerSecond: config.rateLimit.requestsPerSecond, concurrency: config.rateLimit.concurrency }),
        breaker: new CircuitBreaker({ failureThreshold: config.circuit.failureThreshold, openDurationMs: config.circuit.openDurationMs }),
        cache: new TtlCache<ProviderResponse>(config.cacheTtlMs),
        retry: config.retry,
        timeoutMs: config.requestTimeoutMs,
        getFault: (id) => faults.get(id) ?? 'none',
        logger,
      }),
    );
  }

  const defaultProviderIds = config.defaultProviderIds.filter((id) => registry.has(id));

  return {
    config,
    defaultProviderIds,
    executors,
    providerIds: () => registry.ids(),
    hasProvider: (id) => registry.has(id),
    async query(q: ProviderQueryInput): Promise<ProviderResponse> {
      const ex = executors.get(q.providerId);
      if (!ex) {
        return {
          providerId: q.providerId,
          ok: false,
          status: 'error',
          latencyMs: 0,
          fetchedAt: new Date().toISOString(),
          candidates: [],
          errorCode: 'UNKNOWN_PROVIDER',
          errorParams: { providers: [q.providerId] },
        };
      }
      if (q.op === 'lookupByDoi') {
        return ex.execute({ op: 'lookupByDoi', doi: q.doi ?? '' });
      }
      const query: TitleQuery = { title: q.title ?? '', authors: q.authors, year: q.year, limit: q.limit ?? 5 };
      return ex.execute({ op: 'searchByTitle', query });
    },
    setFault(providerId: string, fault: FaultType): void {
      if (!registry.has(providerId)) throw new ProviderRegistryError(providerId);
      if (fault === 'none') faults.delete(providerId);
      else faults.set(providerId, fault);
    },
    setFaults(map: FaultConfig): void {
      for (const [pid, f] of Object.entries(map)) {
        if (!registry.has(pid)) throw new ProviderRegistryError(pid);
        if (f === 'none') faults.delete(pid);
        else faults.set(pid, f);
      }
    },
    getFaults(): FaultConfig {
      const out: FaultConfig = {};
      for (const id of registry.ids()) out[id] = faults.get(id) ?? 'none';
      return out;
    },
    async health(): Promise<Record<string, ProviderHealthSnapshot>> {
      const out: Record<string, ProviderHealthSnapshot> = {};
      for (const [id, ex] of executors) {
        out[id] = await ex.healthCheck();
      }
      return out;
    },
    stats(providerId: string): ProviderStats | undefined {
      return executors.get(providerId)?.getStats();
    },
  };
}
