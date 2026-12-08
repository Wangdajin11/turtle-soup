import { NextRequest, NextResponse } from 'next/server';
import { listScores } from '@/lib/repo';
import { isLikelyId, jsonError } from '@/lib/http';

export const dynamic = 'force-dynamic';

/** GET /api/scores?soup_id=xxx → 该题成绩榜（只含分数，不含玩家身份） */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const soupId = searchParams.get('soup_id');
    if (!isLikelyId(soupId)) return jsonError('缺少或非法的 soup_id');

    return NextResponse.json(listScores(soupId, 20));
  } catch (error: any) {
    console.error('[scores] 失败：', error);
    return jsonError('加载失败', 500);
  }
}
