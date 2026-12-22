import { ProviderHttpError } from '../providers/http';

export interface RetryPolicyOptions {
  maxRetries: number;
  baseDelayMs: number;
  sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retry only on network/timeout errors and 5xx. Never retry 400/404/429. */
export function isRetryableError(err: unknown): boolean {
  if (!(err instanceof ProviderHttpError)) return false;
  if (err.code === 'TIMEOUT' || err.code === 'NETWORK') return true;
  return err.status >= 500 && err.status < 600;
}

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryPolicyOptions,
  shouldRetry: (err: unknown) => boolean = isRetryableError,
): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= opts.maxRetries || !shouldRetry(err)) throw err;
      const delay = opts.baseDelayMs * Math.pow(2, attempt);
      await sleep(delay);
    }
  }
  throw lastErr;
}
