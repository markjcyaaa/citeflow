export interface RateLimiterOptions {
  requestsPerSecond: number;
  burst?: number;
  concurrency?: number;
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Per-provider token bucket (default 1 req/s) with serialized execution (concurrency 1).
 * HTTP 429 Retry-After is honored via penalize().
 */
export class TokenBucketRateLimiter {
  private capacity: number;
  private tokens: number;
  private lastRefill: number;
  private pausedUntil = 0;
  private chain: Promise<void> = Promise.resolve();
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;

  constructor(
    private opts: RateLimiterOptions,
    deps: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {},
  ) {
    this.capacity = Math.max(1, opts.burst ?? 1);
    this.tokens = this.capacity;
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? defaultSleep;
    this.lastRefill = this.now();
  }

  private refill(): void {
    const t = this.now();
    const elapsed = Math.max(0, t - this.lastRefill);
    this.lastRefill = t;
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.opts.requestsPerSecond);
  }

  /** Delay the next request (e.g. after an HTTP 429 Retry-After header). */
  penalize(retryAfterMs: number): void {
    const until = this.now() + Math.max(0, retryAfterMs);
    if (until > this.pausedUntil) this.pausedUntil = until;
  }

  private async acquire(): Promise<void> {
    for (;;) {
      const t = this.now();
      const pauseWait = this.pausedUntil - t;
      if (pauseWait > 0) {
        await this.sleep(pauseWait);
        continue;
      }
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const needMs = ((1 - this.tokens) / this.opts.requestsPerSecond) * 1000;
      await this.sleep(Math.max(1, needMs));
    }
  }

  /** Queue a task behind other tasks for this provider (concurrency 1) behind the rate gate. */
  schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(async () => {
      await this.acquire();
      return task();
    });
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
