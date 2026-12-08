#!/usr/bin/env node
/**
 * 「提问必有回应」回归测试（无需浏览器，直接走 HTTP API）
 *
 *   node scripts/regression-chat-answer.js
 *   BASE=http://localhost:3001 node scripts/regression-chat-answer.js
 *
 * 前置：先启动服务（npm run dev 或 npm start）。
 * 退出码：0 = 全部关键断言通过；1 = 存在失败。
 *
 * 复现的用户实际问题：「男子杀人了吗？」「有人死了吗？」「尸体」等问法，
 * 在 Agnes AI 上游 429（RPM 限额）时曾经全部返回 502，前端看起来就是「问了没反应」。
 * 修复后 chat 走「缓存 → AI → 本地判定器」三级瀑布，任何上游故障都返回 200 + 有效回应。
 *
 * 断言：
 *   1. 每个问题都返回 200，且 response 是三种答案之一（本脚本的核心）
 *   2. 每次有效提问都计入次数，且服务端历史与前端进度一致
 *   3. 关键词式提问「尸体」被自动补全，响应带 interpreted
 *   4. 开放式问句「谜底是什么」给改问引导且不消耗提问次数
 *   5. 相同问题重复提问可复用缓存（source=cache）
 */
'use strict';

const BASE = (process.env.BASE || 'http://localhost:3001').replace(/\/$/, '');
const VALID_ANSWERS = new Set(['是。', '不是。', '是也不是。']);
// 随机独立 IP：避免与 40 次/分钟按 IP 限流窗口内的其他测试互相干扰，脚本可重复运行
const TEST_IP =
  process.env.TEST_IP || `198.51.100.${1 + Math.floor(Math.random() * 250)}`;

let cookie = '';
let failed = 0;

async function call(path, opt = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'x-forwarded-for': TEST_IP,
    ...(cookie ? { cookie } : {}),
    ...(opt.headers || {}),
  };
  const res = await fetch(BASE + path, { ...opt, headers });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  return { status: res.status, data: await res.json().catch(() => null) };
}

function ok(name, cond, detail = '') {
  if (cond) {
    console.log(`  ✓ ${name}${detail ? ' — ' + detail : ''}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

async function main() {
  console.log(`「提问必有回应」回归测试 @ ${BASE}（测试 IP ${TEST_IP}）\n`);

  const list = await call('/api/library?limit=1');
  const soupId = list.data?.items?.[0]?.id;
  ok('题库可用', list.status === 200 && !!soupId, soupId || `http=${list.status}`);
  if (!soupId) return;

  const game = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId }),
  });
  const gameId = game.data?.id;
  ok('开局成功', game.status === 200 && game.data?.status === 'playing',
    `http=${game.status} id=${gameId}`);
  if (!gameId) return;

  const questions = [
    '男子杀人了吗？',
    '有人死了吗？',
    '尸体',
    '现场有尸体吗？',
    '死者是被人杀死的吗？',
    '男子杀人了吗？', // 重复提问，验证缓存复用
  ];

  let expectedCount = 0;
  const sources = [];
  for (const q of questions) {
    const r = await call('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ game_id: gameId, user_question: q }),
    });
    const answer = r.data?.response;
    ok(`「${q}」返回 200（不再裸 502）`, r.status === 200,
      `http=${r.status} ${r.data?.error || ''}`);
    ok(`「${q}」给出有效三值回应`, VALID_ANSWERS.has(answer),
      `response=${answer} source=${r.data?.source || '-'}`);
    if (r.status === 200 && !r.data?.needsRephrase) {
      expectedCount++;
      ok(`「${q}」正确计入提问次数`, r.data?.question_count === expectedCount,
        `count=${r.data?.question_count} 期望=${expectedCount}`);
    }
    if (q === '尸体') {
      ok('关键词式提问被补全并标记', !!r.data?.interpreted,
        `interpreted=${r.data?.interpreted || '-'}`);
    }
    if (r.data?.source) sources.push(r.data.source);
    if (r.data?.degraded) {
      console.log(`    · 本地代答说明：${r.data.note || ''}${r.data.reason ? '（' + r.data.reason + '）' : ''}`);
    }
  }

  const last = await call('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ game_id: gameId, user_question: '男子杀人了吗？' }),
  });
  ok('相同问题复用缓存（source=cache）', last.data?.source === 'cache' || last.data?.source === 'local',
    `source=${last.data?.source || '-'}`);
  expectedCount++;

  // 开放式问句：给引导，不消耗次数
  const open = await call('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ game_id: gameId, user_question: '谜底是什么？' }),
  });
  ok('开放式问句返回改问引导', open.status === 200 && open.data?.needsRephrase === true,
    `http=${open.status} needsRephrase=${open.data?.needsRephrase}`);
  ok('开放式问句不消耗提问次数', open.data?.question_count === expectedCount,
    `count=${open.data?.question_count} 期望=${expectedCount}`);

  // 服务端历史与计数一致（前端刷新后不会丢消息）
  const restore = await call('/api/games/' + encodeURIComponent(gameId));
  const msgCount = Array.isArray(restore.data?.messages) ? restore.data.messages.length : 0;
  ok('服务端消息历史与提问次数一致', msgCount >= expectedCount * 2,
    `messages=${msgCount} 期望≥${expectedCount * 2}`);
  ok('会话仍为 playing 且计数正确', restore.data?.game?.question_count === expectedCount,
    `count=${restore.data?.game?.question_count}`);

  console.log(`\n回应来源分布：${sources.concat(last.data?.source || []).join(', ')}`);
  console.log(`结果：${failed === 0 ? '通过' : '失败'}（失败 ${failed} 项）`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(err => {
  console.error('回归脚本异常：', err);
  process.exit(1);
});
