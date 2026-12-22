export class TtlCache<T> {
  private store = new Map<string, { value: T; expiresAt: number }>();
  private now: () => number;

  constructor(private ttlMs: number, now: () => number = Date.now) {
    this.now = now;
  }

  get(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T): void {
    this.store.set(key, { value, expiresAt: this.now() + this.ttlMs });
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
