import { NextRequest, NextResponse } from 'next/server';
import { reportSoup, soupExists } from '@/lib/repo';
import { cleanText, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { getClientIp, getSessionId } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/soups/[id]/report { reason? }
 * 举报一道题。同一会话对同一题只计一次；
 * 累计达到阈值（3 次）自动转 pending，立刻从题库与游戏页下架，等人工复核。
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!id || id.length > 64) return jsonError('谜题不存在', 404);
    if (!soupExists(id)) return jsonError('谜题不存在', 404);

    const ip = getClientIp(req);
    const limit = rateLimit(`report:${ip}`, 10, 10 * 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter, '举报过于频繁，请稍后再试');

    const body = await readJson(req);
    const reason = cleanText(body?.reason, 200);

    const { sid } = getSessionId(req);
    reportSoup(id, sid, reason);

    // 不回传累计次数与是否下架，避免被用来探测审核状态
    return NextResponse.json({ ok: true, message: '已收到举报，我们会尽快复核' });
  } catch (error: any) {
    console.error('[report] 失败：', error);
    return jsonError('举报失败，请稍后重试', 500);
  }
}
