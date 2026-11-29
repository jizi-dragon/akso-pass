// 状态轮盘短 TTL 缓存

export interface StatusCacheEntry<T> {
  value: T;
  at: number;
}

export class StatusCache<T> {
  private readonly entries = new Map<string, StatusCacheEntry<T>>();

  constructor(
    private readonly ttlMs = 30_000,
    private readonly maxEntries = 30,
  ) {}

  get(key: string, now = Date.now()): T | null {
    const hit = this.entries.get(key);
    if (!hit) {
      return null;
    }
    if (now - hit.at > this.ttlMs) {
      this.entries.delete(key);
      return null;
    }
    return hit.value;
  }

  set(key: string, value: T, now = Date.now()): void {
    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }
    this.entries.set(key, { value, at: now });
  }

  /** 页签切换状态/刷新后，清掉它的全部实例键。 */
  invalidateTab(tabId: number): void {
    const prefix = `${tabId}|`;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
