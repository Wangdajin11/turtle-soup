import { getGameWithSoup, getRecentMessages, getScoreByGame, hasGivenUp } from './repo';
import { visibleHints } from './hints';

/**
 * 会话视图（服务端内部构造，供 /api/games/[id] 与 /api/games/latest 共用）。
 *
 * 原则：
 *  - 谜底只在「本局已结束」时下发（此时玩家本来就该看到答案）；
 *  - 线索只下发已解锁的部分，避免 F12 直接看完全部提示；
 *  - 成绩明细从 scores.detail 恢复，刷新后结果页不丢。
 */
export function buildGameView(gameId: string, sid: string) {
  const row = getGameWithSoup(gameId);
  if (!row) return null;
  if (row.game.user_id !== sid) return null;

  const { game, soup } = row;
  const finished = game.status !== 'playing';
  const score = getScoreByGame(game.id);

  return {
    game: {
      id: game.id,
      soup_id: game.soup_id,
      question_count: game.question_count,
      max_questions: game.max_questions,
      status: game.status,
      started_at: game.created_at,
    },
    soup: {
      id: soup.id,
      title: soup.title,
      soup_face: soup.soup_face,
      difficulty: soup.difficulty,
      tags: soup.tags,
      hint_count: soup.hints.length,
    },
    messages: getRecentMessages(game.id, 60),
    hints: visibleHints(soup.hints, game.question_count),
    hint_count: soup.hints.length,
    scored: Boolean(score),
    given_up: hasGivenUp(soup.id, sid),
    result: score
      ? {
          similarity: score.similarity,
          isExactMatch: score.isExactMatch,
          medals: score.medals,
          reason: typeof score.detail.reason === 'string' ? score.detail.reason : '',
          hits: Array.isArray(score.detail.hits) ? score.detail.hits : [],
          score_source: score.detail.score_source === 'local' ? 'local' : 'ai',
          counted: score.detail.counted !== false,
          completed_at: score.completed_at,
        }
      : null,
    answer_key: finished ? soup.answer_key : null,
  };
}
