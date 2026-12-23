import { queryKey, verifyEntryWith } from '@citeflow/core';
import type {
  BibEntry,
  FaultType,
  ProviderHealthSnapshot,
  ProviderQuery,
  ProviderResponse,
  ProviderStats,
  VerificationRecord,
} from '@citeflow/core';
import replayData from '@fixtures/static-replay.json';
import type { BatchProgressEvent, VerificationTransport, VerifySingleOptions } from './types';
import { abortableDelay, createAbortError } from './shared';

interface ReplayFile {
  generatedAt: string;
  responses: Record<string, ProviderResponse>;
}

const replay = replayData as unknown as ReplayFile;
const FAILURE_THRESHOLD = 5;

function deriveReplayProviderIds(responses: Record<string, ProviderResponse>): string[] {
  const ids: string[] = [];
  for (const key of Object.keys(responses)) {
    const parts = key.split('|');
    const id = parts.length >= 3 ? parts[1] : '';
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function emptyStats(): ProviderStats {
  return { requests: 0, success: 0, notFound: 0, errors: 0, totalLatencyMs: 0, avgLatencyMs: 0, lastLatencyMs: 0 };
}

function faultResponse(providerId: string, fault: FaultType): ProviderResponse {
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

/**
 * Static replay transport activated only while an example scenario is loaded.
 * Deterministic verdicts come from the same pure Core engine and bundled responses.
 */
export class StaticReplayTransport implements VerificationTransport {
  mode = 'static_replay' as const;
  private providerIds: string[];
  private faults: Record<string, FaultType> = {};
  private stats: Record<string, ProviderStats> = {};
  private consecutive: Record<string, number> = {};

  constructor(responses: Record<string, ProviderResponse> = replay.responses) {
    this.providerIds = deriveReplayProviderIds(responses);
    for (const id of this.providerIds) {
      this.faults[id] = 'none';
      this.stats[id] = emptyStats();
      this.consecutive[id] = 0;
    }
  }

  private ensureProvider(providerId: string): void {
    if (!this.providerIds.includes(providerId)) this.providerIds.push(providerId);
    if (!this.faults[providerId]) this.faults[providerId] = 'none';
    if (!this.stats[providerId]) this.stats[providerId] = emptyStats();
    if (this.consecutive[providerId] == null) this.consecutive[providerId] = 0;
  }

  private async query(q: ProviderQuery): Promise<ProviderResponse> {
    const providerId = q.providerId;
    this.ensureProvider(providerId);
    const stats = this.stats[providerId];
    const fault = this.faults[providerId] ?? 'none';

    if (fault !== 'none') {
      const consecutive = this.consecutive[providerId] ?? 0;
      if (consecutive >= FAILURE_THRESHOLD) {
        stats.requests += 1;
        stats.errors += 1;
        stats.lastLatencyMs = 0;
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
        stats.lastError = 'circuit_open:CIRCUIT_OPEN';
        stats.lastErrorAt = resp.fetchedAt;
        return resp;
      }
      this.consecutive[providerId] = consecutive + 1;
      const resp = faultResponse(providerId, fault);
      stats.requests += 1;
      stats.errors += 1;
      stats.lastLatencyMs = 0;
      stats.lastError = resp.status + (resp.errorCode ? ':' + resp.errorCode : '');
      stats.lastErrorAt = resp.fetchedAt;
      return resp;
    }

    const recorded = replay.responses[queryKey(q)];
    const resp: ProviderResponse = recorded
      ? { ...recorded, fetchedAt: new Date().toISOString() }
      : {
          providerId,
          ok: true,
          status: 'not_found',
          latencyMs: 35,
          fetchedAt: new Date().toISOString(),
          candidates: [],
        };
    stats.requests += 1;
    stats.totalLatencyMs += resp.latencyMs;
    stats.avgLatencyMs = Math.round(stats.totalLatencyMs / stats.requests);
    stats.lastLatencyMs = resp.latencyMs;
    if (resp.status === 'ok' || resp.status === 'not_found') {
      stats.success += 1;
      if (resp.status === 'not_found') stats.notFound += 1;
    } else {
      stats.errors += 1;
      stats.lastError = resp.status + (resp.errorCode ? ':' + resp.errorCode : '');
      stats.lastErrorAt = resp.fetchedAt;
    }
    return resp;
  }

  private async verifyOne(entry: BibEntry, signal?: AbortSignal, options?: VerifySingleOptions): Promise<VerificationRecord> {
    if (signal?.aborted) throw createAbortError();
    const { record } = await verifyEntryWith(entry, (q) => this.query(q), {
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
      const record = await this.verifyOne(entry, options?.signal);
      records.push(record);
      options?.onProgress?.({
        entryId: entry.id,
        record,
        completed: records.length,
        total: entries.length,
      });
      if (options?.onProgress) {
        await abortableDelay(60, options.signal);
      }
    }
    return records;
  }

  async verifySingle(
    entry: BibEntry,
    signal?: AbortSignal,
    options?: VerifySingleOptions,
  ): Promise<VerificationRecord> {
    return this.verifyOne(entry, signal, options);
  }

  async getProviderHealth(): Promise<Record<string, ProviderHealthSnapshot>> {
    const out: Record<string, ProviderHealthSnapshot> = {};
    for (const providerId of this.providerIds) {
      const fault = this.faults[providerId] ?? 'none';
      const consecutive = this.consecutive[providerId] ?? 0;
      const circuitOpen = fault !== 'none' && consecutive >= FAILURE_THRESHOLD;
      const ok = fault === 'none';
      const snapshot: ProviderHealthSnapshot = {
        providerId,
        ok,
        latencyMs: ok ? 68 : 0,
        quotaRemaining: null,
        circuitState: circuitOpen ? 'open' : 'closed',
        consecutiveFailures: consecutive,
        stats: { ...this.stats[providerId] },
        simulatedFault: fault,
        checkedAt: new Date().toISOString(),
      };
      if (!ok) {
        snapshot.healthErrorCode = circuitOpen ? 'circuit_breaker_open' : 'fault_simulation_active';
        if (!circuitOpen) snapshot.healthErrorParams = { fault };
      }
      out[providerId] = snapshot;
    }
    return out;
  }

  async setFaultSimulation(providerId: string, fault: FaultType): Promise<void> {
    this.ensureProvider(providerId);
    this.faults[providerId] = fault;
    if (fault === 'none') {
      this.consecutive[providerId] = 0;
    }
  }
}
