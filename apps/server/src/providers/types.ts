import type { FaultType, NormalizedWork, ProviderResponse, ProviderStatus } from '@citeflow/core';

export type { FaultType, NormalizedWork, ProviderResponse, ProviderStatus };

export interface TitleQuery {
  title: string;
  authors?: string[];
  year?: number;
  limit?: number;
}

export interface HealthCheckResult {
  ok: boolean;
  latencyMs: number;
  quotaRemaining?: number | null;
}

export interface MetadataProvider {
  id: string;
  displayName: string;
  lookupByDoi(doi: string, signal?: AbortSignal): Promise<ProviderResponse>;
  searchByTitle(query: TitleQuery, signal?: AbortSignal): Promise<ProviderResponse>;
  healthCheck(): Promise<HealthCheckResult>;
}
