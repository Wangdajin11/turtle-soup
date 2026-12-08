/**
 * 数据库清理：删除过期对局与缓存，防止 games / messages 无限膨胀。
 *
 *   node scripts/cleanup-db.js           # 默认：未活跃 30 天的进行中局、7 天前的 0 提问局、90 天前的 DM 缓存
 *   node scripts/cleanup-db.js --days 7  # 自定义未活跃天数
 *   node scripts/cleanup-db.js --dry-run # 只统计不删除
 *
 * 建议用 cron 每天跑一次：0 4 * * * cd /srv/turtle-soup && node scripts/cleanup-db.js
 */
const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, '..', 'soups.db');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const daysIdx = args.indexOf('--days');
const IDLE_DAYS = daysIdx >= 0 ? Math.max(1, Number(args[daysIdx + 1]) || 30) : 30;
const EMPTY_DAYS = 7;
const CACHE_DAYS = 90;

const db = new Database(DB_PATH);
db.pragma('foreign_keys = ON');

const idlePlaying = db
  .prepare(
    `SELECT COUNT(*) AS n FROM games
     WHERE status = 'playing' AND last_active < datetime('now', ?)`
  )
  .get(`-${IDLE_DAYS} days`).n;

const emptyGames = db
  .prepare(
    `SELECT COUNT(*) AS n FROM games
     WHERE question_count = 0 AND status = 'playing' AND last_active < datetime('now', ?)`
  )
  .get(`-${EMPTY_DAYS} days`).n;

const staleCache = db
  .prepare(`SELECT COUNT(*) AS n FROM dm_cache WHERE created_at < datetime('now', ?)`)
  .get(`-${CACHE_DAYS} days`).n;

console.log(`数据库：${DB_PATH}`);
console.log(`未活跃 ${IDLE_DAYS} 天的进行中局：${idlePlaying}`);
console.log(`超过 ${EMPTY_DAYS} 天且 0 提问的局：${emptyGames}`);
console.log(`超过 ${CACHE_DAYS} 天的 DM 缓存：${staleCache}`);

if (dryRun) {
  console.log('\n--dry-run：未做任何删除');
  db.close();
  process.exit(0);
}

const tx = db.transaction(() => {
  // messages 通过外键 ON DELETE CASCADE 一起清掉（已开启 foreign_keys）
  const g = db
    .prepare(
      `DELETE FROM games
       WHERE (status = 'playing' AND last_active < datetime('now', ?))
          OR (question_count = 0 AND status = 'playing' AND last_active < datetime('now', ?))`
    )
    .run(`-${IDLE_DAYS} days`, `-${EMPTY_DAYS} days`);
  const c = db.prepare(`DELETE FROM dm_cache WHERE created_at < datetime('now', ?)`).run(`-${CACHE_DAYS} days`);
  // 兜底：外键未生效的历史库可能留下孤儿消息
  const orphan = db
    .prepare(`DELETE FROM messages WHERE game_id NOT IN (SELECT id FROM games)`)
    .run();
  return { games: g.changes, cache: c.changes, orphan: orphan.changes };
});

const r = tx();
const left = db.prepare('SELECT COUNT(*) AS n FROM games').get().n;
const msgs = db.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
console.log(`\n已删除：对局 ${r.games}、缓存 ${r.cache}、孤儿消息 ${r.orphan}`);
console.log(`剩余：对局 ${left}、消息 ${msgs}`);
db.close();
