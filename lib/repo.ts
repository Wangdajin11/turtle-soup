import db from './db';
import { v4 as uuidv4 } from 'uuid';
import { cleanKeyPoints, type KeyPoint } from './key-points';

/**
 * 数据访问层：所有 SQL 一律使用参数绑定，禁止字符串拼接。
 * 对外接口刻意区分「公开视图」与「含谜底视图」，避免 answer_key 误发给前端。
 */

const newId = () => uuidv4().replace(/-/g, '');

function parseHints(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw as string[];
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseTags(raw: unknown): string[] {
  return parseHints(raw);
}

/** 得分点含谜底事实：只允许经 cleanKeyPoints 清洗后的结构进入内存 */
function parseKeyPoints(raw: unknown): KeyPoint[] {
  if (Array.isArray(raw)) return cleanKeyPoints(raw);
  try {
    return cleanKeyPoints(JSON.parse(String(raw || '[]')));
  } catch {
    return [];
  }
}

function cleanHints(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const h of raw) {
    if (typeof h !== 'string') continue;
    const text = h.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 7) break;
  }
  return out;
}

/* ---------------------------------- 谜题 ---------------------------------- */

export type SoupListItem = {
  id: string;
  title: string;
  excerpt: string;
  difficulty: number;
  tags: string[];
  created_at: string;
  hint_count: number;
};

export type PublicSoup = {
  id: string;
  title: string;
  soup_face: string;
  difficulty: number;
  tags: string[];
  created_at: string;
  /** 线索总条数；具体线索按提问进度由 /api/games/[id] 逐步下发 */
  hint_count: number;
  /** 本关 DM 供给方式：'ai' = AI 主持（高峰可能延迟）；'local' = 内置逻辑判定（即时）。非机密，可下发。 */
  dm_mode: 'local' | 'ai';
};

export type FullSoup = PublicSoup & {
  answer_key: string;
  created_by: string;
  status: string;
  hints: string[];
  /** 服务端机密：评分依据与 DM 事实清单，绝不下发客户端 */
  key_points: KeyPoint[];
};

/** 列表：只返回摘要，永不包含 answer_key；未过审（pending/rejected）的题不出现在题库 */
export function listSoups(opts: { q?: string; limit?: number; offset?: number } = {}): SoupListItem[] {
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100);
  const offset = Math.max(Number(opts.offset) || 0, 0);
  const q = (opts.q || '').trim();

  const rows = q
    ? db
        .prepare(
          `SELECT id, title, substr(soup_face, 1, 90) AS excerpt, difficulty, tags, created_at, hints
           FROM soups
           WHERE status = 'approved' AND (title LIKE @like OR soup_face LIKE @like)
           ORDER BY created_at DESC
           LIMIT @limit OFFSET @offset`
        )
        .all({ like: `%${q}%`, limit, offset })
    : db
        .prepare(
          `SELECT id, title, substr(soup_face, 1, 90) AS excerpt, difficulty, tags, created_at, hints
           FROM soups
           WHERE status = 'approved'
           ORDER BY created_at DESC
           LIMIT @limit OFFSET @offset`
        )
        .all({ limit, offset });

  return (rows as any[]).map(r => ({
    id: r.id,
    title: r.title,
    excerpt: r.excerpt,
    difficulty: Number(r.difficulty) || 1,
    tags: parseTags(r.tags),
    created_at: r.created_at,
    hint_count: parseHints(r.hints).length,
  }));
}

export function countSoups(q?: string): number {
  const keyword = (q || '').trim();
  const row = keyword
    ? db
        .prepare(
          `SELECT COUNT(*) AS n FROM soups WHERE status = 'approved' AND (title LIKE @like OR soup_face LIKE @like)`
        )
        .get({ like: `%${keyword}%` })
    : db.prepare(`SELECT COUNT(*) AS n FROM soups WHERE status = 'approved'`).get();
  return Number((row as any)?.n) || 0;
}

/** 随机抽一题：题库超过 100 条后，前端「只从最新一页里随机」会永远抽不到老题 */
export function randomSoupId(): string | null {
  const row = db
    .prepare(`SELECT id FROM soups WHERE status = 'approved' ORDER BY RANDOM() LIMIT 1`)
    .get() as any;
  return row?.id || null;
}

/** 公开视图：汤面 + 线索数量，不含谜底，也不含线索正文 */
export function getPublicSoup(id: string): PublicSoup | null {
  const r = db
    .prepare(
      `SELECT id, title, soup_face, difficulty, tags, created_at, hints, dm_mode
       FROM soups WHERE id = ? AND status = 'approved'`
    )
    .get(id) as any;
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    soup_face: r.soup_face,
    difficulty: Number(r.difficulty) || 1,
    tags: parseTags(r.tags),
    created_at: r.created_at,
    hint_count: parseHints(r.hints).length,
    dm_mode: r.dm_mode === 'local' ? 'local' : 'ai',
  };
}

/** 服务端内部使用：含谜底，禁止直接返回给客户端 */
export function getFullSoup(id: string): FullSoup | null {
  const r = db.prepare(`SELECT * FROM soups WHERE id = ?`).get(id) as any;
  if (!r) return null;
  const hints = parseHints(r.hints);
  return {
    id: r.id,
    title: r.title,
    soup_face: r.soup_face,
    answer_key: r.answer_key,
    difficulty: Number(r.difficulty) || 1,
    tags: parseTags(r.tags),
    created_at: r.created_at,
    hint_count: hints.length,
    hints,
    dm_mode: r.dm_mode === 'local' ? 'local' : 'ai',
    created_by: r.created_by,
    status: String(r.status || 'approved'),
    key_points: parseKeyPoints(r.key_points),
  };
}

export function soupExists(id: string): boolean {
  return !!db.prepare(`SELECT 1 FROM soups WHERE id = ? AND status = 'approved'`).get(id);
}

export function createSoup(input: {
  title: string;
  soup_face: string;
  answer_key: string;
  created_by: string;
  tags?: string[];
  difficulty?: number;
  hints?: string[];
  key_points?: KeyPoint[];
  status?: 'approved' | 'pending';
}): string {
  const id = newId();
  db.prepare(
    `INSERT INTO soups (id, title, soup_face, answer_key, created_by, tags, difficulty, hints, key_points, dm_mode, status)
     VALUES (@id, @title, @soup_face, @answer_key, @created_by, @tags, @difficulty, @hints, @key_points, 'ai', @status)`
  ).run({
    id,
    title: input.title,
    soup_face: input.soup_face,
    answer_key: input.answer_key,
    created_by: input.created_by,
    tags: JSON.stringify(input.tags || []),
    difficulty: Math.min(Math.max(Number(input.difficulty) || 1, 1), 3),
    hints: JSON.stringify(cleanHints(input.hints)),
    key_points: JSON.stringify(cleanKeyPoints(input.key_points)),
    status: input.status === 'pending' ? 'pending' : 'approved',
  });
  return id;
}

/** 下架 / 恢复：仅运维手动调用（暂无后台，用脚本或 SQL 操作） */
export function setSoupStatus(id: string, status: 'approved' | 'pending' | 'rejected'): void {
  db.prepare(`UPDATE soups SET status = ? WHERE id = ?`).run(status, id);
}

/**
 * 回填 / 覆盖一道题的分析结果（得分点与提示）。
 * 供离线回填脚本和未来的「作者重新分析」使用；不改动汤面与谜底。
 */
export function updateSoupAnalysis(
  id: string,
  data: { key_points?: KeyPoint[]; hints?: string[] }
): void {
  if (data.key_points) {
    db.prepare(`UPDATE soups SET key_points = ? WHERE id = ?`).run(
      JSON.stringify(cleanKeyPoints(data.key_points)),
      id
    );
  }
  if (data.hints) {
    db.prepare(`UPDATE soups SET hints = ? WHERE id = ?`).run(
      JSON.stringify(cleanHints(data.hints)),
      id
    );
  }
}

/* ---------------------------------- 游戏 ---------------------------------- */

export type GameRow = {
  id: string;
  soup_id: string;
  user_id: string;
  question_count: number;
  max_questions: number;
  status: string;
  last_active: string;
  created_at: string;
};

function mapGame(r: any): GameRow {
  return {
    id: r.id,
    soup_id: r.soup_id,
    user_id: r.user_id,
    question_count: Number(r.question_count) || 0,
    max_questions: Number(r.max_questions) || 20,
    status: r.status,
    last_active: r.last_active,
    created_at: r.created_at || r.last_active,
  };
}

export function createGame(soupId: string, userId: string, maxQuestions = 20): GameRow {
  const id = uuidv4();
  db.prepare(
    `INSERT INTO games (id, soup_id, user_id, question_count, max_questions, status)
     VALUES (?, ?, ?, 0, ?, 'playing')`
  ).run(id, soupId, userId, maxQuestions);
  return getGame(id)!;
}

/**
 * 查找用户对某题「仍在进行中」的会话。
 * 进入游戏页时优先复用，避免刷新 / 反复进入产生僵尸会话。
 * 只保留最近一次进行中的会话；历史已结束会话不受影响。
 */
export function findActiveGame(soupId: string, userId: string): GameRow | null {
  const r = db
    .prepare(
      `SELECT * FROM games
       WHERE soup_id = ? AND user_id = ? AND status = 'playing'
       ORDER BY last_active DESC, rowid DESC
       LIMIT 1`
    )
    .get(soupId, userId) as any;
  return r ? mapGame(r) : null;
}

/** 该用户在这道题上的最近一局（任何状态），用于刷新后恢复结果页 */
export function getLatestGame(soupId: string, userId: string): GameRow | null {
  const r = db
    .prepare(
      `SELECT * FROM games WHERE soup_id = ? AND user_id = ?
       ORDER BY rowid DESC LIMIT 1`
    )
    .get(soupId, userId) as any;
  return r ? mapGame(r) : null;
}

export function getGame(id: string): GameRow | null {
  const r = db.prepare(`SELECT * FROM games WHERE id = ?`).get(id) as any;
  return r ? mapGame(r) : null;
}

export function getGameWithSoup(id: string): { game: GameRow; soup: FullSoup } | null {
  const game = getGame(id);
  if (!game) return null;
  const soup = getFullSoup(game.soup_id);
  if (!soup) return null;
  return { game, soup };
}

export function addMessage(gameId: string, role: 'user' | 'assistant', content: string): void {
  db.prepare(`INSERT INTO messages (id, game_id, role, content) VALUES (?, ?, ?, ?)`).run(
    newId(),
    gameId,
    role,
    content
  );
}

/**
 * 最近 N 条消息，按写入顺序返回。
 * 注意：created_at 只有秒级精度，不能用来排序；用 rowid 保证严格时序。
 */
export function getRecentMessages(gameId: string, limit = 20): Array<{ role: string; content: string }> {
  const rows = db
    .prepare(
      `SELECT role, content FROM messages WHERE game_id = ? ORDER BY rowid DESC LIMIT ?`
    )
    .all(gameId, limit) as any[];
  return rows.reverse().map(r => ({ role: r.role, content: r.content }));
}

export function incrementQuestion(gameId: string): GameRow | null {
  db.prepare(
    `UPDATE games SET question_count = question_count + 1, last_active = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(gameId);
  return getGame(gameId);
}

/**
 * 原子占用一次提问机会：把「是否还有次数」和「自增」合成一条 UPDATE。
 * 旧实现先查 question_count < max 再自增，并发两个请求会同时通过，实际能问满 21 次。
 * 返回 null 表示本局已结束或次数已用完（调用方应返回 409，且不要落库消息）。
 */
export function tryIncrementQuestion(gameId: string): GameRow | null {
  const info = db
    .prepare(
      `UPDATE games
       SET question_count = question_count + 1, last_active = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'playing' AND question_count < max_questions`
    )
    .run(gameId);
  if (!info.changes) return null;
  return getGame(gameId);
}

export function finishGame(gameId: string, status: 'finished' | 'given_up' = 'finished'): void {
  db.prepare(
    `UPDATE games SET status = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(status, gameId);
}

/* -------------------------------- DM 缓存 -------------------------------- */

export type DMCacheEntry = { answer: string; source: string };

/** 按「谜题 + 规范化问题」查询历史判定；跨局共享，同一题的同一问句答案保持一致 */
export function getCachedDMAnswer(soupId: string, qnorm: string): DMCacheEntry | null {
  const r = db
    .prepare(`SELECT answer, source FROM dm_cache WHERE soup_id = ? AND qnorm = ?`)
    .get(soupId, qnorm) as any;
  if (!r || typeof r.answer !== 'string' || !r.answer) return null;
  return { answer: r.answer, source: String(r.source || 'ai') };
}

/** 只由 chat 路由在拿到 AI 正式判定后调用 */
export function setCachedDMAnswer(
  soupId: string,
  qnorm: string,
  answer: string,
  source: 'ai'
): void {
  db.prepare(
    `INSERT INTO dm_cache (soup_id, qnorm, answer, source) VALUES (?, ?, ?, ?)
     ON CONFLICT(soup_id, qnorm) DO UPDATE SET
       answer = excluded.answer, source = excluded.source, created_at = CURRENT_TIMESTAMP`
  ).run(soupId, qnorm, answer, source);
}

/* -------------------------------- 成绩/勋章 ------------------------------- */

export function hasScored(gameId: string): boolean {
  return !!db.prepare(`SELECT 1 FROM scores WHERE game_id = ?`).get(gameId);
}

export function insertScore(input: {
  gameId: string;
  soupId: string;
  userId: string;
  similarity: number;
  isExactMatch: boolean;
  medals: string[];
  detail?: Record<string, unknown>;
}): void {
  db.prepare(
    `INSERT INTO scores (id, soup_id, user_id, similarity_score, is_exact_match, medals, game_id, detail)
     VALUES (@id, @soup_id, @user_id, @score, @exact, @medals, @game_id, @detail)`
  ).run({
    id: newId(),
    soup_id: input.soupId,
    user_id: input.userId,
    score: Math.round(input.similarity),
    exact: input.isExactMatch ? 1 : 0,
    medals: JSON.stringify(input.medals),
    game_id: input.gameId,
    detail: JSON.stringify(input.detail || {}),
  });
}

export type StoredScore = {
  similarity: number;
  isExactMatch: boolean;
  medals: string[];
  detail: Record<string, any>;
  completed_at: string;
};

/** 读取某一局的成绩（含评分明细），用于刷新后恢复结果页 */
export function getScoreByGame(gameId: string): StoredScore | null {
  const r = db
    .prepare(
      `SELECT similarity_score, is_exact_match, medals, detail, completed_at
       FROM scores WHERE game_id = ?`
    )
    .get(gameId) as any;
  if (!r) return null;
  let detail: Record<string, any> = {};
  try {
    const parsed = JSON.parse(String(r.detail || '{}'));
    if (parsed && typeof parsed === 'object') detail = parsed;
  } catch {
    /* 明细损坏时忽略，不影响基础分数展示 */
  }
  return {
    similarity: Number(r.similarity_score) || 0,
    isExactMatch: Number(r.is_exact_match) === 1,
    medals: parseTags(r.medals),
    detail,
    completed_at: r.completed_at,
  };
}

export function insertMedals(soupId: string, userId: string, medals: string[]): void {
  const stmt = db.prepare(
    `INSERT INTO medals (id, soup_id, user_id, medal_type) VALUES (?, ?, ?, ?)`
  );
  for (const m of medals) stmt.run(newId(), soupId, userId, m);
}

export function listScores(soupId: string, limit = 20): Array<{
  similarity_score: number;
  is_exact_match: number;
  medals: string[];
  completed_at: string;
}> {
  const rows = db
    .prepare(
      `SELECT similarity_score, is_exact_match, medals, completed_at
       FROM scores WHERE soup_id = ?
       ORDER BY similarity_score DESC, completed_at DESC
       LIMIT ?`
    )
    .all(soupId, limit) as any[];
  return rows.map(r => ({
    similarity_score: Number(r.similarity_score) || 0,
    is_exact_match: Number(r.is_exact_match) || 0,
    medals: parseTags(r.medals),
    completed_at: r.completed_at,
  }));
}

/* --------------------------------- 放弃记录 -------------------------------- */

export function recordGiveup(soupId: string, userId: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO giveups (id, soup_id, user_id) VALUES (?, ?, ?)`
  ).run(newId(), soupId, userId);
}

export function hasGivenUp(soupId: string, userId: string): boolean {
  return !!db.prepare(`SELECT 1 FROM giveups WHERE soup_id = ? AND user_id = ?`).get(soupId, userId);
}

/* --------------------------------- 举报 ---------------------------------- */

/** 举报阈值：达到后自动转 pending，等人工复核 */
export const REPORT_THRESHOLD = 3;

/**
 * 记录一次举报（同一会话对同一题只计一次）。
 * 达到阈值时把题目置为 pending，立刻从题库与游戏页下架，避免问题内容继续扩散。
 */
export function reportSoup(soupId: string, userId: string, reason: string): { reports: number; hidden: boolean } {
  db.prepare(`INSERT OR IGNORE INTO reports (id, soup_id, user_id, reason) VALUES (?, ?, ?, ?)`).run(
    newId(),
    soupId,
    userId,
    String(reason || '').slice(0, 200)
  );
  const row = db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE soup_id = ?`).get(soupId) as any;
  const reports = Number(row?.n) || 0;
  if (reports >= REPORT_THRESHOLD) {
    setSoupStatus(soupId, 'pending');
    return { reports, hidden: true };
  }
  return { reports, hidden: false };
}
