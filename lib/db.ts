import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import type { KeyPoint } from './key-points';
// 种子数据：部署环境首次启动（库为空）时自动填充题库
import seedSoups from './seed-soups.json';

/**
 * 数据库路径策略（唯一来源）：
 *   1. 优先 DB_PATH 环境变量（部署时显式指定，最稳）
 *   2. 回退到进程工作目录下的 soups.db
 * 注意：不要在别处再拼路径，历史上因为 cwd 不一致导致「API 返回空数组」。
 */
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(process.cwd(), 'soups.db');

type DB = Database;

/**
 * dev 模式 HMR 会反复执行本模块，直接 new Database() 会泄漏连接。
 * 用 globalThis 缓存实例，保证整个进程只有一个连接。
 */
const globalForDb = globalThis as unknown as { __soupsDb?: DB };

function createDb(): DB {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const instance = new Database(DB_PATH);
  instance.pragma('journal_mode = WAL');
  instance.pragma('busy_timeout = 5000');
  instance.pragma('foreign_keys = ON');

  instance.exec(`
    CREATE TABLE IF NOT EXISTS soups (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      soup_face TEXT NOT NULL,
      answer_key TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      tags TEXT DEFAULT '[]',
      difficulty INTEGER DEFAULT 1,
      hints TEXT DEFAULT '[]',
      -- 得分点含谜底事实，属于服务端机密：公开视图与列表接口一律不得返回
      key_points TEXT DEFAULT '[]',
      -- DM 供给方式：'ai' = 免费 LLM 备援链主持（高峰可能延迟）；'local' = 内置逻辑判定（零费用、即时）
      dm_mode TEXT DEFAULT 'ai',
      -- 审核状态：approved 才会出现在题库与游戏页；pending 需人工复核；rejected 已下架
      status TEXT DEFAULT 'approved'
    );

    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      soup_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      question_count INTEGER DEFAULT 0,
      max_questions INTEGER DEFAULT 20,
      status TEXT DEFAULT 'playing',
      last_active DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (soup_id) REFERENCES soups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      game_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scores (
      id TEXT PRIMARY KEY,
      soup_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      similarity_score REAL NOT NULL,
      is_exact_match INTEGER DEFAULT 0,
      medals TEXT DEFAULT '[]',
      completed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      -- 评分明细（命中哪些得分点、点评、分数来源），用于刷新后恢复结果页
      detail TEXT DEFAULT '{}',
      FOREIGN KEY (soup_id) REFERENCES soups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS medals (
      id TEXT PRIMARY KEY,
      soup_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      medal_type TEXT NOT NULL,
      awarded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (soup_id) REFERENCES soups(id) ON DELETE CASCADE
    );

    -- 放弃记录：已公布答案的谜题不再计入成绩
    CREATE TABLE IF NOT EXISTS giveups (
      id TEXT PRIMARY KEY,
      soup_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (soup_id, user_id)
    );

    -- DM 问答缓存：同一谜题的相同问句复用答案，显著降低上游 AI 调用量（免费 RPM 有限）
    -- 只缓存 AI 主持人的正式判定，本地降级答案不写入，避免把低置信度结论固化。
    CREATE TABLE IF NOT EXISTS dm_cache (
      soup_id TEXT NOT NULL,
      qnorm TEXT NOT NULL,
      answer TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ai',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (soup_id, qnorm)
    );

    -- 举报：同一会话对同一题只计一次；累计达阈值自动转 pending 等待人工复核
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      soup_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      reason TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (soup_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_soups_created_by ON soups(created_by);
    CREATE INDEX IF NOT EXISTS idx_scores_soup ON scores(soup_id);
    CREATE INDEX IF NOT EXISTS idx_messages_game ON messages(game_id);
    CREATE INDEX IF NOT EXISTS idx_games_user ON games(user_id);
    CREATE INDEX IF NOT EXISTS idx_reports_soup ON reports(soup_id);
  `);

  // 旧库迁移（幂等）
  const cols = instance.prepare(`PRAGMA table_info(soups)`).all() as Array<{ name: string }>;
  if (!cols.some(c => c.name === 'hints')) {
    instance.exec(`ALTER TABLE soups ADD COLUMN hints TEXT DEFAULT '[]'`);
  }
  if (!cols.some(c => c.name === 'key_points')) {
    instance.exec(`ALTER TABLE soups ADD COLUMN key_points TEXT DEFAULT '[]'`);
  }
  if (!cols.some(c => c.name === 'dm_mode')) {
    instance.exec(`ALTER TABLE soups ADD COLUMN dm_mode TEXT DEFAULT 'ai'`);
  }
  if (!cols.some(c => c.name === 'status')) {
    instance.exec(`ALTER TABLE soups ADD COLUMN status TEXT DEFAULT 'approved'`);
  }
  // 索引必须等列补齐之后再建：旧库上 soups 还没有 status 时，
  // 在建表语句里直接 CREATE INDEX ON soups(status, ...) 会抛 "no such column"，
  // 进而中断整个迁移块（历史上就是这么把迁移打断的）。
  instance.exec(`CREATE INDEX IF NOT EXISTS idx_soups_status ON soups(status, created_at)`);
  const gameCols = instance.prepare(`PRAGMA table_info(games)`).all() as Array<{ name: string }>;
  if (!gameCols.some(c => c.name === 'created_at')) {
    // SQLite 的 ADD COLUMN 不接受 CURRENT_TIMESTAMP 作为默认值，先加空列再回填
    instance.exec(`ALTER TABLE games ADD COLUMN created_at DATETIME`);
    instance.exec(
      `UPDATE games SET created_at = COALESCE(last_active, CURRENT_TIMESTAMP) WHERE created_at IS NULL`
    );
  }
  const scoreCols = instance.prepare(`PRAGMA table_info(scores)`).all() as Array<{ name: string }>;
  if (!scoreCols.some(c => c.name === 'game_id')) {
    instance.exec(`ALTER TABLE scores ADD COLUMN game_id TEXT`);
  }
  if (!scoreCols.some(c => c.name === 'detail')) {
    instance.exec(`ALTER TABLE scores ADD COLUMN detail TEXT DEFAULT '{}'`);
  }
  // 一局只能记一次成绩（旧数据 game_id 为 NULL，不受唯一索引约束）
  instance.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_scores_game ON scores(game_id) WHERE game_id IS NOT NULL`
  );
  // 同一会话对同一题只保留最高分：防止重复写入，也让「每题一次成绩」在数据层成立
  instance.exec(`
    DELETE FROM scores WHERE rowid NOT IN (
      SELECT rowid FROM (
        SELECT rowid, ROW_NUMBER() OVER (
          PARTITION BY soup_id, user_id ORDER BY similarity_score DESC, rowid ASC
        ) AS rn FROM scores
      ) WHERE rn = 1
    )
  `);
  instance.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_scores_soup_user ON scores(soup_id, user_id)`);

  // 首次部署 / 库为空时，从内置种子自动填充题库
  const count = (instance.prepare(`SELECT COUNT(*) AS n FROM soups`).get() as { n: number }).n;
  if (count === 0) {
    const insert = instance.prepare(`
      INSERT OR IGNORE INTO soups (id, title, soup_face, answer_key, created_by, created_at, tags, difficulty, hints, key_points, dm_mode, status)
      VALUES (@id, @title, @soup_face, @answer_key, @created_by, CURRENT_TIMESTAMP, @tags, @difficulty, @hints, @key_points, @dm_mode, 'approved')
    `);
    const tx = instance.transaction((items: any[]) => {
      for (const s of items) {
        insert.run({
          id: s.id,
          title: s.title,
          soup_face: s.soup_face,
          answer_key: s.answer_key,
          created_by: s.created_by || 'seed',
          tags: JSON.stringify(s.tags || []),
          difficulty: s.difficulty || 1,
          hints: JSON.stringify(s.hints || []),
          key_points: JSON.stringify(s.key_points || []),
          dm_mode: s.dm_mode === 'local' ? 'local' : 'ai',
        });
      }
    });
    tx(seedSoups as any[]);
    console.log(`[seed] 已从内置种子填充 ${(seedSoups as any[]).length} 道谜题`);
  }

  console.log(`[db] SQLite 已连接：${DB_PATH}`);
  return instance;
}

function getDb(): DB {
  if (globalForDb.__soupsDb) return globalForDb.__soupsDb;
  const instance = createDb();
  globalForDb.__soupsDb = instance;
  return instance;
}

/**
 * 延迟连接：模块被 import 时不打开数据库。
 * 好处：next build 收集路由信息时不会触碰 SQLite（构建机无需可写数据目录），
 * 也避免构建产物里出现一个空库。
 */
const db: DB = new Proxy({} as DB, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance as any, prop);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export const dbPath = DB_PATH;

export type Soup = {
  id: string;
  title: string;
  soup_face: string;
  answer_key: string;
  created_by: string;
  created_at: string;
  tags: string[];
  difficulty: number;
  hints: string[];
  key_points: KeyPoint[];
  /** DM 供给方式：'ai' = LLM 备援链主持；'local' = 内置逻辑判定 */
  dm_mode: 'local' | 'ai';
};

export type Game = {
  id: string;
  soup_id: string;
  user_id: string;
  question_count: number;
  max_questions: number;
  status: string;
  last_active: string;
};

export type Message = {
  id: string;
  game_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
};

export type Score = {
  id: string;
  soup_id: string;
  user_id: string;
  similarity_score: number;
  is_exact_match: number;
  medals: string[];
  completed_at: string;
};

export type Medal = {
  id: string;
  soup_id: string;
  user_id: string;
  medal_type: string;
  awarded_at: string;
};

export default db;
