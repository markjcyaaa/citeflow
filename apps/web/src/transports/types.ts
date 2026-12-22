import type { BibEntry, FaultType, ProviderHealthSnapshot, VerificationRecord } from '@citeflow/core';

export interface VerificationTransport {
  mode: 'local_http' | 'static_replay';
  verifyBatch(entries: BibEntry[], options?: { signal?: AbortSignal }): Promise<VerificationRecord[]>;
  verifySingle(entry: BibEntry, options?: { strategy?: 'auto' | 'title' }): Promise<VerificationRecord>;
  getProviderHealth(): Promise<Record<string, ProviderHealthSnapshot>>;
  setFaultSimulation?(providerId: string, fault: FaultType): Promise<void>;
}
