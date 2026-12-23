import type { BibEntry, FaultType, ProviderHealthSnapshot, VerificationRecord } from '@citeflow/core';

export type TransportMode = 'local_http' | 'browser_direct' | 'static_replay';

export interface BatchProgressEvent {
  entryId: string;
  record: VerificationRecord;
  completed: number;
  total: number;
}

export interface VerifySingleOptions {
  strategy?: 'auto' | 'title';
}

export interface VerificationTransport {
  mode: TransportMode;
  verifyBatch(
    entries: BibEntry[],
    options?: {
      signal?: AbortSignal;
      onProgress?: (event: BatchProgressEvent) => void;
    },
  ): Promise<VerificationRecord[]>;
  verifySingle(entry: BibEntry, signal?: AbortSignal, options?: VerifySingleOptions): Promise<VerificationRecord>;
  getProviderHealth(): Promise<Record<string, ProviderHealthSnapshot>>;
  setFaultSimulation?(providerId: string, fault: FaultType): Promise<void>;
}
