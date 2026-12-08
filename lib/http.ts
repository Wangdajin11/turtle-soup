import { NextResponse } from 'next/server';

export function jsonError(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function tooManyRequests(retryAfter: number, message = '请求过于频繁，请稍后再试') {
  return NextResponse.json(
    { error: message, retryAfter },
    { status: 429, headers: { 'Retry-After': String(retryAfter) } }
  );
}

/** 安全读取 JSON body；非法 JSON 返回 null 而不是抛错 */
export async function readJson(req: Request): Promise<Record<string, any> | null> {
  try {
    const data = await req.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

// 入参清洗的纯函数实现放在 lib/validate.ts，这里转发一份，保持调用方只 import 一个模块
export { cleanDifficulty, cleanTags, cleanText, isLikelyId } from './validate';
