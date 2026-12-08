import { NextRequest, NextResponse } from 'next/server';
import { buildGameView } from '@/lib/game-view';
import { getLatestGame } from '@/lib/repo';
import { isLikelyId, jsonError } from '@/lib/http';
import { getSessionId } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * GET /api/games/latest?soup_id=xxx
 * 该玩家在这道题上的最近一局（任何状态）。
 *
 * 用途：刷新 / 重新进入页面时恢复上一次的结果。
 * 旧实现只复用 status='playing' 的会话，提交后刷新会直接新建一局，
 * 结果页、谜底、命中明细全部丢失，成绩等于白玩。
 * 无会话时返回 { game: null }，前端据此新建。
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const soupId = searchParams.get('soup_id');
    if (!isLikelyId(soupId)) return jsonError('缺少或非法的 soup_id');

    const { sid } = getSessionId(req);
    const game = getLatestGame(soupId, sid);
    if (!game) return NextResponse.json({ game: null });

    const view = buildGameView(game.id, sid);
    if (!view) return NextResponse.json({ game: null });

    return NextResponse.json(view);
  } catch (error: any) {
    console.error('[games/latest] 失败：', error);
    return jsonError('会话加载失败', 500);
  }
}
