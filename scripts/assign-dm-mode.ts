/**
 * 关卡 DM 供给方式分配（纯本地、零 AI 调用）。
 *
 *   node --experimental-strip-types --no-warnings scripts/assign-dm-mode.ts --dry-run
 *   node --experimental-strip-types --no-warnings scripts/assign-dm-mode.ts --local 30
 *
 * 策略：对每道题用内置逻辑判定器（lib/dm-local.ts）跑一组探针问题
 * （通用概念问句 + 谜底关键词问句），统计三值判定的置信度得分。
 * 得分高的题 → dm_mode='local'（内置逻辑关，零费用、即时）；
 * 得分低的题 → dm_mode='ai'（AI 主持，问句自由度更高，高峰可能延迟）。
 *
 * 探针问题与玩家真实问法高度相似（源自 P3 回归的真实问句集合），
 * 因此该得分是「内置逻辑关在本题上的实际表现」的合理代理指标。
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { localDMAnswer } from '../lib/dm-local.ts';
import { extractKeywords } from '../lib/key-points.ts';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const localIdx = args.indexOf('--local');
const LOCAL_TARGET = localIdx >= 0 ? Math.max(0, Math.round(Number(args[localIdx + 1]) || 0)) : 30;

const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(process.cwd(), 'soups.db');

if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}（请先启动一次服务或设置 DB_PATH）`);
  process.exit(1);
}

const db = new Database(dbPath);
const cols = db.prepare(`PRAGMA table_info(soups)`).all() as Array<{ name: string }>;
const hasDmModeCol = cols.some(c => c.name === 'dm_mode');
if (!dryRun && !hasDmModeCol) {
  db.exec(`ALTER TABLE soups ADD COLUMN dm_mode TEXT DEFAULT 'ai'`);
  console.log('已补充 dm_mode 列');
}

// dry-run 时列可能尚未创建，SELECT 用 NULL 占位，避免 no such column 中断试运行。
const dmModeExpr = hasDmModeCol ? 'dm_mode' : "NULL AS dm_mode";
const rows = db
  .prepare(`SELECT id, title, soup_face, answer_key, ${dmModeExpr} FROM soups`)
  .all() as Array<{
  id: string;
  title: string;
  soup_face: string;
  answer_key: string;
  dm_mode: string | null;
}>;

/** 与玩家真实问法一致的探针集合（覆盖概念词表 + 开放问句形态） */
const GENERIC_PROBES = [
  '有人死了吗？',
  '死者是被人杀死的吗？',
  '死者是自杀吗？',
  '是意外事故吗？',
  '他们报警了吗？',
  '凶器是刀吗？',
  '现场还有别人吗？',
  '这件事和鬼魂有关吗？',
];

interface ProbeVerdict {
  answer: string;
  confidence: 'high' | 'medium' | 'low';
}

const WEIGHT: Record<ProbeVerdict['confidence'], number> = { high: 1, medium: 0.5, low: 0 };

function scoreSoup(answerKey: string, soupFace: string): { score: number; answered: number; probes: number } {
  const probes: string[] = [...GENERIC_PROBES];
  for (const kw of extractKeywords(answerKey, 5)) {
    if (kw.length >= 2) probes.push(`这件事和「${kw}」有关吗？`);
  }

  let sum = 0;
  let answered = 0;
  for (const p of probes) {
    const v = localDMAnswer(p, soupFace, answerKey);
    sum += WEIGHT[v.confidence];
    if (v.answer === '是。' || v.answer === '不是。') answered++;
  }
  return { score: sum / probes.length, answered, probes: probes.length };
}

const scored = rows.map(r => ({
  id: r.id,
  title: r.title,
  current: r.dm_mode === 'local' ? 'local' : 'ai',
  ...scoreSoup(r.answer_key || '', r.soup_face || ''),
}));

// 可判定性得分降序，同分按题名稳定排序
scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

const target = Math.min(LOCAL_TARGET, scored.length);
const localSet = new Set(scored.slice(0, target).map(s => s.id));

const update = dryRun ? null : db.prepare(`UPDATE soups SET dm_mode = ? WHERE id = ?`);
let changed = 0;
for (const s of scored) {
  const next = localSet.has(s.id) ? 'local' : 'ai';
  if (next !== s.current) changed++;
  if (!dryRun && update) update.run(next, s.id);
}

console.log(`${dryRun ? '[dry-run] ' : ''}题库共 ${rows.length} 道；目标内置逻辑关 ${target} 道，变更 ${changed} 道\n`);
console.log('可判定性得分（分数越高越适合内置逻辑关）：');
for (const s of scored) {
  const next = localSet.has(s.id) ? 'local' : 'ai';
  const mark = next === 'local' ? '内置' : 'AI ';
  console.log(`  ${mark} ${s.score.toFixed(2)}  明确判定 ${s.answered}/${s.probes}  ${s.title.slice(0, 24)}`);
}
if (dryRun) console.log('\n未写入任何数据；去掉 --dry-run 正式执行。');
db.close();
