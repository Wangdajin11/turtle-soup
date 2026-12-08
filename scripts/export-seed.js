// 将本地 soups.db 中的谜题导出为种子 JSON，供部署环境首次启动时自动填充
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'soups.db');
const db = new Database(DB_PATH);

const rows = db.prepare(`
  SELECT id, title, soup_face, answer_key, created_by, tags, difficulty, hints
  FROM soups
`).all();

const seeds = rows.map(r => ({
  id: r.id,
  title: r.title,
  soup_face: r.soup_face,
  answer_key: r.answer_key,
  created_by: r.created_by || 'seed',
  tags: JSON.parse(r.tags || '[]'),
  difficulty: r.difficulty || 1,
  hints: JSON.parse(r.hints || '[]'),
}));

const out = path.join(__dirname, '..', 'lib', 'seed-soups.json');
fs.writeFileSync(out, JSON.stringify(seeds, null, 2), 'utf8');
console.log(`Exported ${seeds.length} soups -> ${out}`);
db.close();
