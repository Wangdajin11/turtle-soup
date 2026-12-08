/**
 * 得分点全链路回归（端到端、不主动消耗 AI 配额）：
 *   AI/本地分析 → 投稿携带得分点与提示 → 公开接口不泄露得分点 → 开局 → 按点评分返回命中明细
 *
 *   node scripts/regression-key-points.js
 *
 * 上游 AI 429 时会走本地按点评分，仍然应返回完整 hits，因此本脚本在限流环境下同样通过。
 * 运行结束会删除本脚本创建的测试题，避免污染题库。
 */
const BASE = (process.env.BASE || 'http://localhost:3001').replace(/\/$/, '');
// 随机测试 IP：避免与同一分钟内其它回归脚本共用限流桶
const TEST_IP = '198.51.100.' + (1 + Math.floor(Math.random() * 250));
const HEADERS = { 'Content-Type': 'application/json', 'x-forwarded-for': TEST_IP };

let cookie = '';
let passed = 0;
let failed = 0;
const warnings = [];

function ok(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log('  ✓ ' + name);
  } else {
    failed++;
    console.log('  ✗ ' + name + (detail ? ' | ' + detail : ''));
  }
}
function warn(msg) {
  warnings.push(msg);
  console.log('  ! ' + msg);
}

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: {
      ...HEADERS,
      ...(cookie ? { cookie } : {}),
      ...(opts.headers || {}),
    },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* 非 JSON 响应 */
  }
  return { status: res.status, data };
}

const FACE =
  '深夜，一名男子独自走进公寓楼道，几分钟后邻居听见一声短促的惊呼。第二天清晨，男子被发现倒在自家门口，手里紧紧攥着一把没有插进锁孔的钥匙，门却从里面反锁着。';
const KEY =
  '男子其实有严重的心脏病，当晚爬楼时突发心梗。他挣扎着掏出钥匙想开门求救，却没来得及插进锁孔就倒下了。门从里面反锁是邻居的错觉，实际只是门没关严被风吹上，自动落锁。所谓惊呼是隔壁电视里的声音，邻居误以为是楼道传来的。';

const POINTS = [
  { text: '男子死于突发心梗，并非被人杀害', weight: 3, keywords: ['心梗', '心脏病'] },
  { text: '钥匙没插进锁孔是因为来不及开门', weight: 2, keywords: ['钥匙', '来不及'] },
  { text: '所谓惊呼来自隔壁电视，不是男子发出的', weight: 1, keywords: ['电视', '惊呼'] },
];
const HINTS = ['男子身上没有外伤', '那扇门的状态和看上去不一样', '声音的来源值得怀疑'];

let createdSoupId = '';

async function cleanup() {
  if (!createdSoupId) return;
  try {
    // 直接清理本脚本创建的测试题（games/messages/scores 由外键级联删除）
    const Database = require('better-sqlite3');
    const path = require('node:path');
    const dbPath = process.env.DB_PATH
      ? path.resolve(process.env.DB_PATH)
      : path.join(process.cwd(), 'soups.db');
    const db = new Database(dbPath);
    db.pragma('busy_timeout = 5000');
    db.pragma('foreign_keys = ON');
    db.prepare('DELETE FROM soups WHERE id = ?').run(createdSoupId);
    db.close();
    console.log(`  · 已清理测试题 ${createdSoupId}`);
  } catch (e) {
    warn(`测试题清理失败，请手动删除 id=${createdSoupId}：${String(e.message || e)}`);
  }
}

(async () => {
  console.log(`得分点全链路回归 | ${BASE} | 测试 IP ${TEST_IP}\n`);

  try {
    // 1. 分析接口：AI 不可用必须回退本地，且始终有可用得分点
    const analysis = await call('/api/key-points', {
      method: 'POST',
      body: JSON.stringify({ soup_face: FACE, answer_key: KEY, difficulty: 2 }),
    });
    ok('分析接口返回 200', analysis.status === 200, 'status=' + analysis.status);
    ok(
      '分析返回非空得分点',
      Array.isArray(analysis.data?.points) && analysis.data.points.length > 0,
      JSON.stringify(analysis.data?.points || []).slice(0, 120)
    );
    ok(
      '来源标注为 ai 或 local',
      ['ai', 'local'].includes(analysis.data?.source),
      String(analysis.data?.source)
    );
    if (analysis.data?.source === 'local') {
      warn('AI 分析服务不可用，已按设计回退本地启发式（不判失败）');
    }

    // 2. 投稿：作者自设得分点与提示必须被完整保存
    const created = await call('/api/library', {
      method: 'POST',
      body: JSON.stringify({
        title: '[回归测试] 楼道里的钥匙',
        soup_face: FACE,
        answer_key: KEY,
        difficulty: 2,
        tags: [],
        key_points: POINTS,
        hints: HINTS,
      }),
    });
    ok('投稿返回 200', created.status === 200, 'status=' + created.status);
    createdSoupId = created.data?.id || '';
    ok('返回新题 id', Boolean(createdSoupId));
    ok('得分点按作者提交的数量保存', created.data?.key_points_count === POINTS.length,
      'count=' + created.data?.key_points_count);
    ok('提示按作者提交的数量保存', created.data?.hints_count === HINTS.length,
      'count=' + created.data?.hints_count);
    ok('标记为 submitted（非启发式兜底）', created.data?.points_source === 'submitted',
      String(created.data?.points_source));
    if (!createdSoupId) throw new Error('投稿未返回 id，后续步骤无法继续');

    // 3. 关键安全断言：得分点含谜底事实，公开接口绝不能泄露
    const pub = await call('/api/soups/' + encodeURIComponent(createdSoupId));
    ok('公开题目接口返回 200', pub.status === 200, 'status=' + pub.status);
    ok('公开视图不含 key_points', pub.data && !('key_points' in pub.data));
    ok('公开视图不含 answer_key', pub.data && !('answer_key' in pub.data));
    // 线索按提问进度下发：公开视图只给数量，正文一律不下发
    ok('公开视图不含 hints 正文', pub.data && !('hints' in pub.data));
    ok('公开视图只给提示数量', pub.data?.hint_count === HINTS.length,
      'hint_count=' + pub.data?.hint_count);

    // 4. 开局 → 提交答案 → 按点评分
    const game = await call('/api/games', {
      method: 'POST',
      body: JSON.stringify({ soup_id: createdSoupId }),
    });
    ok('开局返回 200 且 status=playing', game.status === 200 && game.data?.status === 'playing',
      JSON.stringify(game.data || {}).slice(0, 120));

    const userAnswer =
      '男子本来就有心脏病，爬楼时突发心梗，掏出钥匙却来不及插进锁孔就倒下了，所以不是被人杀害的。';
    const submit = await call('/api/submit', {
      method: 'POST',
      body: JSON.stringify({ game_id: game.data?.id, user_answer: userAnswer }),
    });
    ok('提交返回 200', submit.status === 200, 'status=' + submit.status);
    const d = submit.data || {};
    ok('返回逐条命中明细', Array.isArray(d.hits) && d.hits.length === POINTS.length,
      'hits=' + JSON.stringify(d.hits || []).slice(0, 160));
    ok('命中明细含权重', d.hits?.every(h => [1, 2, 3].includes(h.weight)) === true);
    ok('好答案至少命中一条核心事实', d.hits?.some(h => h.hit) === true,
      'hits=' + JSON.stringify(d.hits || []).slice(0, 160));
    ok('分数在 0-100', Number.isInteger(d.similarity) && d.similarity >= 0 && d.similarity <= 100,
      'similarity=' + d.similarity);
    ok('标注评分来源', ['ai', 'local'].includes(d.score_source), String(d.score_source));
    ok('明示是否计入成绩', typeof d.counted === 'boolean');
    if (d.score_source === 'local') {
      warn('评分走本地按点比对（上游 AI 不可用），符合降级设计');
    }
  } catch (e) {
    failed++;
    console.log('  ✗ 脚本异常：' + String(e.message || e));
  } finally {
    await cleanup();
  }

  console.log(`\n结果：${passed} 项通过，${failed} 项失败，${warnings.length} 条警告`);
  process.exit(failed > 0 ? 1 : 0);
})();
