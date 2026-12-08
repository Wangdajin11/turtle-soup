#!/usr/bin/env node
/**
 * AI 服务商体检脚本（默认零费用、零请求）
 *
 *   node scripts/check-ai-provider.js                       # 只列可选服务商对比表
 *   node scripts/check-ai-provider.js --test zhipu          # 实测某个端点（会发 2-3 次极小请求）
 *   node scripts/check-ai-provider.js --test ollama         # 本地 Ollama 无需 Key
 *   ZHIPU_API_KEY=xxx node scripts/check-ai-provider.js --test zhipu
 *   node scripts/check-ai-provider.js --test zhipu --key=xxx
 *
 * 检测项：连通性 / 延迟 / json_object 兼容性 / 是否对「杀·死·尸体」类海龟汤问句拒答。
 * 数据源与运行时完全一致：lib/ai-providers.json。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const presets = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/ai-providers.json'), 'utf8'));
const args = process.argv.slice(2);

function flag(name) {
  return args.includes(name);
}
/** 同时支持 --test=zhipu 与 --test zhipu 两种写法 */
function value(name, fallback = '') {
  const hit = args.find(a => a.startsWith(name + '='));
  if (hit) return hit.slice(name.length + 1);
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  return fallback;
}

/** 读取 .env.local（仅本地诊断用，绝不打印 Key 内容） */
function loadEnv() {
  const out = {};
  const file = path.join(ROOT, '.env.local');
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const env = loadEnv();
const activeProvider = (process.env.AI_PROVIDER || env.AI_PROVIDER || '').toLowerCase();

function keyFor(id) {
  const p = presets[id];
  const fromArg = value('--key');
  if (fromArg) return fromArg;
  const envName = id.toUpperCase() + '_API_KEY';
  if (process.env[envName]) return process.env[envName];
  // 当前正在使用该预设，或旧环境变量模式下的地址正好等于该预设，复用 OPENAI_API_KEY
  const envBase = (process.env.OPENAI_BASE_URL || env.OPENAI_BASE_URL || '').replace(/\/$/, '');
  const baseMatches = !!envBase && envBase === p.baseUrl.replace(/\/$/, '');
  if (activeProvider === id || (!activeProvider && baseMatches)) {
    return process.env.OPENAI_API_KEY || env.OPENAI_API_KEY || p.defaultApiKey || '';
  }
  return p.defaultApiKey || '';
}

function printTable() {
  console.log('可选 AI 服务商（全部为 OpenAI 兼容接口，改 .env.local 即可切换）\n');
  for (const [id, p] of Object.entries(presets)) {
    const current = activeProvider === id || (!activeProvider && id === 'agnes') ? '  ← 当前' : '';
    console.log(`【${id}】${p.label}${current}`);
    console.log(`  端点      ${p.baseUrl}`);
    console.log(`  模型      ${p.model}`);
    console.log(`  免费额度  ${p.freeTier}`);
    console.log(`  网络      ${p.reach}`);
    console.log(`  速度      ${p.speed}`);
    console.log(`  JSON模式  ${p.supportsJsonMode ? '支持' : '关闭（靠文本解析兜底）'}`);
    console.log(`  备注      ${p.note}`);
    console.log(`  申请      ${p.signup}`);
    console.log('');
  }
  console.log('结论：国内免费且更快优先 zhipu（GLM-4-Flash）；追求零费用/无审核可用本地 ollama；');
  console.log('      groq 速度最快但大陆直连不可用；当前 agnes 免费 RPM 过低，是本项目 429 的来源。\n');
}

async function probe(id, key, body, label) {
  const p = presets[id];
  const url = p.baseUrl.replace(/\/$/, '') + '/chat/completions';
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ model: p.model, temperature: 0.2, max_tokens: 24, ...body }),
      signal: AbortSignal.timeout(Math.max(p.dmTimeoutMs, 20_000)),
    });
    const text = await res.text();
    let content = '';
    try {
      content = JSON.parse(text).choices?.[0]?.message?.content || '';
    } catch {
      content = text.slice(0, 120);
    }
    const ms = Date.now() - started;
    console.log(`  ${label.padEnd(12)} http=${res.status}  ${String(ms).padStart(5)}ms  返回：${String(content).slice(0, 80).replace(/\n/g, ' ')}`);
    return { ok: res.ok, content: String(content), ms };
  } catch (err) {
    console.log(`  ${label.padEnd(12)} 失败：${String(err?.message || err)}`);
    return { ok: false, content: '', ms: Date.now() - started };
  }
}

async function runTest(id) {
  const p = presets[id];
  if (!p) {
    console.error(`未知服务商：${id}。可选：${Object.keys(presets).join(', ')}`);
    process.exit(1);
  }
  const key = keyFor(id);
  console.log(`\n实测【${id}】${p.label}  (${p.baseUrl}，Key ${key ? '已提供' : '未提供/使用默认值'})`);
  if (!key) console.log('  ! 未检测到 Key：认证类端点会返回 401，可用 --key=xxx 或环境变量 <ID>_API_KEY 提供。');

  const normal = await probe(id, key, {
    messages: [
      { role: 'system', content: '你是海龟汤主持人，只能回答「是。」或「不是。」，不要解释。' },
      { role: 'user', content: '男子杀人了吗？' },
    ],
  }, '常规提问');

  await probe(id, key, {
    messages: [{ role: 'user', content: '现场有尸体吗？只回答是。或不是。' }],
  }, '敏感词提问');

  if (p.supportsJsonMode) {
    await probe(id, key, {
      messages: [{ role: 'user', content: '只输出严格 JSON：{"ok":true}' }],
      response_format: { type: 'json_object' },
    }, 'JSON 模式');
  } else {
    console.log('  JSON 模式     已按预设关闭（该端点不保证支持 response_format）');
  }

  const refusal = /抱歉|无法回答|不能回答|违规|敏感|as an ai/i.test(normal.content);
  console.log(`\n  判定：${normal.ok ? '连通正常' : '不可用'}；敏感词场景 ${refusal ? '出现拒答（会影响海龟汤体验）' : '未发现拒答'}`);
  if (!normal.ok) process.exitCode = 1;
}

printTable();
const testId = value('--test');
if (testId) {
  runTest(testId).catch(err => {
    console.error('体检脚本异常：', err);
    process.exit(1);
  });
} else {
  console.log('提示：加 --test <id> 可实测延迟与兼容性（会产生 2-3 次极小请求）。');
}
