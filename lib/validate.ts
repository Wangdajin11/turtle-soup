/**
 * 入参清洗与校验（纯函数，不依赖 next/server，便于单测）。
 */

/** 清洗文本：去控制字符、去首尾空白、截断到 max 长度 */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

/** 难度只接受 1/2/3，其余一律回退到 fallback */
export function cleanDifficulty(value: unknown, fallback = 1): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.round(n);
  return i >= 1 && i <= 3 ? i : fallback;
}

/** 标签：数组 → 去重、去空、限长、限数量 */
export function cleanTags(value: unknown, maxCount = 5, maxLen = 12): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const tag = cleanText(item, maxLen);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= maxCount) break;
  }
  return out;
}

/** 主键/会话 ID 基本形态校验，避免把任意字符串当主键查询 */
export function isLikelyId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}
