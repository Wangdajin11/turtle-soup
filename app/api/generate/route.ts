import { NextRequest, NextResponse } from 'next/server';
import { generateSoup, validateSoup } from '@/lib/ai';
import { createSoup } from '@/lib/repo';
import { cleanDifficulty, cleanText, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { getClientIp } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';
// 生成 + 校验是多次 LLM 调用，放开函数超时上限
export const maxDuration = 120;

/**
 * POST /api/generate { difficulty, tag }
 * 生成并入库一道新谜题，返回公开信息（不含谜底），由前端跳转到游戏页。
 * 这是最贵的接口，限流按 IP 收紧。
 */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const limit = rateLimit(`generate:${ip}`, 3, 10 * 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter, 'AI 出题次数已达上限，请稍后再试');

    const body = await readJson(req);
    const difficulty = cleanDifficulty(body?.difficulty, 2);
    const tag = cleanText(body?.tag, 12);

    let soup: Awaited<ReturnType<typeof generateSoup>> | null = null;
    for (let attempt = 0; attempt < 3 && !soup; attempt++) {
      const candidate = await generateSoup(difficulty, tag || undefined);
      if (!candidate.soup_face || !candidate.answer_key) continue;
      const check = await validateSoup(candidate.soup_face, candidate.answer_key);
      if (check.ok) {
        soup = candidate;
      } else {
        console.log(`[generate] 校验未通过（第${attempt + 1}次）：${check.reason}`);
      }
    }

    if (!soup) return jsonError('AI 出题失败，请稍后重试或先从题库选一题', 502);

    const id = createSoup({
      title: soup.title || '未命名谜题',
      soup_face: soup.soup_face,
      answer_key: soup.answer_key,
      created_by: 'system',
      tags: ['AI生成'],
      difficulty,
      hints: soup.hints,
      key_points: soup.key_points,
    });

    return NextResponse.json({
      id,
      title: soup.title,
      soup_face: soup.soup_face,
      hints: soup.hints,
      difficulty,
    });
  } catch (error: any) {
    console.error('[generate] 失败：', error);
    return jsonError('AI 出题失败，请稍后重试', 502);
  }
}
