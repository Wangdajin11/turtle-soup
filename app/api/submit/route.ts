import { NextRequest, NextResponse } from 'next/server';
import { judgeAnswer } from '@/lib/ai';
import {
  finishGame,
  getGameWithSoup,
  hasGivenUp,
  hasScored,
  insertMedals,
  insertScore,
  recordGiveup,
} from '@/lib/repo';
import { cleanText, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { getClientIp, getSessionId } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const MIN_ANSWER_LEN = 5;
const MAX_ANSWER_LEN = 1000;

/**
 * POST /api/submit { game_id, user_answer }
 * 规则约束：会话必须属于当前玩家、必须仍在进行、每题每局只记一次成绩、
 * 已公布答案（giveup 或 submit 后拿到谜底）的谜题不再计分。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await readJson(req);
    if (!body) return jsonError('请求格式不正确');

    const gameId = typeof body.game_id === 'string' ? body.game_id : '';
    const userAnswer = cleanText(body.user_answer, MAX_ANSWER_LEN);

    if (!gameId) return jsonError('缺少 game_id');
    if (!userAnswer) return jsonError('请先写下你的推理');
    if (userAnswer.length < MIN_ANSWER_LEN) return jsonError('答案太短，请写出完整的推理');

    const { sid } = getSessionId(req);
    const ip = getClientIp(req);
    // 按 IP 计数，避免换 cookie 绕过
    const limit = rateLimit(`submit:${ip}`, 10, 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter, '提交过于频繁，请稍后再试');

    const row = getGameWithSoup(gameId);
    if (!row) return jsonError('游戏会话不存在，请重新开始', 404);
    if (row.game.user_id !== sid) return jsonError('无权访问该游戏会话', 403);
    if (row.soup.status !== 'approved') return jsonError('本题已被下架，无法提交', 410);
    if (row.game.status === 'given_up') return jsonError('本题已公布答案，本局不计分', 409);
    if (row.game.status !== 'playing') return jsonError('本局已结束，请重新开始', 409);
    if (hasScored(gameId)) return jsonError('本局已提交过答案', 409);

    // 该题历史上看过答案（放弃公布 / 重挑）时：照常给评分反馈、结束本局，
    // 但不写 scores / medals，也不发勋章。绝不返回 409——否则「重新挑战本题」后
    // 玩家无法提交，等价于把新局锁死（P1 回归要防的正是这一点）。
    const counted = !hasGivenUp(row.game.soup_id, sid);

    // 得分点由作者设置或 AI 分析得到：有它时分数按「命中哪些关键事实 × 权重」计算，
    // 上游不可用时也能本地给出完整命中明细，不会退化成弱字符串相似度。
    const { similarity, reason, hits, scoreSource } = await judgeAnswer(
      userAnswer,
      row.soup.answer_key,
      row.soup.key_points
    );

    const medals: string[] = [];
    if (counted && similarity >= 80) medals.push('challenge_success');
    if (counted && similarity >= 95) medals.push('exact_match');

    if (counted) {
      try {
        insertScore({
          gameId,
          soupId: row.game.soup_id,
          userId: sid,
          similarity,
          isExactMatch: similarity >= 95,
          medals,
          // 存下评分明细：刷新页面后结果页（命中哪些事实、点评、分数来源）要能恢复
          detail: { reason, hits, score_source: scoreSource, counted },
        });
        if (medals.length) insertMedals(row.game.soup_id, sid, medals);
      } catch (scoreError: any) {
        // 唯一索引（soup_id, user_id）兜底：同一会话对同一题只记一次
        console.warn('[submit] 成绩写入被唯一索引拦下（已忽略）：', String(scoreError?.message || scoreError));
      }
    }
    // P0 刷分封堵：本次响应会下发 answer_key，玩家已看过谜底。
    // 立即写入跨局「已看答案」标记，使「重新挑战本题」后 counted=false，
    // 无法再靠抄谜底拿满分。此标记只影响后续局是否计分，不改变本局状态。
    recordGiveup(row.game.soup_id, sid);
    finishGame(gameId, 'finished');

    return NextResponse.json({
      similarity,
      isExactMatch: counted && similarity >= 95,
      reason,
      medals,
      counted,
      // 提交后谜底本就公开，此时展示命中明细不构成剧透
      hits,
      score_source: scoreSource,
      notice: counted ? undefined : '你已查看过本题答案，本次挑战不计入成绩，可正常游玩',
      answer_key: row.soup.answer_key,
    });
  } catch (error: any) {
    console.error('[submit] 失败：', error);
    return jsonError('评分失败，请稍后重试', 500);
  }
}
