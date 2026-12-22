import type { CircuitState } from '@citeflow/core';

export interface CircuitBreakerOptions {
  failureThreshold: number;
  openDurationMs: number;
  now?: () => number;
}

/**
 * Per-provider circuit breaker: opens after N consecutive failures,
 * stays open for openDurationMs, then allows a single half-open probe.
 */
export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenInFlight = false;
  private now: () => number;

  constructor(private opts: CircuitBreakerOptions) {
    this.now = opts.now ?? Date.now;
  }

  private refresh(): void {
    if (this.state === 'open' && this.now() - this.openedAt >= this.opts.openDurationMs) {
      this.state = 'half_open';
      this.halfOpenInFlight = false;
    }
  }

  getState(): CircuitState {
    this.refresh();
    return this.state;
  }

  getConsecutiveFailures(): number {
    return this.consecutiveFailures;
  }

  canRequest(): boolean {
    this.refresh();
    if (this.state === 'closed') return true;
    if (this.state === 'open') return false;
    if (this.halfOpenInFlight) return false;
    this.halfOpenInFlight = true;
    return true;
  }

  onSuccess(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenInFlight = false;
  }

  onFailure(): void {
    this.consecutiveFailures += 1;
    this.halfOpenInFlight = false;
    if (this.state === 'half_open' || this.consecutiveFailures >= this.opts.failureThreshold) {
      this.state = 'open';
      this.openedAt = this.now();
    }
  }

  reset(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenInFlight = false;
  }
}
