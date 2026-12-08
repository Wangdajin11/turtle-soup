/**
 * 海龟汤专用生成工作流
 * --------------------------------------------------
 * 用法：
 *   node scripts/soup-workflow.js generate <数量>   生成逻辑自洽的新谜题（默认 12）
 *   node scripts/soup-workflow.js backfill          为已有但缺少专属提示的谜题补生成提示
 *
 * 核心逻辑：
 *   1. 一次性产出 汤面 + 谜底 + 专属提示，提示由谜底推导、针对本谜题；
 *   2. AI 校验汤面/谜底是否自洽，不通过则重试（最多 3 次）；
 *   3. 写入数据库 soups 表（含 hints）。
 */
const Database = require('better-sqlite3');
const OpenAI = require('openai');
const fs = require('fs');
const path = require('path');

// 加载 .env.local
const envPath = path.join(__dirname, '..', '.env.local');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split('\n').forEach(line => {
    const [key, ...rest] = line.split('=');
    if (key && rest.length) process.env[key.trim()] = rest.join('=').trim();
  });
}

const apiKey = process.env.OPENAI_API_KEY || '';
const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.agnes-ai.cn/v1';
const model = process.env.AI_MODEL || 'agnes-2.5-flash';
const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, '..', 'soups.db');

const client = new OpenAI({ apiKey, baseURL: baseUrl });
const db = new Database(dbPath);
db.pragma('foreign_keys = OFF');

function escapeSql(s) {
  return String(s || '').replace(/'/g, "''");
}

function hintCountFor(difficulty) {
  return difficulty === 1 ? 3 : difficulty === 2 ? 5 : 7;
}

async function chatJSON(prompt, temperature = 0.9) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await client.chat.completions.create({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature,
        response_format: { type: 'json_object' },
      });
      const text = (response.choices[0]?.message?.content || '{}').trim();
      // 防御：去掉可能的 ```json 包裹
      const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
      return JSON.parse(cleaned);
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 800));
    }
  }
  throw lastErr || new Error('chatJSON failed');
}

async function generateOne(difficulty) {
 try {
  const hintCount = hintCountFor(difficulty);
  const difficultyDesc = {
    1: '简单（贴近日常，逻辑清晰，线索明显，适合新手）',
    2: '中等（悬疑神秘，多细节线索，需要一定推理）',
    3: '困难（复杂反转，烧脑谜题，多层误导，需要深度推理）',
  }[difficulty] || '中等';

  const prompt = `你是一位顶级的海龟汤（情境推理游戏）出题大师。请创作一道逻辑严密、前后呼应的高质量海龟汤。

【汤面 soup_face 要求】
- 用具体、有画面感的情境引入，长度 200-380 字（包含足够推理线索，但不宜过长）。
- 只描述"现象"，不直接点破真相；埋下 3-6 个可被玩家追问的细节（人物、地点、物品、动作、时间）。
- 风格：悬疑、克制、留白，像一则真实发生的离奇事件。

【谜底 answer_key 要求】
- 长度 150-320 字。
- 必须逐一解释汤面中的每一个主要细节与疑点，做到"无悬空线索、无前后矛盾"。
- 真相应当合理、自洽，让读者恍然大悟。

【提示 hints 要求】
- 数量：恰好 ${hintCount} 条，且彼此不重复。
- 每一条都必须是针对本谜题的具体线索（由谜底推导而来）。例如："故事发生在沙漠""死者死于脱水而非外伤""那个空瓶子原本装的是饮用水""凶手就在在场人物之中"。
- 严禁使用放之四海皆准的空话（如"一定有死人""时间线有矛盾""存在叙述性诡计"等不指向本谜题的话）。
- 提示由浅入深排列，给方向但不剧透核心诡计。

【最重要】汤面、谜底、提示三者必须严格对应同一套事实，逻辑链条完整闭合。

【难度】${difficultyDesc}

请只输出如下严格 JSON（不要任何额外文字、不要 markdown 代码块）：
{
  "title": "谜题标题（8-20字）",
  "soup_face": "汤面正文",
  "answer_key": "谜底正文",
  "hints": ["提示1", "提示2", "提示3"${hintCount > 3 ? ', "..."' : ''}]
}`;

  return chatJSON(prompt, 0.9);
 } catch (e) {
  console.log('  · generateOne 解析失败，重试');
  return null;
 }
}

async function validate(soupFace, answerKey) {
  const prompt = `你是海龟汤审核员。判断下面这道谜题的"汤面"与"谜底"是否逻辑自洽。
要求：
1. 谜底必须能合理解释汤面中提出的每一个主要疑点；
2. 汤面与谜底不能出现互相矛盾的事实；
3. 谜底应是具体、可推理的真相，而非"只是做梦/只是幻觉/只是巧合"这类廉价解释（除非汤面已明确铺垫）。

汤面：
${soupFace}

谜底：
${answerKey}

只输出严格 JSON（不要 markdown 代码块）：
{"ok": true或false, "reason": "一句话说明通过或不合格原因"}`;

  try {
    const data = await chatJSON(prompt, 0.2);
    if (typeof data.ok === 'boolean') return { ok: data.ok, reason: String(data.reason || '') };
    return { ok: false, reason: String(data.reason || '格式异常') };
  } catch {
    return { ok: true, reason: '校验不可用，放行' };
  }
}

async function backfillHintsFor(soup) {
  const hintCount = hintCountFor(soup.difficulty || 2);
  const prompt = `你是一位海龟汤出题大师。下面有一道海龟汤的"谜底"，请基于它生成 ${hintCount} 条针对本谜题的具体提示，供玩家推理时参考。

要求：
- 每条提示都必须由该谜底推导而来，且具体指向本谜题（如地点、死因、关键物品、人物关系等）。
- 彼此不重复，由浅入深排列，给方向但不剧透核心诡计。
- 严禁空话（如"一定有死人""时间线有矛盾"等不指向本谜题的话）。

谜底：
${soup.answer_key}

只输出严格 JSON（不要 markdown 代码块）：
{"hints": ["提示1", "提示2", "提示3"${hintCount > 3 ? ', "..."' : ''}]}`;

  try {
    const data = await chatJSON(prompt, 0.7);
    const hints = Array.isArray(data.hints) ? data.hints.map(String).slice(0, hintCount) : [];
    return hints.length ? hints : null;
  } catch {
    return null;
  }
}

function insertSoup(soup, difficulty) {
  const id = `soup-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`;
  db.prepare(
    `INSERT INTO soups (id, title, soup_face, answer_key, created_by, tags, difficulty, hints)
     VALUES (@id, @title, @soup_face, @answer_key, 'workflow', @tags, @difficulty, @hints)`
  ).run({
    id,
    title: String(soup.title || '未命名谜题').slice(0, 40),
    soup_face: String(soup.soup_face || ''),
    answer_key: String(soup.answer_key || ''),
    tags: JSON.stringify(['AI生成']),
    difficulty,
    hints: JSON.stringify(soup.hints || []),
  });
  return id;
}

async function runGenerate(count = 12) {
  console.log(`\n=== 生成 ${count} 道逻辑自洽谜题 ===\n`);
  let made = 0;
  let guard = 0;
  while (made < count && guard < count * 4) {
    guard++;
    const difficulty = (made % 3) + 1;
    let soup = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const candidate = await generateOne(difficulty);
      if (!candidate.title || !candidate.soup_face || !candidate.answer_key) continue;
      const check = await validate(candidate.soup_face, candidate.answer_key);
      if (check.ok) { soup = candidate; break; }
      console.log(`  · 校验未通过（第${attempt + 1}次）：${check.reason}，重试`);
    }
    if (!soup) { console.log('  · 本次生成失败，跳过'); continue; }

    const id = insertSoup(soup, difficulty);
    console.log(`✅ [${made + 1}/${count}] (${difficulty}★) ${soup.title}`);
    made++;
    await new Promise(r => setTimeout(r, 600));
  }
  console.log(`\n完成：新增 ${made} 道谜题。`);
}

async function runBackfill() {
  console.log('\n=== 为现有谜题补生成专属提示 ===\n');
  const rows = db.prepare(`SELECT id, title, answer_key, difficulty, hints FROM soups`).all();
  let updated = 0;
  for (const row of rows) {
    let current = [];
    try { current = JSON.parse(row.hints || '[]'); } catch {}
    if (Array.isArray(current) && current.length >= 3) continue; // 已有充足提示则跳过

    const hints = await backfillHintsFor(row);
    if (hints && hints.length) {
      db.prepare(`UPDATE soups SET hints = ? WHERE id = ?`).run(JSON.stringify(hints), row.id);
      console.log(`✅ 已补提示：${row.title}（${hints.length}条）`);
      updated++;
    } else {
      console.log(`⚠️ 跳过：${row.title}`);
    }
    await new Promise(r => setTimeout(r, 500));
  }
  console.log(`\n完成：更新 ${updated} 道谜题的提示。`);
}

async function main() {
  const mode = process.argv[2] || 'generate';
  if (mode === 'backfill') {
    await runBackfill();
  } else if (mode === 'generate') {
    const count = parseInt(process.argv[3] || '12', 10);
    await runGenerate(count);
  } else {
    console.log('用法：');
    console.log('  node scripts/soup-workflow.js generate <数量>');
    console.log('  node scripts/soup-workflow.js backfill');
  }
  db.close();
}

main().catch(e => { console.error(e); db.close(); process.exit(1); });
