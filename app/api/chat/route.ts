import { NextRequest, NextResponse } from 'next/server';
import { generateDMResponse, DM_FALLBACK } from '@/lib/ai';
import {
  addMessage,
  getGameWithSoup,
  getRecentMessages,
  tryIncrementQuestion,
  getCachedDMAnswer,
  setCachedDMAnswer,
} from '@/lib/repo';
import { cleanText, jsonError, readJson, tooManyRequests } from '@/lib/http';
import { getClientIp, getSessionId } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { interpretQuestion, localDMAnswer, normalizeQuestion } from '@/lib/dm-local';
import { visibleHints } from '@/lib/hints';
import { singleflight } from '@/lib/ai-concurrency';

export const dynamic = 'force-dynamic';

const MAX_QUESTION_LEN = 120;

/**
 * POST /api/chat { game_id, user_question }
 *
 * 谜面与谜底一律由服务端按 game_id 查库获得，绝不信任客户端传入的题目内容。
 *
 * 回应保障（修复「提问后没有任何反应」）：
 *   ① 问句解读：开放式问句直接给改问提示（不计次）；关键词式提问自动补全成是非问句。
 *   ② 缓存命中：同一谜题的相同问句复用 AI 判定，减少上游调用。
 *   ③ AI 主持人（仅 dm_mode='ai' 的关卡）：上游 429 / 超时 / 拒答时快速失败，
 *      且备援链内任一免费端点崩掉自动换下一个。
 *   ④ 本地判定器：dm_mode='local' 的关卡由内置逻辑直接判定（零费用、即时）；
 *      ai 关卡在上游全部故障时也由它兜底，并标注 degraded。
 * 因此只要会话有效，本接口一定返回 200 且带一个明确回应；不会再出现裸 502。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await readJson(req);
    if (!body) return jsonError('请求格式不正确');

    const gameId = typeof body.game_id === 'string' ? body.game_id : '';
    const rawQuestion = cleanText(body.user_question, MAX_QUESTION_LEN);

    if (!gameId) return jsonError('缺少 game_id');
    if (!rawQuestion) return jsonError('问题不能为空');
    if (rawQuestion.length < 2) return jsonError('问题太短，请描述清楚');

    const { sid } = getSessionId(req);
    const ip = getClientIp(req);

    // 全局总闸：X-Forwarded-For 可被客户端伪造，per-IP 限流不能作为唯一防线。
    // 固定 key 保证无论伪造多少个 IP，单位时间内打到 AI 上游的总请求量都有硬上限，
    // 避免配额被刷爆、或突发流量把同步 SQLite 写穿。
    // 注意：这是进程内计数，多实例部署时各实例各自计一份，生产应由边缘网关/Redis 统一限流。
    const globalRpm = Math.max(60, Number(process.env.AI_GLOBAL_RPM || 600) || 600);
    const globalGate = rateLimit('chat:global', globalRpm, 60_000);
    if (!globalGate.ok) {
      return tooManyRequests(globalGate.retryAfter, '当前提问人数较多，请稍后再试');
    }

    // 按 IP 计数，不把 sid 拼进 key：否则伪造不同 hsid 即可重置计数、绕过 40 次/分钟上限。
    // 代价是同一 NAT/出口 IP 下的多个真实玩家共享配额，部署在高并发共享网络时可调高该阈值。
    const limit = rateLimit(`chat:${ip}`, 40, 60_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter, '提问太快了，喘口气再问');

    const row = getGameWithSoup(gameId);
    if (!row) return jsonError('游戏会话不存在，请重新开始', 404);
    if (row.game.user_id !== sid) return jsonError('无权访问该游戏会话', 403);
    // 被举报下架的题立刻停止对答，避免问题内容继续扩散
    if (row.soup.status !== 'approved') return jsonError('本题已被下架，请换一道题', 410);
    if (row.game.status !== 'playing') return jsonError('本局已结束，请重新开始', 409);
    if (row.game.question_count >= row.game.max_questions) {
      return jsonError(`提问次数已用完（${row.game.max_questions} 次），请提交答案`, 409);
    }

    // ① 问句解读
    const parsed = interpretQuestion(rawQuestion);
    if (parsed.openEnded) {
      // 「谜底是什么 / 为什么」无法用三值回答：给明确引导，且不白耗一次提问机会
      return NextResponse.json({
        response: DM_FALLBACK,
        needsRephrase: true,
        counted: false,
        question_count: row.game.question_count,
        max_questions: row.game.max_questions,
      });
    }
    const question = parsed.text;
    // 用「解读后」的问句做缓存键：「尸体」与「这件事和尸体有关吗？」会命中同一条判定，
    // 避免同一语义的问题重复消耗免费的 AI 配额。
    const qnorm = normalizeQuestion(question);

    // ② 缓存 → ③ AI → ④ 本地代答
    const cached = getCachedDMAnswer(row.soup.id, qnorm);
    let response: string;
    let source: 'ai' | 'local' | 'cache' = 'ai';
    let pendingCache: string | null = null;
    let degraded = false;
    let note = '';
    let reason = '';

    if (cached) {
      response = cached.answer;
      source = 'cache';
    } else if (row.soup.dm_mode === 'local') {
      // 「内置逻辑关」：本关设计上就不调用 LLM（零费用、响应即时）。
      // 玩家在开局时已被告知本关由内置逻辑判定，因此不算降级、不加 degraded。
      // 遵守「dm_cache 只缓存 AI 正式答案」的约定：本地判定不写入缓存。
      const verdict = localDMAnswer(question, row.soup.soup_face, row.soup.answer_key);
      response = verdict.answer;
      source = 'local';
      note = '本关由内置逻辑判定，不消耗 AI 额度';
      reason = verdict.reason;
    } else {
      const history = getRecentMessages(gameId, 12);
      try {
        // 同一题同一问句被多人并发提问时只打一次上游（开服高峰很常见）。
        // 语义未变：仍是 AI 主持、仍是完全自由的提问，只是合并了完全重复的计算。
        response = await singleflight(`${row.soup.id}:${qnorm}`, () =>
          generateDMResponse(
            row.soup.soup_face,
            row.soup.answer_key,
            question,
            history,
            row.soup.key_points
          )
        );
        source = 'ai';
        // 缓存写入推迟到消息落库之后：若写消息失败，不能留下「有缓存、无对话」的孤儿数据
        pendingCache = response;
      } catch (aiError: any) {
        // 上游故障不再返回 502：本地规则代答，玩家始终能看到一条回应
        console.warn('[chat] AI 主持人不可用，启用本地代答：', String(aiError?.message || aiError));
        const verdict = localDMAnswer(question, row.soup.soup_face, row.soup.answer_key);
        response = verdict.answer;
        source = 'local';
        degraded = true;
        reason = verdict.reason;
        note =
          verdict.confidence === 'high'
            ? 'DM 连线不稳，本次由本地规则依据谜底代答'
            : 'DM 连线不稳，本次由本地规则代答，结论仅供参考';
      }
    }

    // 原子占用一次提问机会：先自增再落库，避免并发两条请求同时通过次数校验。
    // 占用失败说明本局刚好被另一条请求用掉最后一次机会，此时不写消息、不计次。
    const updated = tryIncrementQuestion(gameId);
    if (!updated) {
      return jsonError(`提问次数已用完（${row.game.max_questions} 次），请提交答案`, 409);
    }
    addMessage(gameId, 'user', rawQuestion);
    addMessage(gameId, 'assistant', response);

    if (pendingCache) {
      try {
        setCachedDMAnswer(row.soup.id, qnorm, pendingCache, 'ai');
      } catch (cacheError) {
        // 缓存只是优化，失败不影响本次回应
        console.warn('[chat] 写入 DM 缓存失败（已忽略）：', cacheError);
      }
    }

    const out: Record<string, unknown> = {
      response,
      question_count: updated.question_count,
      max_questions: updated.max_questions,
      source,
      dm_mode: row.soup.dm_mode,
      counted: true,
      // 只下发已解锁的线索，未解锁的留在服务端
      hints: visibleHints(row.soup.hints, updated.question_count),
      hint_count: row.soup.hints.length,
    };
    if (degraded) {
      out.degraded = true;
      out.note = note;
      out.reason = reason;
    }
    // 「尸体」这类只发一个词的提问，告知玩家服务端按哪种问法理解
    if (parsed.interpreted) out.interpreted = question;
    return NextResponse.json(out);
  } catch (error: any) {
    console.error('[chat] 失败：', error);
    return jsonError('服务器开小差了，请稍后重试', 500);
  }
}
