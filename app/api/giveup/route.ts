import { NextRequest, NextResponse } from 'next/server';
import { finishGame, getGameWithSoup, recordGiveup } from '@/lib/repo';
import { jsonError, readJson, tooManyRequests } from '@/lib/http';
import { getClientIp, getSessionId } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/giveup { game_id }
 * 放弃并公布答案：结束本局，记录「已看答案」，此后该题不再计分。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await readJson(req);
    if (!body) return jsonError('请求格式不正确');

    const gameId = typeof body.game_id === 'string' ? body.game_id : '';
    if (!gameId) return jsonError('缺少 game_id');

    const { sid } = getSessionId(req);
    const ip = getClientIp(req);
    // 与 chat/submit 一致：按 IP 计数，避免换 cookie 绕过
    const limit = rateLimit(`giveup:${ip}`, 10, 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const row = getGameWithSoup(gameId);
    if (!row) return jsonError('游戏会话不存在，请重新开始', 404);
    if (row.game.user_id !== sid) return jsonError('无权访问该游戏会话', 403);
    if (row.game.status === 'given_up') {
      return NextResponse.json({ answer_key: row.soup.answer_key, alreadyGivenUp: true });
    }
    if (row.game.status !== 'playing') return jsonError('本局已结束，请重新开始', 409);

    recordGiveup(row.game.soup_id, sid);
    finishGame(gameId, 'given_up');

    return NextResponse.json({ answer_key: row.soup.answer_key });
  } catch (error: any) {
    console.error('[giveup] 失败：', error);
    return jsonError('操作失败，请稍后重试', 500);
  }
}
