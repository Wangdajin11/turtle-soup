/**
 * 极简进程内限流（固定窗口）。
 * 单实例足够挡住脚本刷接口；多实例部署请换成 Redis 版。
 *
 * 计数键一律由调用方按【客户端 IP】构造，不得包含可随意伪造的 cookie / 会话 id，
 * 否则攻击者换一个 hsid 就能重置计数、绕过限制。
 *
 * 内存保护：
 *  - 过期桶按 SWEEP_INTERVAL_MS 节流清理（避免每次请求都 O(n) 全量遍历）；
 *  - 桶数硬上限 MAX_BUCKETS，超出时按 Map 插入顺序逐出最旧桶，防止伪造 IP 打爆内存。
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
export const MAX_BUCKETS = 5000;
const SWEEP_INTERVAL_MS = 1000;
let lastSweepAt = 0;

/** 按插入顺序逐出最旧桶，直到不超过上限 */
function evictOverflow() {
  while (buckets.size > MAX_BUCKETS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

/** 清理过期桶；默认带节流，force=true 用于测试或显式巡检 */
function sweep(now: number, force = false) {
  if (!force && now - lastSweepAt < SWEEP_INTERVAL_MS) return;
  lastSweepAt = now;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  evictOverflow();
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): { ok: boolean; retryAfter: number; remaining: number } {
  const now = Date.now();
  sweep(now);

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    // 新桶插入后立即执行上限逐出，保证任何时刻桶数都不超过 MAX_BUCKETS
    if (buckets.size > MAX_BUCKETS) evictOverflow();
    return { ok: true, retryAfter: 0, remaining: limit - 1 };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    return { ok: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000), remaining: 0 };
  }
  return { ok: true, retryAfter: 0, remaining: limit - bucket.count };
}

/** 供自检 / 监控观察桶数量，验证伪造大量 key 时内存不无限增长 */
export function rateLimitStats() {
  return { size: buckets.size, maxBuckets: MAX_BUCKETS, lastSweepAt };
}

/** 仅供测试：强制触发一次全量清理 */
export function forceSweep() {
  sweep(Date.now(), true);
}
