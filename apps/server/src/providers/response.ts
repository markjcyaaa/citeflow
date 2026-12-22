import type { NormalizedWork, ProviderResponse, ProviderStatus } from '@citeflow/core';

export function buildProviderResponse(
  providerId: string,
  status: ProviderStatus,
  candidates: NormalizedWork[],
  startedAt: number,
  extra: Partial<ProviderResponse> = {},
): ProviderResponse {
  return {
    providerId,
    ok: status === 'ok' || status === 'not_found',
    status,
    latencyMs: Math.max(0, Date.now() - startedAt),
    fetchedAt: new Date().toISOString(),
    candidates,
    ...extra,
  };
}
