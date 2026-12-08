/**
 * 本地 DM 判定器（纯函数，零外部依赖、零费用）。
 *
 * 用途：Agnes AI 上游 429（RPM / 免费额度）、超时或返回拒答时，
 * 仍能给玩家一个明确回应，避免出现「提问后没有任何反应」。
 *
 * 设计原则：
 * 1. 只在「谜底中出现明确事实」时给高置信度的「是。」；
 *    只在「谜底完全没有该事实且该概念可证伪」时给中置信度的「不是。」。
 * 2. 其余一律保守返回「是也不是。」（表示无法简单判定），绝不瞎猜误导玩家。
 * 3. 所有降级回答都会在响应里带 degraded + note，前端明示「本地代答」，
 *    玩家清楚这不是 AI 主持人的正式判定。
 */

export type DMAnswer = '是。' | '不是。' | '是也不是。';

export interface LocalVerdict {
  answer: DMAnswer;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

/** 无法用「是 / 不是 / 是也不是」回答的开放式问句 */
const OPEN_ENDED_RE =
  /谜底|答案|告诉我|剧透|解释一下|为什么|为何|怎么回事|什么原因|怎么死|如何|讲讲|说说|什么情况|什么关系|整个过程|到底发生/;

/** 常规疑问标记，用于区分「关键词式提问」和完整问句 */
const INTERROGATIVE_RE =
  /[?？]|吗|呢|吧|么|是否|有没有|是不是|难道|究竟|到底|什么|怎么|怎样|如何|谁|哪|几/;

interface Concept {
  label: string;
  /** 问题中命中该概念 */
  ask: RegExp;
  /** 谜底中出现 → 事实成立（只放「直接表示事实发生」的词，不放大而化之的关联词） */
  truth: RegExp;
  /** truth 未命中时是否可判「不是。」：仅对谜底若发生必然写明的概念为 true */
  absenceIsNo: boolean;
}

/**
 * 概念组按 specificity 从高到低排列，命中第一个即作为本轮判定主题。
 * 例如「男子杀人了吗？」应命中「他杀/致死行为」，而不是宽泛的「有人死亡」。
 */
const CONCEPTS: Concept[] = [
  {
    label: '自杀',
    ask: /自杀|自尽|轻生|自我了断|自己了结/,
    truth: /自杀|自尽|轻生|自我了断/,
    absenceIsNo: true,
  },
  {
    label: '他杀 / 致死行为',
    // 注意：只认「杀人/杀害」等致死动作；「凶手」「刀」仅表示存在威胁，不等于杀了人
    ask: /杀人|凶手|他杀|谋杀|害死|加害|被人杀|杀害|下毒|毒死|刺死|勒死|掐死|复仇|报复/,
    truth: /杀害|谋杀|杀死|害死|被杀|刺死|勒死|掐死|毒死|推下|捅死|砍死|闷死|遇害|杀了|行凶得手/,
    absenceIsNo: true,
  },
  {
    label: '意外 / 事故',
    ask: /意外|事故|不小心|失手|偶然|巧合|坠机|坠落|故障|漏气|失足/,
    truth: /意外|事故|坠机|坠毁|失足|滑倒|误|巧合|漏气|故障|坠落/,
    absenceIsNo: false,
  },
  {
    label: '鬼魂 / 超自然',
    ask: /鬼|灵魂|幽灵|幻觉|做梦|梦|灵异|超自然|还魂|复生/,
    truth: /鬼魂|鬼|灵魂|幽灵|幻觉|梦里|做梦|已经死了|生前/,
    absenceIsNo: false,
  },
  {
    label: '报警 / 警察',
    ask: /报警|警察|警方|报案|叫了警察/,
    truth: /报警|警察|警方|报案/,
    absenceIsNo: true,
  },
  {
    label: '不止一人 / 同伙',
    ask: /两个人|两人|同伙|共犯|还有别人|不止一个|第三者|另一个人|有人帮|一伙/,
    truth: /两个人|两人|同伙|共犯|另一个人|还有一人|第三者|一伙|共犯/,
    absenceIsNo: false,
  },
  {
    label: '凶器 / 工具',
    ask: /刀|枪|凶器|绳子|绳索|毒药|棍|武器|空瓶|瓶子/,
    truth: /刀|枪|凶器|绳索|绳子|毒药|棍|武器|瓶/,
    absenceIsNo: false,
  },
  {
    label: '有人死亡',
    // 放在较后：若问题同时涉及更具体的概念（如「杀人」），由上面的组处理
    ask: /死|亡|尸体|遇害|被害|丧命|断气|没命|活不成|遗体/,
    truth:
      /死|亡|尸体|遇害|被害|丧生|身亡|坠毁|溺|窒息|烧死|饿死|脱水|断气|遗体|没了气息/,
    absenceIsNo: true,
  },
];

/** 规范化问题：去标点、空白、尾部语气词，用于缓存键与匹配 */
export function normalizeQuestion(q: string): string {
  return (q || '')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase()
    .replace(/[吗呢吧啊呀嘛]+$/g, '');
}

/**
 * 问句解读：
 * - 开放式问句（问谜底/为什么）→ openEnded，交给上层提示玩家改问，不消耗次数。
 * - 关键词式提问（如「尸体」「沙漠」）→ 自动补全成「这件事和「X」有关吗？」，
 *   避免玩家只发一个词却收到「请换个问法」这种近似无回应的体验。
 */
export function interpretQuestion(raw: string): {
  text: string;
  interpreted: boolean;
  openEnded: boolean;
} {
  const q = (raw || '').trim();
  if (OPEN_ENDED_RE.test(q)) return { text: q, interpreted: false, openEnded: true };
  const isShortPhrase =
    !INTERROGATIVE_RE.test(q) &&
    q.length <= 8 &&
    /^[\u4e00-\u9fa5A-Za-z0-9]+$/.test(q);
  if (isShortPhrase) {
    return { text: `这件事和「${q}」有关吗？`, interpreted: true, openEnded: false };
  }
  return { text: q, interpreted: false, openEnded: false };
}

/** 去掉疑问词与功能词，抽出可用于与谜底比对的实词片段 */
function keywords(q: string): string[] {
  const stripped = q
    .replace(
      /请问|是不是|有没有|是否|难道|到底|究竟|这件事|和|与|跟|有关|相关|现场|发生|事情|一下|什么|怎么|怎样|为何|如何|这个|那个|其中|里面|的时候|吗|呢|吧|啊|呀|嘛|了|的|地|得|是|有|不|也|或|这|那|人|事|里|中|上|下|把|被|给|让|吗/g,
      ' '
    );
  return stripped
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && t.length <= 6);
}

/** 明确的否定式问法（「没有人死吗？」），用于反转肯定/否定结论 */
function isNegativeQuestion(q: string): boolean {
  return /(没有|没|并非|不是|无|不存在|不曾|未曾)[^，。？?]{0,10}(吗|吧|？|\?)?$/.test(q) ||
    /^((没有|没|并非|不是|不存在)[^，。？?]{0,12})[？?]?$/.test(q);
}

function flip(answer: DMAnswer): DMAnswer {
  if (answer === '是。') return '不是。';
  if (answer === '不是。') return '是。';
  return answer;
}

/**
 * 本地三值判定。answerKey 是服务端从库里取出的谜底，绝不来自客户端。
 */
export function localDMAnswer(
  question: string,
  soupFace: string,
  answerKey: string
): LocalVerdict {
  const q = normalizeQuestion(question);
  const face = soupFace || '';
  const key = answerKey || '';
  const negative = isNegativeQuestion(q);

  for (const c of CONCEPTS) {
    if (!c.ask.test(q)) continue;
    if (c.truth.test(key)) {
      const verdict: LocalVerdict = {
        answer: '是。',
        confidence: 'high',
        reason: `谜底中明确出现「${c.label}」相关事实`,
      };
      return negative
        ? { ...verdict, answer: flip(verdict.answer), confidence: 'medium' }
        : verdict;
    }
    if (c.absenceIsNo) {
      const verdict: LocalVerdict = {
        answer: '不是。',
        confidence: 'medium',
        reason: `谜底中未出现「${c.label}」相关事实`,
      };
      return negative
        ? { ...verdict, answer: flip(verdict.answer), confidence: 'medium' }
        : verdict;
    }
    return {
      answer: '是也不是。',
      confidence: 'low',
      reason: `本地规则无法确认「${c.label}」，暂按「部分成立」处理`,
    };
  }

  // 无概念命中：退回到实词比对，只给「是」或保守的「是也不是」
  const kws = keywords(q);
  const inKey = kws.find(k => key.includes(k));
  if (inKey) {
    const verdict: LocalVerdict = {
      answer: '是。',
      confidence: 'medium',
      reason: `谜底提到「${inKey}」`,
    };
    return negative
      ? { ...verdict, answer: flip(verdict.answer), confidence: 'medium' }
      : verdict;
  }
  const inFace = kws.find(k => face.includes(k));
  if (inFace) {
    return {
      answer: '是也不是。',
      confidence: 'low',
      reason: `「${inFace}」只出现在汤面，谜底未确认`,
    };
  }
  return {
    answer: '是也不是。',
    confidence: 'low',
    reason: '本地规则无法判断，请换个更具体的是/否问法',
  };
}
