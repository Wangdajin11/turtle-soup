/**
 * 存量题库得分点回填（纯本地、零 AI 调用、不消耗任何配额）。
 *
 *   node --experimental-strip-types --no-warnings scripts/backfill-key-points.ts --dry-run
 *   node --experimental-strip-types --no-warnings scripts/backfill-key-points.ts
 *   node --experimental-strip-types --no-warnings scripts/backfill-key-points.ts --force
 *
 * 默认只补「尚无得分点」的题；--force 会重算全部（作者手动编辑过的得分点也会被覆盖，慎用）。
 * 质量不如 AI 分析，但保证每道题立刻具备可解释的按点评分能力，作者之后可在发布页重新分析。
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { heuristicKeyPoints, cleanKeyPoints } from '../lib/key-points.ts';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const force = args.has('--force');

const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(process.cwd(), 'soups.db');

if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}（请先启动一次服务或设置 DB_PATH）`);
  process.exit(1);
}

const db = new Database(dbPath);
const cols = db.prepare(`PRAGMA table_info(soups)`).all() as Array<{ name: string }>;
const hasKeyPointsCol = cols.some(c => c.name === 'key_points');
if (!hasKeyPointsCol) {
  if (dryRun) {
    console.log('[dry-run] 数据库缺少 key_points 列，正式运行时会自动补列');
  } else {
    db.exec(`ALTER TABLE soups ADD COLUMN key_points TEXT DEFAULT '[]'`);
    console.log('已补充 key_points 列');
  }
}

// dry-run 时列可能尚未创建，SELECT 必须去掉该列，否则 no such column 直接中断试运行。
const keyPointsExpr = hasKeyPointsCol ? 'key_points' : 'NULL AS key_points';
const rows = db
  .prepare(`SELECT id, title, soup_face, answer_key, ${keyPointsExpr} FROM soups`)
  .all() as Array<{
  id: string;
  title: string;
  soup_face: string;
  answer_key: string;
  key_points: string | null;
}>;

function existing(raw: string | null) {
  try {
    return cleanKeyPoints(JSON.parse(raw || '[]'));
  } catch {
    return [];
  }
}

// dry-run 且列不存在时不能 prepare UPDATE（会触发 no such column）。
const update = dryRun && !hasKeyPointsCol
  ? null
  : db.prepare(`UPDATE soups SET key_points = ? WHERE id = ?`);
let filled = 0;
let skipped = 0;
let totalPoints = 0;
const samples: string[] = [];

for (const r of rows) {
  if (!force && existing(r.key_points).length > 0) {
    skipped++;
    continue;
  }
  const points = heuristicKeyPoints(r.answer_key, r.soup_face);
  if (!points.length) {
    skipped++;
    continue;
  }
  totalPoints += points.length;
  filled++;
  if (samples.length < 3) {
    samples.push(`${r.title}：${points.length} 条，例「${points[0].text.slice(0, 40)}」`);
  }
  if (!dryRun && update) update.run(JSON.stringify(points), r.id);
}

console.log(`${dryRun ? '[dry-run] ' : ''}题库共 ${rows.length} 道；回填 ${filled} 道，跳过 ${skipped} 道`);
console.log(`平均得分点 ${filled ? (totalPoints / filled).toFixed(1) : 0} 条/题`);
for (const s of samples) console.log('  · ' + s);
if (dryRun) console.log('未写入任何数据；去掉 --dry-run 正式执行。');
db.close();
