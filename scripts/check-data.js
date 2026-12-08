/**
 * 题库数据自检：部署前跑一次，防止坏数据被灌进线上库。
 *   node scripts/check-data.js
 * 退出码非 0 表示存在必须修的错误。
 *
 * 历史教训：旧版只校验长度，结果 6 道题的答案里混进了 AI 的推理草稿
 * （「最终采用…」「另一种解释是…」），8 道题还是 template-1 这种占位 id。
 * 这些都能正常入库、正常渲染，玩家却根本没法玩。所以这里必须做语义级检查。
 */
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, '..', 'soups.db');

/**
 * 数据来源：优先读实际数据库；库里没数据（CI / 全新 clone）时退回内置种子。
 * 这样 CI 不需要先造一个 .db 也能守住题库质量。
 */
function loadRows() {
  if (fs.existsSync(DB_PATH)) {
    const db = new Database(DB_PATH, { readonly: true });
    const rows = db
      .prepare('SELECT id, title, soup_face, answer_key, hints, key_points, difficulty FROM soups')
      .all();
    db.close();
    if (rows.length) return { rows, source: DB_PATH };
  }
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'seed-soups.json'), 'utf8'));
  return {
    source: 'lib/seed-soups.json（未找到可用数据库）',
    rows: seed.map(s => ({
      id: s.id,
      title: s.title,
      soup_face: s.soup_face,
      answer_key: s.answer_key,
      hints: JSON.stringify(s.hints || []),
      key_points: JSON.stringify(s.key_points || []),
      difficulty: s.difficulty,
    })),
  };
}

const errors = [];
const warnings = [];

/** AI 生成时常见的草稿痕迹 / 多解表述：出现即说明答案不是单一真相 */
const DRAFT_MARKERS = [
  '另一种解释',
  '另一种解法',
  '另一种可能',
  '最终采用',
  '最终选择',
  '修正为',
  '更简单',
  '但这不是重点',
  '正确答案：',
  '等等，这不对',
  '误导层',
  '反转点',
  '注：',
  '简化为',
  '或者更简单',
];

/** 占位 id：template-1 / demo / test-xxx */
const PLACEHOLDER_ID = /^(template|demo|test)[-_]?\d*$/i;

const { rows, source } = loadRows();
if (rows.length === 0) errors.push('题库为空');

for (const r of rows) {
  const face = String(r.soup_face || '').trim();
  const answer = String(r.answer_key || '').trim();
  const title = String(r.title || '').trim();
  const label = `${r.id} 《${title}》`;

  if (!title) errors.push(`${r.id}: 标题为空`);
  if (PLACEHOLDER_ID.test(r.id)) errors.push(`${label}: id 是占位符，请换成正式 id`);
  if (answer.includes('[object Object]')) {
    errors.push(`${label}: answer_key 是 [object Object]，写入时未正确序列化`);
  }
  if (answer.length < 50) errors.push(`${label}: 谜底仅 ${answer.length} 字，疑似截断`);
  if (face.length < 40) errors.push(`${label}: 汤面仅 ${face.length} 字，过短`);

  // 语义级：草稿痕迹与多解表述
  const hits = DRAFT_MARKERS.filter(m => answer.includes(m));
  if (hits.length) {
    errors.push(`${label}: 谜底含草稿/多解痕迹「${hits.join('、')}」，必须改成单一真相`);
  }

  // 标题与汤面不应混入成段英文（历史脏数据 "-empty bottle" / "一个 woman"）
  if (/[A-Za-z]{2,}/.test(title)) errors.push(`${label}: 标题混入英文`);
  if (/[A-Za-z]{3,}/.test(face)) warnings.push(`${label}: 汤面混入英文单词`);

  if (face.length < 60) warnings.push(`${label}: 汤面偏短（${face.length} 字），推理线索可能不足`);
  if (answer.length < 70) warnings.push(`${label}: 谜底偏短（${answer.length} 字）`);

  let hints = [];
  try {
    hints = JSON.parse(r.hints || '[]');
  } catch {
    errors.push(`${label}: hints 不是合法 JSON`);
  }
  if (!Array.isArray(hints)) errors.push(`${label}: hints 不是数组`);
  else if (hints.length === 0) warnings.push(`${label}: 没有提示，玩家只能靠提问`);
  else if (hints.length < 3) warnings.push(`${label}: 只有 ${hints.length} 条提示`);

  let points = [];
  try {
    points = JSON.parse(r.key_points || '[]');
  } catch {
    errors.push(`${label}: key_points 不是合法 JSON`);
  }
  if (!Array.isArray(points) || points.length === 0) {
    errors.push(`${label}: 没有得分点，评分会退化成弱字符串相似度`);
  } else {
    if (points.length < 3) warnings.push(`${label}: 得分点只有 ${points.length} 条`);
    const badKeywords = points
      .flatMap(p => (Array.isArray(p.keywords) ? p.keywords : []))
      .filter(k => typeof k !== 'string' || k.length < 2);
    if (badKeywords.length) {
      warnings.push(`${label}: ${badKeywords.length} 个判定关键词过短（可能误判）`);
    }
  }

  if (![1, 2, 3].includes(Number(r.difficulty))) {
    errors.push(`${label}: 难度不是 1/2/3`);
  }
}

const titleCount = new Map();
for (const r of rows) titleCount.set(r.title, (titleCount.get(r.title) || 0) + 1);
for (const [title, n] of titleCount) {
  if (n > 1) errors.push(`重复标题：《${title}》出现 ${n} 次`);
}

console.log(`数据来源：${source}`);
console.log(`谜题总数：${rows.length}`);
console.log(`错误：${errors.length}　警告：${warnings.length}\n`);

errors.forEach(e => console.log('  [错误] ' + e));
warnings.forEach(w => console.log('  [警告] ' + w));

if (errors.length) {
  console.log('\n自检未通过，请先修复上述错误。');
  process.exit(1);
}
console.log('\n自检通过。');
