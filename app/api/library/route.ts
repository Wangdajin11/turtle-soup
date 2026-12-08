import { NextRequest, NextResponse } from 'next/server';
import { countSoups, createSoup, listSoups, randomSoupId } from '@/lib/repo';
import { cleanDifficulty, cleanTags, cleanText, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { attachSession, getClientIp, getSessionId } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { cleanKeyPoints, heuristicKeyPoints } from '@/lib/key-points';
import { screenSoup } from '@/lib/moderation';

/** 提示：去重、去空、限长、最多 7 条；提示不能由得分点自动生成（会剧透） */
function normalizeHints(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const h of raw) {
    if (typeof h !== 'string') continue;
    const text = cleanText(h, 160);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 7) break;
  }
  return out;
}

export const dynamic = 'force-dynamic';

/**
 * GET /api/library?q=&limit=&offset=
 * GET /api/library?random=1 → { id } 随机抽一题（题库超过一页时前端也能抽到老题）
 * 只返回摘要字段，绝不包含 answer_key。
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const q = cleanText(searchParams.get('q'), 40);
    const limit = Number(searchParams.get('limit')) || 30;
    const offset = Number(searchParams.get('offset')) || 0;

    if (searchParams.get('random') === '1') {
      const id = randomSoupId();
      if (!id) return jsonError('题库为空', 404);
      return NextResponse.json({ id });
    }

    const items = listSoups({ q, limit, offset });
    return NextResponse.json({ items, total: countSoups(q) });
  } catch (error: any) {
    console.error('[library] GET 失败：', error);
    return jsonError('题库加载失败', 500);
  }
}

/**
 * POST /api/library
 * 用户投稿谜题：长度校验 + 限流 + 参数绑定写入。
 */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const limit = rateLimit(`library:post:${ip}`, 5, 10 * 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter, '发布过于频繁，请稍后再试');

    const body = await readJson(req);
    if (!body) return jsonError('请求格式不正确');

    const title = cleanText(body.title, 40);
    const soupFace = cleanText(body.soup_face, 2000);
    const answerKey = cleanText(body.answer_key, 3000);
    const difficulty = cleanDifficulty(body.difficulty, 1);
    const tags = cleanTags(body.tags);

    if (!title || !soupFace || !answerKey) return jsonError('标题、汤面、谜底均为必填');
    if (title.length < 2) return jsonError('标题至少 2 个字');
    if (soupFace.length < 20) return jsonError('汤面至少 20 个字');
    if (answerKey.length < 20) return jsonError('谜底至少 20 个字');

    // 作者可以：① 点「AI 分析」拿到建议后逐条改；② 完全手动填写；③ 什么都不填。
    // 第三种情况用零成本启发式补齐，保证每道自建题都能按得分点评分，而不是退化成字符串相似度。
    const providedPoints = cleanKeyPoints(body.key_points);
    const keyPoints = providedPoints.length
      ? providedPoints
      : heuristicKeyPoints(answerKey, soupFace);
    const hints = normalizeHints(body.hints);

    // 内容初筛：草稿/多解直接拒绝，高风险内容转 pending（不进题库，等人工复核）
    const screen = screenSoup({ title, soupFace, answerKey });
    if (screen.action === 'reject') return jsonError(screen.reason);

    const { sid, isNew } = getSessionId(req);
    const id = createSoup({
      title,
      soup_face: soupFace,
      answer_key: answerKey,
      created_by: 'user',
      tags,
      difficulty,
      hints,
      key_points: keyPoints,
      status: screen.action === 'review' ? 'pending' : 'approved',
    });

    const res = NextResponse.json({
      id,
      title,
      difficulty,
      key_points_count: keyPoints.length,
      hints_count: hints.length,
      points_source: providedPoints.length ? 'submitted' : 'heuristic',
      pending: screen.action === 'review',
      notice:
        screen.action === 'review'
          ? '谜题已提交，需人工复核后才会出现在题库中'
          : undefined,
    });
    return attachSession(res, sid, isNew);
  } catch (error: any) {
    console.error('[library] POST 失败：', error);
    return jsonError('发布失败，请稍后重试', 500);
  }
}
