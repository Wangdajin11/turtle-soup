#!/usr/bin/env node
/**
 * 并发容量体检（免费，不主动消耗 AI 配额之外的调用）
 *
 * 用途：上线前量化「高并发会不会卡顿」，并定位瓶颈在 DB / AI / 限流哪一层。
 *
 *   node scripts/bench-concurrency.js                # 默认 40 并发，跑 library + chat
 *   node scripts/bench-concurrency.js 100 library   # 100 并发只压纯 DB 读
 *   BASE=http://localhost:3000 node scripts/bench-concurrency.js 50 chat
 *
 * 说明：
 *  - 每个请求使用不同的 X-Forwarded-For，绕过「按 IP 40 次/分钟」的应用层限流，
 *    从而测出服务端真实吞吐，而不是被限流挡下。这也同时暴露「IP 可伪造」的风险。
 *  - chat 用例会真实走 /api/chat 的三级瀑布（缓存 → AI → 本地代答）。
 *    AI 上游 429 时走本地代答，属预期行为，source 分布会如实打印。
 *  - 结果受运行模式影响很大：next dev 远慢于 next start（生产构建）。
 */
const BASE = (process.env.BASE || 'http://localhost:3001').replace(/\/$/, '');
const N = Math.max(1, Math.min(300, Number(process.argv[2]) || 40));
const MODE = (process.argv[3] || 'both').toLowerCase();

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}
function stats(list) {
  const s = [...list].sort((a, b) => a - b);
  return {
    n: s.length,
    p50: Math.round(percentile(s, 50)),
    p95: Math.round(percentile(s, 95)),
    p99: Math.round(percentile(s, 99)),
    max: Math.round(s[s.length - 1] || 0),
  };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function timed(label, fn) {
  const t = Date.now();
  try {
    const res = await fn();
    return { label, ms: Date.now() - t, ok: true, ...res };
  } catch (e) {
    return { label, ms: Date.now() - t, ok: false, error: String(e?.message || e) };
  }
}

async function call(path, opt = {}, ip = '') {
  const headers = {
    'Content-Type': 'application/json',
    ...(ip ? { 'x-forwarded-for': ip } : {}),
    ...(opt.headers || {}),
  };
  const r = await fetch(BASE + path, { ...opt, headers });
  const data = await r.json().catch(() => null);
  return { status: r.status, data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

function ipFor(i) {
  // 使用 TEST-NET 文档保留地址段，避免伪造真实公网 IP
  return `203.0.113.${(i % 250) + 1}`;
}

async function benchLibrary() {
  const results = await Promise.all(
    Array.from({ length: N }, (_, i) =>
      timed('library', async () => {
        const r = await call(`/api/library?limit=5`, {}, ipFor(i));
        return { status: r.status };
      })
    )
  );
  return results;
}

async function prepareGames() {
  const list = await call('/api/library?limit=1');
  const soupId = list.data?.items?.[0]?.id;
  if (!soupId) throw new Error('题库为空，无法准备会话');
  const games = [];
  // 顺序建会话，避免同时打爆 DB 写连接
  for (let i = 0; i < N; i++) {
    const ip = ipFor(i);
    const g = await call('/api/games', {
      method: 'POST',
      body: JSON.stringify({ soup_id: soupId }),
    }, ip);
    games.push({ id: g.data?.id, cookie: g.cookie, ip });
    if (!g.data?.id) throw new Error(`建会话失败 #${i}: ${g.status}`);
  }
  return games;
}

async function benchChat(games) {
  const questions = [
    '有人死了吗？', '男子杀人了吗？', '现场有尸体吗？',
    '这是意外吗？', '死者认识凶手吗？', '和镜子有关吗？',
  ];
  const t0 = Date.now();
  const results = await Promise.all(
    games.map((g, i) =>
      timed('chat', async () => {
        const r = await call('/api/chat', {
          method: 'POST',
          headers: g.cookie ? { cookie: g.cookie } : {},
          body: JSON.stringify({ game_id: g.id, user_question: questions[i % questions.length] }),
        }, g.ip);
        return { status: r.status, source: r.data?.source, degraded: !!r.data?.degraded };
      })
    )
  );
  return { results, wallMs: Date.now() - t0 };
}

function report(name, results, extra = {}) {
  const okList = results.filter(r => r.ok && r.status >= 200 && r.status < 300);
  const codes = {};
  const sources = {};
  for (const r of results) {
    const k = r.ok ? String(r.status) : 'EXCEPTION';
    codes[k] = (codes[k] || 0) + 1;
    if (r.source) sources[r.source] = (sources[r.source] || 0) + 1;
  }
  const s = stats(results.map(r => r.ms));
  console.log(`\n=== ${name}（并发 ${N}） ===`);
  console.log(`耗时 ms: P50=${s.p50}  P95=${s.p95}  P99=${s.p99}  MAX=${s.max}`);
  if (extra.wallMs !== undefined) console.log(`整批墙钟耗时: ${extra.wallMs} ms`);
  console.log(`HTTP 分布: ${JSON.stringify(codes)}`);
  if (Object.keys(sources).length) console.log(`回答来源: ${JSON.stringify(sources)}`);
  const degraded = results.filter(r => r.degraded).length;
  if (degraded) console.log(`降级代答: ${degraded}/${results.length}`);
  const err = results.find(r => !r.ok || r.status >= 500);
  if (err) console.log(`首个异常样本: ${JSON.stringify(err).slice(0, 200)}`);
  return s;
}

(async () => {
  console.log(`BASE=${BASE}  并发=${N}  模式=${MODE}`);
  let libraryStat = null, chatStat = null;
  if (MODE === 'both' || MODE === 'library') {
    report('GET /api/library（纯 DB 读）', await benchLibrary());
  }
  if (MODE === 'both' || MODE === 'chat') {
    console.log('\n准备会话中…');
    const games = await prepareGames();
    const { results, wallMs } = await benchChat(games);
    chatStat = report('POST /api/chat（完整瀑布）', results, { wallMs });
  }
  console.log('\n提示：next dev 含按需编译，首次并发会显著偏高；生产构建请用 npm run build && npm start 复测。');
  if (chatStat && chatStat.p95 > 3000) {
    console.log('⚠ 聊天 P95 超过 3s，高并发下前端会明显感到卡顿。');
  }
  process.exit(0);
})().catch(e => {
  console.error('体检失败：', e);
  process.exit(1);
});
