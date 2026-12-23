import type { BibEntry, FaultType, ProviderHealthSnapshot, VerificationRecord } from '@citeflow/core';
import type { I18nParams } from '../errors';
import { CodedError } from '../errors';
import type { BatchProgressEvent, VerificationTransport, VerifySingleOptions } from './types';
import { createAbortError, isAbortError } from './shared';

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; params?: I18nParams };
}

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

/** Server error code -> i18n key. Unknown codes surface through errors.api.unknown. */
const API_ERROR_KEYS: Record<string, string> = {
  NOT_FOUND: 'errors.api.notFound',
  INTERNAL_ERROR: 'errors.api.internal',
  VALIDATION_ERROR: 'errors.api.validation',
  TOO_MANY_ENTRIES: 'errors.api.tooManyEntries',
  UNKNOWN_PROVIDER: 'errors.api.unknownProvider',
  NO_ACTIVE_PROVIDERS: 'errors.api.noActiveProviders',
  FAULT_SIM_DISABLED: 'errors.api.faultSimDisabled',
};

function apiError(code: string, params?: I18nParams): CodedError {
  const key = API_ERROR_KEYS[code];
  if (key) {
    if (code === 'FAULT_SIM_DISABLED') {
      return new CodedError(key, { envVar: 'ENABLE_FAULT_SIM', ...(params ?? {}) });
    }
    return new CodedError(key, params);
  }
  return new CodedError('errors.api.unknown', { ...(params ?? {}), code });
}

/**
 * Local full mode transport: calls apps/server /api/v1/* on 127.0.0.1.
 * Batch verification streams entry-by-entry through /verify/single with concurrency 1.
 */
export class HttpLocalTransport implements VerificationTransport {
  mode = 'local_http' as const;

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    if (init?.signal?.aborted) throw createAbortError();
    let res: Response;
    try {
      res = await fetch(API_BASE + path, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      });
    } catch (err) {
      if (init?.signal?.aborted || isAbortError(err)) throw createAbortError();
      throw new CodedError('errors.localServerUnreachable');
    }
    let json: ApiEnvelope<T>;
    try {
      json = (await res.json()) as ApiEnvelope<T>;
    } catch {
      throw new CodedError('errors.unexpectedResponse', { status: res.status });
    }
    if (!json.ok) {
      throw apiError(json.error?.code ?? 'UNKNOWN', json.error?.params);
    }
    return json.data as T;
  }

  async verifyBatch(
    entries: BibEntry[],
    options?: { signal?: AbortSignal; onProgress?: (event: BatchProgressEvent) => void },
  ): Promise<VerificationRecord[]> {
    const records: VerificationRecord[] = [];
    for (const entry of entries) {
      if (options?.signal?.aborted) throw createAbortError();
      const record = await this.verifySingle(entry, options?.signal);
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

  async verifySingle(
    entry: BibEntry,
    signal?: AbortSignal,
    options?: VerifySingleOptions,
  ): Promise<VerificationRecord> {
    return this.request<VerificationRecord>('/verify/single', {
      method: 'POST',
      body: JSON.stringify({ entry, strategy: options?.strategy ?? 'auto' }),
      signal,
    });
  }

  async getProviderHealth(): Promise<Record<string, ProviderHealthSnapshot>> {
    const data = await this.request<{ providers: Record<string, ProviderHealthSnapshot> }>('/health');
    return data.providers;
  }

  async setFaultSimulation(providerId: string, fault: FaultType): Promise<void> {
    await this.request('/debug/fault', {
      method: 'POST',
      body: JSON.stringify({ providerId, fault }),
    });
  }
}
