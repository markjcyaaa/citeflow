export class ProviderHttpError extends Error {
  status: number;
  retryAfterMs?: number;
  code: string;

  constructor(status: number, message: string, opts: { retryAfterMs?: number; code?: string } = {}) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    this.retryAfterMs = opts.retryAfterMs;
    this.code = opts.code ?? (status > 0 ? 'HTTP_' + status : 'NETWORK');
  }
}

export const PROVIDER_HOST_ALLOWLIST = ['api.crossref.org', 'api.openalex.org'];

/** Validate outbound URLs against the registered provider host allowlist (https only). */
export function assertAllowedUrl(url: string, allowlist: string[] = PROVIDER_HOST_ALLOWLIST): URL {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ProviderHttpError(0, 'Invalid outbound URL', { code: 'INVALID_URL' });
  }
  if (u.protocol !== 'https:' || !allowlist.includes(u.hostname)) {
    throw new ProviderHttpError(0, 'Outbound host not allowed: ' + u.hostname, { code: 'HOST_NOT_ALLOWED' });
  }
  return u;
}

export function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const secs = Number(header);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date)) {
    const delta = date - Date.now();
    return delta > 0 ? delta : 0;
  }
  return undefined;
}

export interface FetchJsonOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  method?: string;
  allowlist?: string[];
}

export interface FetchJsonResult {
  status: number;
  data: unknown;
  headers: Headers;
}

/**
 * Fetch JSON with allowlist validation, timeout, and typed error mapping.
 * Error messages never contain the request URL (which may carry an API key).
 */
export async function fetchJson(url: string, opts: FetchJsonOptions): Promise<FetchJsonResult> {
  assertAllowedUrl(url, opts.allowlist);
  const timeoutSignal = AbortSignal.timeout(opts.timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal;
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      headers: { Accept: 'application/json', ...(opts.headers ?? {}) },
      signal,
    });
  } catch (err) {
    if (timeoutSignal.aborted) {
      throw new ProviderHttpError(0, 'Request timed out after ' + opts.timeoutMs + ' ms', { code: 'TIMEOUT' });
    }
    if (opts.signal?.aborted) {
      throw new ProviderHttpError(0, 'Request aborted', { code: 'ABORTED' });
    }
    throw new ProviderHttpError(0, 'Network error: ' + (err instanceof Error ? err.message : String(err)), { code: 'NETWORK' });
  }
  if (res.status === 404) {
    throw new ProviderHttpError(404, 'Not found', { code: 'NOT_FOUND' });
  }
  if (res.status === 429) {
    throw new ProviderHttpError(429, 'HTTP 429 Too Many Requests', {
      retryAfterMs: parseRetryAfter(res.headers.get('retry-after')),
      code: 'HTTP_429',
    });
  }
  if (!res.ok) {
    throw new ProviderHttpError(res.status, 'HTTP ' + res.status + ' from provider', { code: 'HTTP_' + res.status });
  }
  try {
    const data: unknown = await res.json();
    return { status: res.status, data, headers: res.headers };
  } catch {
    throw new ProviderHttpError(res.status, 'Provider returned malformed JSON', { code: 'SCHEMA_DRIFT' });
  }
}
