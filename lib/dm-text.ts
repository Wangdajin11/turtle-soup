/**
 * DM 文本纯函数层：零 I/O、零外部依赖，可被 `node --experimental-strip-types` 直接单测。
 *
 * 刻意与 lib/ai.ts（OpenAI SDK / 服务商配置 / 网络调用）分离：
 * 纯函数测试不应连带加载运行时配置与 JSON，避免 ESM 模块解析把免费单测拖垮。
 */

/**
 * 引导文案刻意不写「是也不是」四字连写：
 * 历史上归一化规则会把它误判成一个有效的「是也不是。」答案。
 */
export const DM_FALLBACK = '请把问题换成能用「是」「不是」或「部分成立」回答的是非问句。';

/** 模型拒答 / 安全审核 / 跑题长文：一律视为无效输出，不能冒充 DM 答案 */
const INVALID_OUTPUT_RE =
  /抱歉|无法回答|不能回答|不能提供|作为(一个)?(AI|人工智能|语言模型)|我无法|敏感|违规|不提供|sorry|cannot|as an ai/i;

/** 问法中带有「部分成立 / 不完全」语义的措辞 */
const PARTIAL_QUESTION_RE = /不完全|部分|一半|算不算|未必|既.{0,8}又|并不完全|不是完全/;
/** 模型只回了纯粹否定、没有任何补充说明 */
const NEGATIVE_ONLY_RE = /^(不是|否|不对|不是的|no)[。.！!，,\s]*$/i;

/**
 * 把 DM 原始输出归一化到「是。/不是。/是也不是。」三种答案。
 *
 * 判定顺序不可调换：「是也不是」本身含「不是」，必须先匹配，否则会被误判为否定。
 * 无效输出（空串、拒答、安全审核话术、超长解释）一律返回 DM_FALLBACK 作为「不可信」信号，
 * 由 generateDMResponse 抛错切换到本地判定器，绝不把拒答文本包装成一句 DM 答案。
 * 第二条的 question 兜底是保守启发式：仅当问法明显含部分性语义、且模型只回了纯否定时，
 * 才纠正为「是也不是。」（例如「他死得不完全对吧？」）。常规二值问法不受影响。
 */
export function normalizeDMAnswer(raw: string, question = ''): string {
  const text = (raw || '').trim();

  // 0) 无效输出优先拦截，避免「不是 / 是」被从长解释里瞎匹配出来
  if (!text || text === DM_FALLBACK || /^请(换|把)/.test(text)) return DM_FALLBACK;
  if (INVALID_OUTPUT_RE.test(text)) return DM_FALLBACK;
  // DM 只允许输出三值答案本身。超过 12 字基本都是解释/跑题，
  // 只有以「是也不是」开头的部分性回答予以保留，其余交给本地判定器代答。
  const exactAnswer =
    /^(是也不是|既是也不是|不是|否|不对|是|对|是的|yes|no)[。.！!，,\s]*$/i.test(text);
  if (text.length > 12 && !/^是也不是/.test(text) && !exactAnswer) return DM_FALLBACK;

  // 1) 模型已明确输出「是也不是」或其同义表达
  if (/是也不是|既是也不是|部分正确|不完全正确|部分是部分不是|视角度|不完全|部分是/.test(text)) {
    return '是也不是。';
  }
  // 2) 部分性问法 + 纯否定 → 纠正为「是也不是。」
  if (question && PARTIAL_QUESTION_RE.test(question) && NEGATIVE_ONLY_RE.test(text)) {
    return '是也不是。';
  }
  // 3) 常规二值归一化
  if (text.includes('不是') || NEGATIVE_ONLY_RE.test(text)) return '不是。';
  if (text.includes('是') || /^(对|是的|是|yes)[。.！!，,\s]*$/i.test(text)) return '是。';
  return DM_FALLBACK;
}

/** 中文没有空格，按空格切分会退化成单 token，这里用二元组集合做相似度 */
function bigrams(text: string): Set<string> {
  const clean = text.replace(/\s+/g, '').toLowerCase();
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) set.add(clean.slice(i, i + 2));
  if (clean.length === 1) set.add(clean);
  return set;
}

/** 关键词相似度（作为评分兜底，不依赖外部服务） */
export async function calculateSimilarity(userAnswer: string, targetAnswer: string): Promise<number> {
  const a = bigrams(userAnswer);
  const b = bigrams(targetAnswer);
  if (!a.size || !b.size) return 0;

  let inter = 0;
  for (const g of a) if (b.has(g)) inter++;
  // 用调和平均，避免长答案靠堆字刷分
  const precision = inter / a.size;
  const recall = inter / b.size;
  if (precision + recall === 0) return 0;
  return Math.min((2 * precision * recall) / (precision + recall), 1);
}

export async function checkExactMatch(userAnswer: string, targetAnswer: string): Promise<boolean> {
  const similarity = await calculateSimilarity(userAnswer, targetAnswer);
  return similarity >= 0.95;
}
