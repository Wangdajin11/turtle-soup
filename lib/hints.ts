/**
 * 线索解锁规则（纯函数）。
 *
 * 服务端与前端共用同一套规则：线索不再一次性下发，
 * 只有提问次数达到阈值时才把对应线索返回给客户端。
 * 这样「每 2 问解锁 1 条」才是真的机制，而不是前端切片。
 */

/** 已解锁的线索条数：首次提问解锁第 1 条，之后每 2 次解锁 1 条 */
export function unlockedHintCount(questionCount: number, totalHints: number): number {
  const total = Math.max(0, Math.floor(totalHints) || 0);
  const asked = Math.max(0, Math.floor(questionCount) || 0);
  if (asked <= 0 || total <= 0) return 0;
  const unlocked = 1 + Math.floor((asked - 1) / 2);
  return Math.min(total, Math.max(1, unlocked));
}

/** 取当前可下发的线索 */
export function visibleHints(hints: string[], questionCount: number): string[] {
  const list = Array.isArray(hints) ? hints.filter(h => typeof h === 'string' && h) : [];
  return list.slice(0, unlockedHintCount(questionCount, list.length));
}
