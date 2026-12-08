#!/usr/bin/env node
/**
 * P1「放弃 → 重新挑战」锁死 bug 回归测试（无需浏览器，直接走 HTTP API）
 *
 *   node scripts/regression-giveup.js
 *   BASE=http://localhost:3001 node scripts/regression-giveup.js
 *
 * 前置：先启动服务（npm run dev 或 npm start）。
 * 退出码：0 = 全部关键断言通过；1 = 存在失败。
 *
 * 覆盖链路：
 *   1. 开局 → 放弃并公布答案 → force_new 重挑 → 恢复会话
 *   2. 新局 status 必须为 playing（修复前会因 given_up 被误判为本局已结束）
 *   3. 新局可正常提问（核心断言：chat 不得返回 409）
 *   4. 新局可正常放弃（giveup 200 且返回谜底）
 *   5. 新局可正常提交，但 counted=false（看过答案后仅不计分，不得 409 拒绝）
 *
 * 说明：chat 会真实调用一次 DM（会产生极少量 AI 费用）。若 AI 额度/网络异常
 * 返回 502，只记 WARN 不判失败——502 与 409 语义不同，说明状态校验已放行。
 */
'use strict';

const BASE = (process.env.BASE || 'http://localhost:3001').replace(/\/$/, '');
const VALID_ANSWERS = new Set(['是。', '不是。', '是也不是。']);
const DM_FALLBACK = '请把问题换成能用「是」「不是」或「部分成立」回答的是非问句。';

let cookie = '';
let failed = 0;
let warned = 0;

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

function warn(name, detail) {
  warned++;
  console.warn(`  ! ${name} — ${detail}`);
}

async function main() {
  console.log(`P1 回归测试 @ ${BASE}\n`);

  const list = await call('/api/library?limit=1');
  const soupId = list.data?.items?.[0]?.id;
  ok('题库可用', list.status === 200 && !!soupId, soupId || `http=${list.status}`);
  if (!soupId) return;

  // 1. 开局 → 放弃并公布答案
  const g1 = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId }),
  });
  ok('开局成功', g1.status === 200 && g1.data?.status === 'playing', `http=${g1.status} id=${g1.data?.id}`);
  if (!g1.data?.id) return;

  const giveup1 = await call('/api/giveup', {
    method: 'POST',
    body: JSON.stringify({ game_id: g1.data.id }),
  });
  ok('放弃并公布答案', giveup1.status === 200 && typeof giveup1.data?.answer_key === 'string',
    `http=${giveup1.status} answer_len=${giveup1.data?.answer_key?.length ?? 0}`);

  // 2. 重新挑战本题
  const g2 = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId, force_new: true }),
  });
  ok('重挑返回新局且状态 playing',
    g2.status === 200 && g2.data?.status === 'playing' && g2.data?.id !== g1.data.id,
    `http=${g2.status} status=${g2.data?.status} id=${g2.data?.id}`);
  if (!g2.data?.id) return;

  const restore = await call('/api/games/' + encodeURIComponent(g2.data.id));
  ok('恢复会话：历史上看过答案（given_up=true）', restore.status === 200 && restore.data?.given_up === true,
    `http=${restore.status} given_up=${restore.data?.given_up}`);
  ok('恢复会话：本局未记成绩（scored=false）', restore.data?.scored === false,
    `scored=${restore.data?.scored}`);
  ok('恢复会话：本局仍为 playing', restore.data?.game?.status === 'playing',
    `status=${restore.data?.game?.status}`);

  // 3. 新局可提问（核心：不得 409）
  const chat = await call('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ game_id: g2.data.id, user_question: '死者是被人杀死的吗？' }),
  });
  ok('新局 chat 未被锁死（非 409）', chat.status !== 409,
    `http=${chat.status} response=${chat.data?.response || chat.data?.error}`);
  if (chat.status === 200) {
    const answer = chat.data?.response;
    ok('DM 回答已归一化', VALID_ANSWERS.has(answer) || answer === DM_FALLBACK, `response=${answer}`);
  } else if (chat.status === 502 || chat.status === 504) {
    warn('DM 服务不可用', `http=${chat.status}（状态校验已放行，非锁死）`);
  } else if (chat.status === 429) {
    warn('限流命中', '该 IP 当前窗口内提问已达上限，建议换 IP 头或稍后重跑');
  } else {
    ok('新局 chat 状态正常', false, `http=${chat.status} body=${JSON.stringify(chat.data)}`);
  }

  // 4. 新局可放弃：另开一局验证 giveup 通路仍可用
  const g3 = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId, force_new: true }),
  });
  const giveup3 = await call('/api/giveup', {
    method: 'POST',
    body: JSON.stringify({ game_id: g3.data?.id }),
  });
  ok('新局可正常放弃', giveup3.status === 200 && typeof giveup3.data?.answer_key === 'string',
    `http=${giveup3.status}`);

  // 5. 新局可提交，但仅不计分（P1 遗留语义）
  const g4 = await call('/api/games', {
    method: 'POST',
    body: JSON.stringify({ soup_id: soupId, force_new: true }),
  });
  const submit = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({ game_id: g4.data?.id, user_answer: '受害者是被熟人杀害后伪装成意外。' }),
  });
  ok('新局可提交（非 409 拒绝）', submit.status === 200,
    `http=${submit.status} ${submit.data?.error || ''}`);
  ok('提交结果标记为不计分', submit.status === 200 && submit.data?.counted === false,
    `counted=${submit.data?.counted}`);

  console.log(`\n结果：${failed === 0 ? '通过' : '失败'}（失败 ${failed} 项，警告 ${warned} 项）`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(err => {
  console.error('回归脚本异常：', err);
  process.exit(1);
});
