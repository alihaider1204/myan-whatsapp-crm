/**
 * Bounded In-Memory TTL Cache with In-Flight Promise Deduplication.
 * Prevents thundering-herd DB spikes when multiple users or tabs load analytics/dashboards concurrently,
 * while guaranteeing strict memory bounds via FIFO/LRU eviction.
 */
export class BoundedTtlCache<T = any> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>()
  private readonly inflight = new Map<string, Promise<T>>()

  constructor(
    private readonly defaultTtlMs = 30_000,
    private readonly maxEntries = 500,
  ) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key)
      return undefined
    }
    return entry.value
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value
      if (oldestKey !== undefined) this.store.delete(oldestKey)
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs })
  }

  invalidatePrefix(prefix: string): number {
    let count = 0
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key)
        count++
      }
    }
    return count
  }

  clear(): void {
    this.store.clear()
    this.inflight.clear()
  }

  get size(): number {
    return this.store.size
  }

  async getOrSet(key: string, factory: () => Promise<T>, ttlMs = this.defaultTtlMs): Promise<T> {
    const cached = this.get(key)
    if (cached !== undefined) return cached

    const existing = this.inflight.get(key)
    if (existing) return existing

    const promise = factory()
      .then(val => {
        this.set(key, val, ttlMs)
        return val
      })
      .finally(() => {
        this.inflight.delete(key)
      })

    this.inflight.set(key, promise)
    return promise
  }
}
