/**
 * UGC 内容初筛（第一道闸，不替代人工复核）。
 *
 * 目标不是做完整的内容安全系统，而是把「明显不该公开」的投稿挡在题库之外：
 *  - 硬拒绝：AI 草稿痕迹、多解表述（这类投稿本身不可玩）；
 *  - 转待审：涉政、色情、赌博、毒品、自杀教学等高风险词。
 *
 * 命中 pending 的题不会出现在题库与游戏页，需人工复核后把 status 改回 approved。
 * 复核方式：`UPDATE soups SET status='approved' WHERE id='...'`，或写脚本调用 setSoupStatus。
 */

/** 投稿本身就是半成品：直接拒绝，不让它进库 */
const DRAFT_MARKERS = [
  '另一种解释',
  '另一种解法',
  '最终采用',
  '修正为',
  '更简单',
  '但这不是重点',
  '正确答案：',
  '等等，这不对',
  '误导层',
  '注：',
];

/** 高风险内容：不直接拒绝（可能有正常语境），转人工复核 */
const RISK_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: '色情', re: /色情|裸照|性行为|约炮|嫖娼|淫秽/ },
  { label: '赌博', re: /赌博|赌场|下注|博彩|六合彩/ },
  { label: '毒品', re: /毒品|冰毒|海洛因|大麻|制毒|吸毒/ },
  { label: '自杀教学', re: /自杀方法|怎么自杀|无痛死亡|安乐死方法|烧炭步骤/ },
  { label: '涉政', re: /颠覆|政变|游行示威|邪教|法轮/ },
  { label: '暴恐', re: /爆炸物|制作炸弹|枪支改装|恐怖袭击/ },
  { label: '未成年人', re: /幼女|未成年.*性|儿童.*裸/ },
];

export type ScreenResult =
  | { action: 'approve' }
  | { action: 'reject'; reason: string }
  | { action: 'review'; reason: string };

export function screenSoup(input: { title: string; soupFace: string; answerKey: string }): ScreenResult {
  const answer = input.answerKey || '';
  const all = `${input.title}\n${input.soupFace}\n${answer}`;

  const draft = DRAFT_MARKERS.filter(m => answer.includes(m));
  if (draft.length) {
    return {
      action: 'reject',
      reason: `谜底里出现「${draft[0]}」这类草稿/多解表述，请改成一段完整的真相后再发布`,
    };
  }

  const risk = RISK_PATTERNS.find(p => p.re.test(all));
  if (risk) {
    return { action: 'review', reason: `内容涉及「${risk.label}」，已转人工复核` };
  }

  return { action: 'approve' };
}
