#!/usr/bin/env node
/**
 * P2 限流加固回归测试（免费，不调用 AI）
 *
 *   node scripts/regression-rate-limit.js
 *   BASE=http://localhost:3001 node scripts/regression-rate-limit.js
 *
 * 前置：先启动服务（npm run dev 或 npm start）。
 * 退出码：0 = 通过；1 = 失败。
 *
 * 验证点：
 *  1. 同一 IP 伪造 41 个不同的 hsid cookie 连续请求 /api/chat，
 *     第 41 次必须返回 429 —— 计数键按 IP 而非 cookie，换 cookie 不能重置桶。
 *  2. 请求使用无效 game_id，会在限流之后、查库阶段被 404 挡下，
 *     因此不会触发 DM 的 LLM 调用，测试完全免费。
 *  3. 用 x-forwarded-for 指定独立测试 IP，避免污染本地正常请求的计数桶。
 *
 * 说明：桶数量硬上限（内存保护）由 scripts/test-units.ts 中的
 * 「伪造大量不同 key 时桶数受硬上限约束」用例覆盖，无需在此发数千次 HTTP 请求。
 */
'use strict';

const BASE = (process.env.BASE || 'http://localhost:3001').replace(/\/$/, '');
// 每次运行换一个独立测试 IP：固定 IP 会在 60 秒窗口内残留计数桶，导致重复运行误报
const rndOctet = () => Math.floor(Math.random() * 254) + 1;
const FAKE_IP = process.env.TEST_IP || `10.${rndOctet()}.${rndOctet()}.${rndOctet()}`;
const TOTAL = 41;
const LIMIT = 40;

let failed = 0;
let firstNon429 = -1;

async function main() {
  console.log(`P2 限流回归 @ ${BASE}（测试 IP=${FAKE_IP}，${TOTAL} 次不同 cookie）\n`);

  let blockedAt = -1;
  let unexpected429 = 0;

  for (let i = 0; i < TOTAL; i++) {
    // 32 位 hex，满足服务端 /^[a-f0-9]{32}$/ 的 hsid 格式校验
    const hsid = (i + 1).toString(16).padStart(32, 'a');
    const res = await fetch(`${BASE}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': FAKE_IP,
        cookie: `hsid=${hsid}`,
      },
      body: JSON.stringify({
        game_id: 'regression-invalid-game',
        user_question: '死者是被人杀死的吗？',
      }),
    });
    // 消费 body，避免连接堆积
    await res.text();

    if (res.status === 429) {
      if (blockedAt === -1) blockedAt = i + 1;
      if (i < LIMIT) unexpected429++;
    } else if (firstNon429 === -1) {
      firstNon429 = i + 1;
    }
  }

  const ok = (name, cond, detail = '') => {
    if (cond) console.log(`  ✓ ${name}${detail ? ' — ' + detail : ''}`);
    else { failed++; console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
  };

  ok(`前 ${LIMIT} 次均未被限流`, unexpected429 === 0, `提前 429 次数=${unexpected429}`);
  ok(`第 ${LIMIT + 1} 次返回 429（换 cookie 无法绕过）`, blockedAt === LIMIT + 1,
    `实际首次 429 出现在第 ${blockedAt === -1 ? '无' : blockedAt} 次`);
  ok('限流前的请求已进入业务校验（非网络错误）', firstNon429 === 1,
    `首个非 429 响应在第 ${firstNon429} 次`);

  console.log(`\n结果：${failed === 0 ? '通过' : '失败'}（失败 ${failed} 项）`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(err => {
  console.error('限流回归脚本异常：', err);
  process.exit(1);
});
