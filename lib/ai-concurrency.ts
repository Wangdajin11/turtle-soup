/**
 * AI 调用的进程内并发治理。
 *
 * 目标不是「减少 AI 使用」（用户明确保留自由提问，AI 仍是首选），
 * 而是让高并发下 AI 调用**可控**：
 *  - singleflight：同一题同一问句被多人同时提问时，只打一次上游，其余等待同一结果；
 *  - 有界信号量：同时在途的 AI 请求不超过 AI_MAX_CONCURRENCY，避免瞬时把免费 RPM 打爆；
 *  - 排队超时：宁可快速降级到本地代答并明确标注，也不让玩家无限期空等。
 *
 * 这些都是进程内状态。多实例部署时各实例各自计一份，公网大规模部署应由
 * 边缘网关 / Redis 做全局配额；但即使多实例，本层仍能防止单实例自我压垮。
 */

export class AIBusyError extends Error {
  constructor(message = 'AI 队列繁忙') {
    super(message);
    this.name = 'AIBusyError';
  }
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

const MAX_CONCURRENCY = clampInt(process.env.AI_MAX_CONCURRENCY, 4, 1, 64);
/** DM 是玩家等待中的热路径，排队上限要短；出题/评分是低频冷路径，可多等一会 */
export const DM_QUEUE_WAIT_MS = clampInt(process.env.AI_DM_QUEUE_WAIT_MS, 2_500, 200, 15_000);
export const DOC_QUEUE_WAIT_MS = clampInt(process.env.AI_DOC_QUEUE_WAIT_MS, 12_000, 500, 60_000);

let active = 0;
let peak = 0;
let queuedTotal = 0;
let timedOutTotal = 0;

type Waiter = { resolve: () => void; timer: ReturnType<typeof setTimeout> };
const queue: Waiter[] = [];

/** 尝试立即拿到名额；拿不到则由调用方排队 */
function tryAcquire(): boolean {
  if (active >= MAX_CONCURRENCY) return false;
  active++;
  if (active > peak) peak = active;
  return true;
}

/** 释放名额时直接转交给队首，避免「唤醒后再抢一次」造成的惊群与饿死 */
function release(): void {
  active = Math.max(0, active - 1);
  const next = queue.shift();
  if (!next) return;
  clearTimeout(next.timer);
  active++;
  if (active > peak) peak = active;
  next.resolve();
}

function waitForSlot(waitMs: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const waiter = {} as Waiter;
    const timer = setTimeout(() => {
      const index = queue.indexOf(waiter);
      if (index >= 0) queue.splice(index, 1);
      timedOutTotal++;
      reject(new AIBusyError(`AI 队列等待超过 ${waitMs}ms`));
    }, waitMs);
    waiter.resolve = resolve;
    waiter.timer = timer;
    queue.push(waiter);
    queuedTotal++;
  });
}

/**
 * 在 AI 名额内执行 fn。名额已满时排队，超过 waitMs 抛 AIBusyError，
 * 由调用方决定降级（chat 路由会切本地判定器），绝不无限等待。
 */
export async function withAISlot<T>(fn: () => Promise<T>, waitMs: number): Promise<T> {
  if (!tryAcquire()) await waitForSlot(waitMs);
  try {
    return await fn();
  } finally {
    release();
  }
}

/**
 * singleflight：相同 key 的并发调用共享同一个 Promise，完成后立即从表中移除。
 * 典型收益：TapTap 体验版开服时几十个玩家同时问「有人死了吗？」，上游只收 1 次请求。
 */
const inflight = new Map<string, Promise<unknown>>();

export function singleflight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;

  const promise = Promise.resolve()
    .then(fn)
    .finally(() => {
      // 只删自己，避免极快完成时误删后来者
      if (inflight.get(key) === promise) inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

export function aiConcurrencyStats() {
  return {
    maxConcurrency: MAX_CONCURRENCY,
    active,
    peak,
    queued: queue.length,
    inFlightKeys: inflight.size,
    queuedTotal,
    timedOutTotal,
  };
}

/** 仅供测试：重置累计统计（不改动在途请求） */
export function resetAIStatsForTest(): void {
  peak = 0;
  queuedTotal = 0;
  timedOutTotal = 0;
}
