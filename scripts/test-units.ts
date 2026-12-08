/**
 * 纯函数单元测试（不依赖数据库与网络）：
 *   node --experimental-strip-types scripts/test-units.ts
 */
import assert from 'node:assert/strict';
import { cleanDifficulty, cleanTags, cleanText, isLikelyId } from '../lib/validate.ts';
import { rateLimit, rateLimitStats, forceSweep, MAX_BUCKETS } from '../lib/rate-limit.ts';
import { calculateSimilarity, normalizeDMAnswer, DM_FALLBACK } from '../lib/dm-text.ts';
import { localDMAnswer, interpretQuestion, normalizeQuestion } from '../lib/dm-local.ts';
import {
  cleanKeyPoints,
  heuristicKeyPoints,
  scoreByKeyPoints,
  formatKeyPointsForPrompt,
  extractKeywords,
} from '../lib/key-points.ts';
import { singleflight, withAISlot, aiConcurrencyStats } from '../lib/ai-concurrency.ts';

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed++;
    console.log('  ✓ ' + name);
  });
}

const cases: Array<[string, () => void | Promise<void>]> = [
  ['cleanText 截断与去控制字符', () => {
    assert.equal(cleanText('  abc  ', 10), 'abc');
    assert.equal(cleanText('abcdef', 3), 'abc');
    assert.equal(cleanText('a\u0000b', 10), 'ab');
    assert.equal(cleanText(null, 10), '');
    assert.equal(cleanText(123 as any, 10), '');
  }],

  ['cleanDifficulty 只接受 1-3', () => {
    assert.equal(cleanDifficulty('2'), 2);
    assert.equal(cleanDifficulty(3), 3);
    assert.equal(cleanDifficulty(9, 2), 2);
    assert.equal(cleanDifficulty('1); DROP TABLE soups;--', 2), 2);
    assert.equal(cleanDifficulty(undefined, 1), 1);
  }],

  ['cleanTags 去重限长', () => {
    assert.deepEqual(cleanTags(['悬疑', '悬疑', '  ', '推理']), ['悬疑', '推理']);
    assert.equal(cleanTags(Array.from({ length: 10 }, (_, i) => 'tag' + i)).length, 5);
    assert.deepEqual(cleanTags('not-array' as any), []);
  }],

  ['isLikelyId 拦截注入形态', () => {
    assert.equal(isLikelyId('soup-001'), true);
    assert.equal(isLikelyId("1' OR '1'='1"), false);
    assert.equal(isLikelyId(''), false);
    assert.equal(isLikelyId('a'.repeat(65)), false);
  }],

  ['rateLimit 窗口内超限后拒绝', () => {
    const key = 'test:' + Math.random();
    for (let i = 0; i < 3; i++) assert.equal(rateLimit(key, 3, 1000).ok, true);
    const blocked = rateLimit(key, 3, 1000);
    assert.equal(blocked.ok, false);
    assert.ok(blocked.retryAfter >= 1);
  }],

  ['中文相似度：相同答案接近 1', async () => {
    const text = '邻居被凶手反绑双手按在门前当挡箭牌';
    const sim = await calculateSimilarity(text, text);
    assert.ok(sim > 0.99, 'same text should be ~1, got ' + sim);
  }],

  ['中文相似度：无关答案接近 0', async () => {
    const sim = await calculateSimilarity('今天天气不错适合出门散步', '邻居被凶手反绑双手按在门前当挡箭牌');
    assert.ok(sim < 0.15, 'unrelated should be low, got ' + sim);
  }],

  ['中文相似度：部分还原高于无关', async () => {
    const target = '邻居被凶手反绑双手按在门前当挡箭牌，凶手躲在背后逼他敲门';
    const partial = await calculateSimilarity('邻居被凶手绑住了双手', target);
    const unrelated = await calculateSimilarity('这是一段完全无关的文字内容', target);
    assert.ok(partial > unrelated, `${partial} should > ${unrelated}`);
  }],

  // ---- P2：限流按 IP 计数，换 cookie 不能绕过 ----
  ['限流按 IP：伪造不同 hsid 仍累计到同一计数（第 41 次拒绝）', () => {
    // 路由侧 key 形如 chat:${ip}，不含 sid；此处按同一约定模拟 41 次请求
    const ip = '203.0.113.' + Math.floor(Math.random() * 200 + 1);
    const key = `chat:${ip}`;
    for (let i = 0; i < 40; i++) assert.equal(rateLimit(key, 40, 60_000).ok, true);
    const blocked = rateLimit(key, 40, 60_000);
    assert.equal(blocked.ok, false, '第 41 次应被限流');
    assert.ok(blocked.retryAfter >= 1);
  }],

  ['过期桶可被清理且窗口重置', async () => {
    const key = 'expire:' + Math.random();
    assert.equal(rateLimit(key, 1, 20).ok, true);
    assert.equal(rateLimit(key, 1, 20).ok, false);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(rateLimit(key, 1, 20).ok, true, '窗口过期后应重新计数');
    forceSweep();
  }],

  ['伪造大量不同 key 时桶数受硬上限约束（防止内存无限增长）', () => {
    const prefix = 'flood:' + Math.random();
    for (let i = 0; i < MAX_BUCKETS + 300; i++) rateLimit(`${prefix}:${i}`, 1, 60_000);
    const { size } = rateLimitStats();
    assert.ok(size <= MAX_BUCKETS, `桶数 ${size} 超过上限 ${MAX_BUCKETS}`);
  }],

  // ---- P3：DM 归一化 ----
  ['DM 归一化：三种标准答案原样保留（含「是也不是」优先于「不是」）', () => {
    assert.equal(normalizeDMAnswer('是。'), '是。');
    assert.equal(normalizeDMAnswer('不是。'), '不是。');
    assert.equal(normalizeDMAnswer('是也不是。'), '是也不是。');
    assert.equal(normalizeDMAnswer('是也不是'), '是也不是。');
  }],

  ['DM 归一化：部分性问法不被误判为纯否定', () => {
    assert.equal(normalizeDMAnswer('不是。', '他死得不完全对吧？'), '是也不是。');
    assert.equal(normalizeDMAnswer('不是。', '凶手是不是部分是他妻子？'), '是也不是。');
    assert.equal(normalizeDMAnswer('不是', '这件事未必完全是意外吧？'), '是也不是。');
    assert.equal(normalizeDMAnswer('是也不是。', '他死得不完全对吧？'), '是也不是。');
  }],

  ['DM 归一化：常规二值问法不受部分性兜底影响', () => {
    assert.equal(normalizeDMAnswer('不是。', '死者是被人杀死的吗？'), '不是。');
    assert.equal(normalizeDMAnswer('是。', '死者是被人杀死的吗？'), '是。');
    assert.equal(normalizeDMAnswer('不是。'), '不是。');
  }],

  ['DM 归一化：无法判断时回退到引导语', () => {
    assert.equal(normalizeDMAnswer('我不知道该怎么回答'), DM_FALLBACK);
    assert.equal(normalizeDMAnswer(''), DM_FALLBACK);
  }],

  // ---- 本轮修复：提问必有回应 ----
  ['DM 归一化：引导语自身不再被误判为「是也不是。」', () => {
    assert.equal(normalizeDMAnswer(DM_FALLBACK), DM_FALLBACK);
    assert.notEqual(normalizeDMAnswer(DM_FALLBACK), '是也不是。');
  }],

  ['DM 归一化：拒答 / 安全审核 / 夹带解释均视为无效输出', () => {
    assert.equal(normalizeDMAnswer('抱歉，我无法回答这个问题'), DM_FALLBACK);
    assert.equal(normalizeDMAnswer('作为AI我不能回答涉及暴力的内容'), DM_FALLBACK);
    assert.equal(
      normalizeDMAnswer('是。因为谜底里提到他其实早就死了而且现场还有第二个人在场'),
      DM_FALLBACK
    );
    assert.equal(normalizeDMAnswer('是也不是。'), '是也不是。');
  }],

  ['问句规范化与解读：关键词式提问自动补全，开放式问句单独识别', () => {
    assert.equal(normalizeQuestion('有人死了吗？'), normalizeQuestion('有人死了吗'));
    const kw = interpretQuestion('尸体');
    assert.equal(kw.interpreted, true);
    assert.match(kw.text, /这件事和/);
    assert.equal(interpretQuestion('有人死了吗？').interpreted, false);
    assert.equal(interpretQuestion('谜底是什么').openEnded, true);
  }],

  ['本地判定：用户反馈的问题全部得到合法三值回应', () => {
    const face = '一个人死在沙漠里，身边有一个空瓶子。他是怎么死的？';
    const key =
      '这个人乘坐的热气球漏气，正在不断下降。为了减轻重量，他扔掉了所有能扔的东西，包括衣服、食物等，但热气球仍在下降。最后他扔掉了最后一个重物——水瓶，但为时已晚，热气球坠毁，他死于坠机。';
    const valid = new Set(['是。', '不是。', '是也不是。']);
    for (const q of [
      '男子杀人了吗？',
      '有人死了吗？',
      '这件事和「尸体」有关吗？',
      '死者是被人杀死的吗？',
      '现场有尸体吗？',
    ]) {
      const v = localDMAnswer(q, face, key);
      assert.ok(valid.has(v.answer), `${q} -> ${v.answer}`);
    }
    assert.equal(localDMAnswer('有人死了吗？', face, key).answer, '是。');
    assert.equal(localDMAnswer('男子杀人了吗？', face, key).answer, '不是。');
  }],

  ['本地判定：存在凶手但未发生杀人时不误答「是」', () => {
    const face = '一个人在半夜听到敲门声，开门后看了一眼，立刻关上门并报警。';
    const key =
      '这个人通过猫眼看到门外站着一个人，手里拿着刀。敲门声其实是凶手在试探家里是否有人，开门的瞬间发现对方有恶意，所以立刻关门报警。';
    assert.equal(localDMAnswer('男子杀人了吗？', face, key).answer, '不是。');
    assert.equal(localDMAnswer('有人死了吗？', face, key).answer, '不是。');
  }],

  ['本地判定：无法判断时保守返回「是也不是。」且置信度为 low', () => {
    const v = localDMAnswer('这件事和外星人有关吗？', '一个人在房间里。', '他只是睡着了。');
    assert.equal(v.answer, '是也不是。');
    assert.equal(v.confidence, 'low');
  }],

  // ---- 本轮新增：得分点（AI 分析 / 作者自设 / 本地评分） ----
  ['得分点清洗：去重、权重夹取、关键词去重与自动补齐', () => {
    const pts = cleanKeyPoints([
      { text: ' 死者并非被杀害，而是坠机后脱水身亡 ', weight: 9, keywords: ['坠机', '脱水', '坠机'] },
      '死者并非被杀害，而是坠机后脱水身亡',
      { text: '空瓶原本装的是饮用水', weight: 0 },
      { text: '' },
      null,
      42,
    ]);
    assert.equal(pts.length, 2);
    assert.equal(pts[0].weight, 3, '权重 9 应夹到 3');
    assert.deepEqual(pts[0].keywords, ['坠机', '脱水']);
    assert.equal(pts[1].weight, 1, '权重 0 应夹到 1');
    assert.ok(pts[1].keywords.length >= 2, '未填关键词时应自动补齐');
  }],

  ['得分点清洗：数量硬上限，非法输入不抛错', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ text: `关键事实第${i}条`, weight: 2 }));
    assert.equal(cleanKeyPoints(many).length, 8);
    assert.deepEqual(cleanKeyPoints(undefined), []);
    assert.deepEqual(cleanKeyPoints('not-an-array'), []);
  }],

  ['关键词提取：中文事实能抽出可判定的短词', () => {
    const kw = extractKeywords('死者并非被杀害，而是热气球坠毁后脱水身亡');
    assert.ok(kw.length >= 2);
    assert.ok(kw.every(k => k.length >= 2 && k.length <= 4));
  }],

  ['本地按点评分：命中加权、堆无关长文不刷分、明细可解释', () => {
    const points = cleanKeyPoints([
      { text: '死因是热气球坠毁', weight: 3, keywords: ['热气球', '坠毁'] },
      { text: '水瓶被扔掉以减轻重量', weight: 2, keywords: ['水瓶', '减轻'] },
      { text: '他死于脱水而非外伤', weight: 1, keywords: ['脱水', '外伤'] },
    ]);
    const good = scoreByKeyPoints(
      '他乘坐热气球，为了减轻重量扔掉了水瓶，最后坠毁',
      points
    );
    assert.equal(good.hits.length, 3);
    assert.ok(good.similarity >= 80, `好答案应达到成功线，实际 ${good.similarity}`);
    assert.equal(good.hits[0].hit, true);
    assert.equal(good.hits[2].hit, false);

    const bad = scoreByKeyPoints('天气很好阳光明媚'.repeat(30), points);
    assert.ok(bad.similarity <= 20, `无关长文不应刷分，实际 ${bad.similarity}`);
    assert.equal(scoreByKeyPoints('随便写点什么', []).similarity, 0);
  }],

  ['本地启发式：零 AI 调用也能从谜底抽出可用得分点', () => {
    const face = '一个人死在沙漠里，身边有一个空瓶子。';
    const key =
      '他乘坐热气球不断下降，为减重扔掉了衣物和食物。最后扔掉水瓶仍无法阻止坠落。真相是热气球坠毁导致他死亡，并非被人杀害。';
    const pts = heuristicKeyPoints(key, face);
    assert.ok(pts.length >= 2 && pts.length <= 6, `实际条数 ${pts.length}`);
    assert.ok(pts.every(p => p.text.length >= 8 && p.keywords.length >= 1));
    assert.ok(pts.some(p => /坠毁|杀害/.test(p.text)));
    assert.match(formatKeyPointsForPrompt(pts), /权重/);
    assert.match(formatKeyPointsForPrompt([]), /暂无结构化得分点/);
  }],

  // ---- 本轮新增：高并发下的 AI 调度（不降低提问自由度） ----
  ['singleflight：同一 key 并发只执行一次，不同 key 互不干扰', async () => {
    let calls = 0;
    const fn = () =>
      new Promise<number>(resolve => setTimeout(() => resolve(++calls), 15));
    const results = await Promise.all([
      singleflight('same', fn),
      singleflight('same', fn),
      singleflight('same', fn),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(results, [1, 1, 1]);
    await singleflight('other', fn);
    assert.equal(calls, 2);
  }],

  ['AI 信号量：在途不超过上限，排队超时抛 AIBusyError', async () => {
    const max = aiConcurrencyStats().maxConcurrency;
    let active = 0;
    let peak = 0;
    const slow = () => new Promise<void>(resolve => setTimeout(resolve, 120));
    const task = async () => {
      active++;
      peak = Math.max(peak, active);
      await slow();
      active--;
    };
    const results = await Promise.all(
      Array.from({ length: max + 1 }, (_, i) =>
        withAISlot(task, i === max ? 20 : 2_000)
          .then(() => 'ok')
          .catch((e: Error) => e.name)
      )
    );
    assert.ok(peak <= max, `峰值 ${peak} 超过上限 ${max}`);
    assert.equal(results[max], 'AIBusyError');
    assert.equal(results.slice(0, max).every(r => r === 'ok'), true);
    assert.equal(active, 0);
  }],
];

for (const [name, fn] of cases) {
  try {
    await check(name, fn);
  } catch (err) {
    console.error('  ✗ ' + name);
    console.error(err);
    process.exit(1);
  }
}

console.log(`\n全部通过：${passed} 项`);
