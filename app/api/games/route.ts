import { NextRequest, NextResponse } from 'next/server';
import { createGame, findActiveGame, finishGame, soupExists } from '@/lib/repo';
import { isLikelyId, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { attachSession, getClientIp, getSessionId } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const MAX_QUESTIONS = 20;

/** POST /api/games { soup_id, force_new? } → 创建或复用一局游戏会话（归属当前匿名会话） */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const limit = rateLimit(`games:post:${ip}`, 20, 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const body = await readJson(req);
    if (!body) return jsonError('请求格式不正确');

    const soupId = body.soup_id;
    if (!isLikelyId(soupId)) return jsonError('缺少或非法的 soup_id');
    if (!soupExists(soupId)) return jsonError('谜题不存在', 404);

    const { sid, isNew } = getSessionId(req);
    const active = findActiveGame(soupId, sid);

    // 玩家主动「重新挑战本题」：结束旧局，另开新局（旧局未提交答案，本就无成绩）
    if (body.force_new === true && active) {
      finishGame(active.id, 'given_up');
    }

    const game = active && body.force_new !== true ? active : createGame(soupId, sid, MAX_QUESTIONS);

    const res = NextResponse.json({
      id: game.id,
      soup_id: game.soup_id,
      question_count: game.question_count,
      max_questions: game.max_questions,
      status: game.status,
      reused: Boolean(active) && body.force_new !== true,
    });
    return attachSession(res, sid, isNew);
  } catch (error: any) {
    console.error('[games] 创建失败：', error);
    return jsonError('开局失败，请稍后重试', 500);
  }
}
