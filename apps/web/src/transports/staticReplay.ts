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
import type { VerificationTransport } from './types';

interface ReplayFile {
  generatedAt: string;
  responses: Record<string, ProviderResponse>;
}

const replay = replayData as unknown as ReplayFile;
const REPLAY_PROVIDERS = ['crossref', 'openalex'];
const FAILURE_THRESHOLD = 5;

function emptyStats(): ProviderStats {
  return { requests: 0, success: 0, notFound: 0, errors: 0, totalLatencyMs: 0, avgLatencyMs: 0, lastLatencyMs: 0 };
}

function faultResponse(providerId: string, fault: FaultType): ProviderResponse {
  const base = { providerId, ok: false, latencyMs: 0, fetchedAt: new Date().toISOString(), candidates: [] as ProviderResponse['candidates'] };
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
 * GitHub Pages static replay transport: deterministic verdicts computed by the same
 * pure Core engine from bundled, pre-recorded provider responses. Fault toggles are
 * simulated locally so the Monitor Drawer demo still works without a backend.
 */
export class StaticReplayTransport implements VerificationTransport {
  mode = 'static_replay' as const;
  private faults: Record<string, FaultType> = { crossref: 'none', openalex: 'none' };
  private stats: Record<string, ProviderStats> = { crossref: emptyStats(), openalex: emptyStats() };
  private consecutive: Record<string, number> = { crossref: 0, openalex: 0 };

  private async query(q: ProviderQuery): Promise<ProviderResponse> {
    const providerId = q.providerId;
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

  async verifyBatch(entries: BibEntry[]): Promise<VerificationRecord[]> {
    const records: VerificationRecord[] = [];
    for (const entry of entries) {
      const { record } = await verifyEntryWith(entry, (q) => this.query(q), { activeProviderIds: REPLAY_PROVIDERS });
      records.push(record);
    }
    return records;
  }

  async verifySingle(entry: BibEntry, options?: { strategy?: 'auto' | 'title' }): Promise<VerificationRecord> {
    const { record } = await verifyEntryWith(entry, (q) => this.query(q), {
      activeProviderIds: REPLAY_PROVIDERS,
      forceTitleSearch: options?.strategy === 'title',
    });
    return record;
  }

  async getProviderHealth(): Promise<Record<string, ProviderHealthSnapshot>> {
    const out: Record<string, ProviderHealthSnapshot> = {};
    for (const providerId of REPLAY_PROVIDERS) {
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
    this.faults[providerId] = fault;
    if (fault === 'none') {
      this.consecutive[providerId] = 0;
    }
  }
}
