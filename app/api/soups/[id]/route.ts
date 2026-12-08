import { NextRequest, NextResponse } from 'next/server';
import { getPublicSoup } from '@/lib/repo';
import { jsonError } from '@/lib/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/soups/[id]
 * 单题公开视图：标题 + 汤面 + 提示。**不含 answer_key**。
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!id || id.length > 64) return jsonError('谜题不存在', 404);

    const soup = getPublicSoup(id);
    if (!soup) return jsonError('谜题不存在', 404);

    return NextResponse.json(soup);
  } catch (error: any) {
    console.error('[soups/:id] 失败：', error);
    return jsonError('谜题加载失败', 500);
  }
}
