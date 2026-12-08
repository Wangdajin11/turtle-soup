/**
 * 得分点（Key Facts）纯函数层。
 *
 * 设计目标：
 *  1. 同一份数据同时服务「AI 分析」「玩家手动设置」「评分」「DM 判断」，避免各写一套；
 *  2. 不依赖 next/server、数据库或网络，可被 Node 直接单测（免费、无副作用）；
 *  3. 上游 AI 不可用时，仍能按得分点给出可解释的本地评分，而不是退化成弱字符串相似度。
 *
 * 安全边界：得分点包含谜底事实，属于服务端机密。getPublicSoup / 列表接口一律不得返回。
 */

export type KeyPoint = {
  /** 一条关键事实，例如「死者并非被杀害，而是热气球坠落后脱水身亡」 */
  text: string;
  /** 权重 1（细节）/ 2（关键因果）/ 3（核心真相、死因或手法） */
  weight: number;
  /** 判定玩家是否命中该事实的关键词，由 AI 或启发式生成 */
  keywords: string[];
};

export type PointHit = {
  text: string;
  weight: number;
  hit: boolean;
  matched: string[];
};

export const MAX_KEY_POINTS = 8;
export const KEY_POINT_TEXT_MAX = 120;
export const KEYWORD_MAX = 6;

/** 去控制字符、去首尾空白、限长（与 lib/validate.ts#cleanText 行为一致，此处内联保持模块自包含） */
function wash(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

/** 中文虚词/过渡词：切词时用，避免把「的时候」「其实是」当成判定关键词 */
const STOP_SPLIT =
  /的|了|是|在|和|与|被|把|而|并|于是|因为|所以|但|却|就|都|也|还|其实|只是|不是|没有|这个|那个|一个|一下|之后|后来|事情|时候|于是|便|又|才|已|将|让|使|对|从|向|给|用|以|及|或|等|中|上|下|里|外|时|后|前|着|过|地|得/g;

/** 只保留中文、字母、数字，便于二元组比对 */
function normalize(text: string): string {
  return (text || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').toLowerCase();
}

function bigrams(text: string): string[] {
  const s = normalize(text);
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/**
 * 从一段中文里提取 2 字判定关键词。
 * 启发式，不追求语言学正确，只要求「能稳定出现在复述同一事实的玩家答案里」。
 */
export function extractKeywords(text: string, max = 4): string[] {
  const raw = wash(text, 400);
  if (!raw) return [];
  const chunks = raw
    .split(/[^\u4e00-\u9fa5A-Za-z0-9]+/)
    .flatMap(part => part.split(STOP_SPLIT))
    .map(s => normalize(s))
    .filter(s => s.length >= 2);

  const found: string[] = [];
  for (const chunk of chunks) {
    // 长词块取前 2 字与末 2 字（中文事实通常落在这两处）
    const head = chunk.slice(0, 2);
    const tail = chunk.length >= 4 ? chunk.slice(-2) : '';
    for (const k of [head, tail]) {
      if (k.length >= 2 && !found.includes(k)) found.push(k);
      if (found.length >= max) return found;
    }
  }
  // 词块不足时，用二元组补齐，保证任何得分点都有可判定的关键词
  if (found.length < 2) {
    for (const g of bigrams(raw)) {
      if (!found.includes(g)) found.push(g);
      if (found.length >= Math.min(max, 3)) break;
    }
  }
  return found.slice(0, max);
}

/** 清洗外部输入（AI 输出或玩家表单），产出统一结构。非法项直接丢弃。 */
export function cleanKeyPoints(raw: unknown, maxCount = MAX_KEY_POINTS): KeyPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: KeyPoint[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (out.length >= Math.min(maxCount, MAX_KEY_POINTS)) break;
    const source =
      typeof item === 'string'
        ? { text: item }
        : item && typeof item === 'object'
          ? (item as Record<string, unknown>)
          : null;
    if (!source) continue;

    const text = wash(source.text, KEY_POINT_TEXT_MAX);
    if (text.length < 2 || seen.has(text)) continue;

    const n = Number(source.weight);
    const weight = Number.isFinite(n) ? Math.min(3, Math.max(1, Math.round(n))) : 2;

    const keywords: string[] = [];
    if (Array.isArray(source.keywords)) {
      for (const k of source.keywords) {
        const kw = wash(k, 20);
        if (kw.length >= 2 && !keywords.includes(kw)) keywords.push(kw);
        if (keywords.length >= KEYWORD_MAX) break;
      }
    }
    // 玩家只填了文字时，也要能用于本地评分
    if (!keywords.length) keywords.push(...extractKeywords(text));

    seen.add(text);
    out.push({ text, weight, keywords });
  }
  return out;
}

/** b 中覆盖了 a 的多少二元组，用于「同义复述」场景的兜底判定 */
function bigramCoverage(a: string, b: string): number {
  const grams = bigrams(a);
  if (!grams.length) return 0;
  const target = normalize(b);
  let hit = 0;
  for (const g of new Set(grams)) if (target.includes(g)) hit++;
  return hit / new Set(grams).size;
}

/** 单条得分点是否被玩家答案命中 */
export function matchKeyPoint(userAnswer: string, point: KeyPoint): PointHit {
  const target = normalize(userAnswer);
  const keywords = point.keywords.length ? point.keywords : extractKeywords(point.text);
  const matched = keywords.filter(k => k.length >= 2 && target.includes(normalize(k)));
  const ratio = keywords.length ? matched.length / keywords.length : 0;
  const coverage = bigramCoverage(point.text, target);

  // 「至少 1 个关键词且覆盖过半」或「整句二元组覆盖 45% 以上」视为命中。
  // 两个条件取或，兼顾玩家换词复述与关键词质量不高两种情况。
  const hit = (matched.length >= 1 && ratio >= 0.5) || coverage >= 0.45;
  return { text: point.text, weight: point.weight, hit, matched };
}

/**
 * 本地按得分点加权评分（AI 不可用时的主兜底）。
 * 相比旧的整段二元组相似度，这里「命中哪些事实」可解释、可展示，且不会被堆字刷分。
 */
export function scoreByKeyPoints(
  userAnswer: string,
  points: KeyPoint[]
): { similarity: number; hits: PointHit[] } {
  const valid = cleanKeyPoints(points);
  if (!valid.length) return { similarity: 0, hits: [] };

  const hits = valid.map(p => matchKeyPoint(userAnswer, p));
  const total = valid.reduce((sum, p) => sum + p.weight, 0);
  const gained = hits.reduce((sum, h) => sum + (h.hit ? h.weight : 0), 0);
  return { similarity: total ? Math.round((gained / total) * 100) : 0, hits };
}

/**
 * 纯本地、零 AI 调用的得分点提取：按句拆分谜底，挑信息量最高的若干句。
 * 用途：① 存量题库批量回填；② AI 分析接口在 429 时的保底结果。
 * 质量不如 LLM，但保证「每道题都有可用得分点」，且完全免费、不受配额影响。
 */
export function heuristicKeyPoints(answerKey: string, soupFace = '', max = 6): KeyPoint[] {
  const sentences = wash(answerKey, 3000)
    .split(/[。！？!?；;\n]+/)
    .map(s => s.trim())
    .filter(s => s.length >= 8 && s.length <= KEY_POINT_TEXT_MAX);

  const causeRe = /因为|于是|原来|其实|真相|并非|不是|而是|导致|为了|故意|假装|才发现|结果|所以|却|误以为|实际|真正|目的|动机|隐瞒/;
  const faceNorm = normalize(soupFace);
  const scored = sentences.map((s, index) => {
    let score = Math.min(s.length, 60) / 10;
    if (causeRe.test(s)) score += 4;
    if (/死|杀|凶|意外|坠|溺|毒|失踪|身份|丈夫|妻子|邻居|孩子|镜子|门|信|瓶|水/.test(s)) score += 2;
    // 汤面里已经明说的事实不构成「推理得分点」，降权排除
    if (faceNorm && bigramCoverage(s, faceNorm) > 0.8) score -= 6;
    // 越靠后的句子越接近真相揭晓，轻微加权
    score += (index / Math.max(sentences.length, 1)) * 1.5;
    return { text: s, score };
  });

  const picked = scored.sort((a, b) => b.score - a.score).slice(0, max);
  // 恢复原文顺序，便于作者阅读与编辑
  const order = new Map(sentences.map((s, i) => [s, i]));
  picked.sort((a, b) => (order.get(a.text) ?? 0) - (order.get(b.text) ?? 0));

  // 质量不如 LLM，权重只是初始建议，作者在发布页可逐条调整。
  return picked.map((p, i) => ({
    text: p.text,
    weight: i === 0 ? 3 : p.score >= 8 ? 2 : 1,
    keywords: extractKeywords(p.text),
  }));
}

/** 把得分点压成给 DM / 评分模型看的结构化事实清单（服务端内部使用） */
export function formatKeyPointsForPrompt(points: KeyPoint[], max = MAX_KEY_POINTS): string {
  const valid = cleanKeyPoints(points, max);
  if (!valid.length) return '（本题暂无结构化得分点，请依据谜底判断）';
  return valid
    .map((p, i) => `${i + 1}. [权重${p.weight}] ${p.text}（判定词：${p.keywords.join('、')}）`)
    .join('\n');
}
