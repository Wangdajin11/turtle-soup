import { NextRequest, NextResponse } from 'next/server';
import { buildGameView } from '@/lib/game-view';
import { jsonError } from '@/lib/http';
import { getSessionId } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * GET /api/games/[id]
 * 恢复会话：题目公开信息 + 历史问答 + 已解锁线索 + 状态 + 成绩明细。
 * 仅允许会话归属者读取；谜底只在「本局已结束」时下发。
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!id || id.length > 64) return jsonError('会话不存在', 404);

    const { sid } = getSessionId(req);
    const view = buildGameView(id, sid);
    if (!view) return jsonError('会话不存在', 404);

    return NextResponse.json(view);
  } catch (error: any) {
    console.error('[games/:id] 恢复失败：', error);
    return jsonError('会话加载失败', 500);
  }
}
