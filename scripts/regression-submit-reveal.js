#!/usr/bin/env node
/**
 * P0「提交后抄谜底刷分」漏洞回归测试（无需浏览器，直接走 HTTP API）
 *
 *   node scripts/regression-submit-reveal.js
 *   BASE=http://localhost:3001 node scripts/regression-submit-reveal.js
 *
 * 前置：先启动服务。退出码：0 = 关键断言通过；1 = 存在失败。
 *
 * 复现路径（修复前）：
 *   1. 新会话开局 → 提交任意垃圾答案 → 拿到 answer_key（counted=true）
 *   2. force_new 重挑本题 → 把 answer_key 原文粘贴提交
 *   3. 修复前：counted=true + 满分 + 两枚勋章 + 进排行榜（分数被污染）
 *      修复后：counted=false，正常返回评分但不写 scores/medals
 *
 * 关键断言：
 *   - 第二次提交 counted === false
 *   - 第二次提交 medals 为空（challenge_success / exact_match 都不得发放）
 *   - 恢复会话中 given_up === true（跨局「看过答案」标记已写入）
 */
'use strict';

const BASE = (process.env.BASE || 'http://localhost:3001').replace(/\/$/, '');

let cookie = '';
let failed = 0;

async function call(path, opt = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(cookie ? { cookie } : {}),
    ...(opt.headers || {}),
  };
  const res = await fetch(BASE + path, { ...opt, headers });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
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
  console.log(`P0 提交刷分回归测试 @ ${BASE}\n`);

  const list = await call('/api/library?limit=1');
  const soupId = list.data?.items?.[0]?.id;
  ok('题库可用', list.status === 200 && !!soupId, soupId || `http=${list.status}`);
  if (!soupId) return;

  // 1. 首次开局，提交一个垃圾答案
  const g1 = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId }),
  });
  ok('首次开局成功', g1.status === 200 && g1.data?.status === 'playing', `http=${g1.status}`);
  if (!g1.data?.id) return;

  const s1 = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({ game_id: g1.data.id, user_answer: '这是一个用于测试的低质量答案，与谜底无关。' }),
  });
  ok('首次提交返回谜底', s1.status === 200 && typeof s1.data?.answer_key === 'string',
    `http=${s1.status} answer_len=${s1.data?.answer_key?.length ?? 0}`);
  ok('首次提交仍正常计分', s1.status === 200 && s1.data?.counted === true,
    `counted=${s1.data?.counted}`);
  const answerKey = s1.data?.answer_key || '';
  if (!answerKey) return;

  // 2. 重挑本题，把谜底原文当作答案提交
  const g2 = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId, force_new: true }),
  });
  ok('重挑返回新局', g2.status === 200 && g2.data?.status === 'playing' && g2.data?.id !== g1.data.id,
    `http=${g2.status} id=${g2.data?.id}`);
  if (!g2.data?.id) return;

  // 3. 复制谜底提交 —— 这是刷分的核心动作
  const s2 = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({ game_id: g2.data.id, user_answer: answerKey }),
  });
  ok('抄谜底提交返回 200（不得锁死）', s2.status === 200, `http=${s2.status} ${s2.data?.error || ''}`);
  ok('抄谜底提交不计分（P0 核心断言）', s2.status === 200 && s2.data?.counted === false,
    `counted=${s2.data?.counted} similarity=${s2.data?.similarity}`);
  ok('抄谜底提交不发勋章（P0 核心断言）',
    s2.status === 200 && Array.isArray(s2.data?.medals) && s2.data.medals.length === 0,
    `medals=${JSON.stringify(s2.data?.medals)}`);
  ok('抄谜底提交仍返回谜底供查看', s2.status === 200 && typeof s2.data?.answer_key === 'string',
    `answer_len=${s2.data?.answer_key?.length ?? 0}`);

  // 4. 跨局标记已写入
  const restore = await call('/api/games/' + encodeURIComponent(g2.data.id));
  ok('恢复会话：已看过答案标记已写入', restore.status === 200 && restore.data?.given_up === true,
    `given_up=${restore.data?.given_up}`);

  console.log(`\n结果：${failed === 0 ? '通过' : '失败'}（失败 ${failed} 项）`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(err => {
  console.error('回归脚本异常：', err);
  process.exit(1);
});
