import type { BibEntry, FaultType, ProviderHealthSnapshot, VerificationRecord } from '@citeflow/core';
import type { I18nParams } from '../errors';
import { CodedError } from '../errors';
import type { VerificationTransport } from './types';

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
 * Secrets stay on the server; the browser never sees OPENALEX_API_KEY.
 * Errors are thrown as CodedError so the UI can render them in the active language.
 */
export class HttpLocalTransport implements VerificationTransport {
  mode = 'local_http' as const;

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(API_BASE + path, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      });
    } catch {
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

  async verifyBatch(entries: BibEntry[], options?: { signal?: AbortSignal }): Promise<VerificationRecord[]> {
    const taskId = 'task_' + Math.random().toString(36).slice(2, 10);
    return this.request<VerificationRecord[]>('/verify/batch', {
      method: 'POST',
      body: JSON.stringify({ taskId, entries }),
      signal: options?.signal,
    });
  }

  async verifySingle(entry: BibEntry, options?: { strategy?: 'auto' | 'title' }): Promise<VerificationRecord> {
    return this.request<VerificationRecord>('/verify/single', {
      method: 'POST',
      body: JSON.stringify({ entry, strategy: options?.strategy ?? 'auto' }),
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
