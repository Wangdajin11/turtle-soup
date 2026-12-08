import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: '隐私与内容说明 - 海龟汤',
  description: '海龟汤的隐私政策、内容提示与 AI 生成内容说明',
};

/**
 * 隐私与内容说明页。
 * 用途：满足应用分发平台对隐私声明、年龄提示、AI 标识的要求，
 * 也给玩家一个明确的举报入口。
 */
export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-8 py-4">
      <div>
        <h1 className="text-3xl font-bold mb-2">隐私与内容说明</h1>
        <p className="text-sm text-[#9898b0]">最后更新：2026-12-08</p>
      </div>

      <section className="soup-card space-y-3">
        <h2 className="text-xl font-semibold">一、我们收集什么</h2>
        <ul className="text-sm text-[#9898b0] space-y-2 list-disc pl-5">
          <li>
            一个随机生成的匿名标识（Cookie <code className="text-[#c4b5fd]">hsid</code>，httpOnly，有效期
            180 天）。它只用于把对局、成绩和「是否看过答案」记在同一个人名下，不包含任何个人身份信息。
          </li>
          <li>你在游戏里输入的提问与推理答案，用于给出判定与评分，并保存在本站数据库中。</li>
          <li>投稿谜题的标题、汤面、谜底、提示与得分点。</li>
        </ul>
        <p className="text-sm text-[#9898b0]">
          我们不收集手机号、邮箱、真实姓名、位置或设备通讯录；没有第三方统计与广告 SDK。
        </p>
      </section>

      <section className="soup-card space-y-3">
        <h2 className="text-xl font-semibold">二、数据怎么用</h2>
        <ul className="text-sm text-[#9898b0] space-y-2 list-disc pl-5">
          <li>判定提问、计算还原度、生成排行榜。</li>
          <li>防止刷分与滥用（按 IP 的频次限制、同一题只记一次成绩）。</li>
          <li>排查故障与内容复核。除此之外不会向第三方提供你的对局内容。</li>
        </ul>
      </section>

      <section className="soup-card space-y-3">
        <h2 className="text-xl font-semibold">三、AI 生成内容说明</h2>
        <p className="text-sm text-[#9898b0]">
          本站部分谜题由大模型生成，题库与游戏页会用「AI 生成」标签明确标出；AI 主持人的回答仅用于游戏判定，
          不构成任何事实陈述或建议。若你发现生成内容存在错误或不当，请使用题目页底部的「举报本题」。
        </p>
      </section>

      <section className="soup-card space-y-3">
        <h2 className="text-xl font-semibold">四、内容与年龄提示</h2>
        <p className="text-sm text-[#9898b0]">
          本站是文字推理游戏，谜题题材包含悬疑、失踪、意外等情节，可能涉及死亡相关描述，但已尽量避免血腥细节。
          <strong className="text-[#e8e8f0]">建议 16 岁及以上玩家游玩</strong>，未成年人请在监护人陪同下使用。
        </p>
      </section>

      <section className="soup-card space-y-3">
        <h2 className="text-xl font-semibold">五、你的权利</h2>
        <ul className="text-sm text-[#9898b0] space-y-2 list-disc pl-5">
          <li>清除浏览器 Cookie 即可重置匿名标识，此前的成绩将不再与新的标识关联。</li>
          <li>如需删除自己投稿的谜题或对局数据，可通过举报入口留言说明，我们会人工处理。</li>
        </ul>
      </section>

      <section className="soup-card space-y-3">
        <h2 className="text-xl font-semibold">六、内容审核</h2>
        <p className="text-sm text-[#9898b0]">
          用户投稿会先经过关键词初筛：含草稿痕迹或多解表述的投稿直接拒绝，命中高风险词的转人工复核，
          复核通过前不会出现在题库。题目被举报达到阈值后会立即下架并等待复核。
        </p>
      </section>

      <div className="flex gap-4">
        <Link href="/" className="text-[#6366f1] hover:text-[#8b5cf6]">
          返回首页
        </Link>
        <Link href="/library" className="text-[#9898b0] hover:text-[#e8e8f0]">
          题库
        </Link>
      </div>
    </div>
  );
}
