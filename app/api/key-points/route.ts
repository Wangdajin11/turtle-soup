import { NextRequest, NextResponse } from 'next/server';
import { analyzeKeyPoints } from '@/lib/ai';
import { heuristicKeyPoints } from '@/lib/key-points';
import { cleanDifficulty, cleanText, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { getClientIp } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/key-points { soup_face, answer_key, difficulty }
 *
 * 给「玩家自建谜题」用的 AI 分析接口：**只分析、不落库**。
 * 结果返回给作者在发布页逐条编辑，最终由 POST /api/library 一起提交。
 *
 * AI 上游 429 / 超时时不返回 502，改用纯本地启发式给出可用得分点，
 * 保证「AI 分析」这个按钮在任何时候都有结果。
 */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    // 分析是一次 LLM 调用，比普通投稿贵，单独收紧限流
    const limit = rateLimit(`key-points:${ip}`, 8, 10 * 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter, '分析次数过多，请稍后再试');

    const body = await readJson(req);
    if (!body) return jsonError('请求格式不正确');

    const soupFace = cleanText(body.soup_face, 2000);
    const answerKey = cleanText(body.answer_key, 3000);
    const difficulty = cleanDifficulty(body.difficulty, 2);

    if (soupFace.length < 20) return jsonError('请先写好汤面（至少 20 字）');
    if (answerKey.length < 20) return jsonError('请先写好谜底（至少 20 字）');

    try {
      const analysis = await analyzeKeyPoints(soupFace, answerKey, difficulty);
      return NextResponse.json({
        ...analysis,
        source: 'ai',
        notice: '已由 AI 抽取关键事实，请逐条核对并调整权重后再发布',
      });
    } catch (aiError: any) {
      console.warn('[key-points] AI 分析不可用，改用本地启发式：', String(aiError?.message || aiError));
      return NextResponse.json({
        points: heuristicKeyPoints(answerKey, soupFace),
        hints: [],
        source: 'local',
        notice: 'AI 分析服务暂不可用，已用本地规则生成建议得分点；请手动核对，提示可自行填写',
      });
    }
  } catch (error: any) {
    console.error('[key-points] 失败：', error);
    return jsonError('分析失败，请稍后重试', 500);
  }
}
