import { Redis } from 'ioredis';

export interface CacheClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Fixed-window rate limiter returning current count and whether limit is exceeded. */
  incrWithTtl(key: string, windowSeconds: number): Promise<number>;
  close(): Promise<void>;
}

/**
 * In-memory TTL cache used for standalone local development & Vitest suites.
 * Uses identical keyPrefix semantics (`studio:`) as Upstash Redis.
 */
export class MemoryCache implements CacheClient {
  private store = new Map<string, { value: string; expiresAt: number }>();
  private counters = new Map<string, { count: number; expiresAt: number }>();
  constructor(private readonly prefix = 'studio:') {}

  private k(key: string) {
    return key.startsWith(this.prefix) ? key : `${this.prefix}${key}`;
  }

  async get(key: string): Promise<string | null> {
    const full = this.k(key);
    const hit = this.store.get(full);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      this.store.delete(full);
      return null;
    }
    return hit.value;
  }

  private sweepExpiredIfNeeded() {
    if (this.store.size <= 1000 && this.counters.size <= 1000) return;
    const now = Date.now();
    for (const [k, v] of this.store) {
      if (now > v.expiresAt) this.store.delete(k);
    }
    for (const [k, v] of this.counters) {
      if (now > v.expiresAt) this.counters.delete(k);
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.sweepExpiredIfNeeded();
    this.store.set(this.k(key), { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.store.delete(this.k(key));
  }

  async incrWithTtl(key: string, windowSeconds: number): Promise<number> {
    this.sweepExpiredIfNeeded();
    const full = this.k(key);
    const now = Date.now();
    const cur = this.counters.get(full);
    if (!cur || now > cur.expiresAt) {
      this.counters.set(full, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return 1;
    }
    cur.count += 1;
    return cur.count;
  }

  async close(): Promise<void> {
    this.store.clear();
    this.counters.clear();
  }
}

/**
 * Upstash Redis client (TLS rediss://, DB index 0 only, mandatory `studio:` prefix).
 * Zero background polling loops to protect Upstash monthly command quotas.
 */
export class UpstashRedisCache implements CacheClient {
  private client: Redis;

  constructor(url: string, prefix = 'studio:') {
    this.client = new Redis(url, {
      keyPrefix: prefix,
      db: 0,
      maxRetriesPerRequest: 2,
      enableReadyCheck: false,
      lazyConnect: true,
      tls: url.startsWith('rediss://') ? {} : undefined,
    });
    let lastErrLog = 0;
    this.client.on('error', (err) => {
      const now = Date.now();
      if (now - lastErrLog > 30_000) {
        lastErrLog = now;
        console.warn('[studio-service] Redis connection error (falling back gracefully):', err.message);
      }
    });
  }

  async get(key: string): Promise<string | null> {
    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    try {
      await this.client.set(key, value, 'EX', Math.max(1, Math.floor(ttlSeconds)));
    } catch {
      // Fail open on cache write errors
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch {
      // Ignore
    }
  }

  async incrWithTtl(key: string, windowSeconds: number): Promise<number> {
    try {
      const count = await this.client.incr(key);
      if (count === 1) {
        await this.client.expire(key, Math.max(1, Math.floor(windowSeconds)));
      }
      return count;
    } catch {
      return 1;
    }
  }

  async close(): Promise<void> {
    await this.client.quit().catch(() => undefined);
  }
}

export function createCacheClient(upstashUrl: string, prefix = 'studio:'): CacheClient {
  const trimmed = (upstashUrl ?? '').trim();
  if (trimmed.length > 0) {
    if (!/^rediss?:\/\//i.test(trimmed)) {
      console.warn(
        '[studio-service] Ignoring invalid UPSTASH_REDIS_URL (must start with rediss:// or redis://, not https:// REST URL). Falling back to MemoryCache.',
      );
      return new MemoryCache(prefix);
    }
    return new UpstashRedisCache(trimmed, prefix);
  }
  return new MemoryCache(prefix);
}
