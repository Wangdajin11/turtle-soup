'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const LIMITS = { title: 40, face: 2000, answer: 3000 };
const MAX_POINTS = 8;
const MAX_HINTS = 7;

/** 编辑态：keywords 用逗号分隔的字符串，提交时再拆成数组 */
type EditablePoint = { text: string; weight: number; keywords: string };

type AnalysisResponse = {
  points?: Array<{ text: string; weight: number; keywords: string[] }>;
  hints?: string[];
  source?: 'ai' | 'local';
  notice?: string;
  error?: string;
};

function toEditable(points: AnalysisResponse['points']): EditablePoint[] {
  return (points || []).slice(0, MAX_POINTS).map(p => ({
    text: p.text || '',
    weight: [1, 2, 3].includes(Number(p.weight)) ? Number(p.weight) : 2,
    keywords: Array.isArray(p.keywords) ? p.keywords.join('、') : '',
  }));
}

export default function CreatePage() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [soupFace, setSoupFace] = useState('');
  const [answerKey, setAnswerKey] = useState('');
  const [difficulty, setDifficulty] = useState(1);
  const [points, setPoints] = useState<EditablePoint[]>([]);
  const [hints, setHints] = useState<string[]>([]);
  const [analysisSource, setAnalysisSource] = useState<'ai' | 'local' | ''>('');
  const [notice, setNotice] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submitNotice, setSubmitNotice] = useState('');

  const updatePoint = (index: number, patch: Partial<EditablePoint>) => {
    setPoints(prev => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const handleAnalyze = async () => {
    setError('');
    setNotice('');
    if (soupFace.trim().length < 20 || answerKey.trim().length < 20) {
      setError('请先把汤面和谜底写完整（各至少 20 字），AI 才能分析得分点');
      return;
    }
    setAnalyzing(true);
    try {
      const res = await fetch('/api/key-points', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          soup_face: soupFace.trim(),
          answer_key: answerKey.trim(),
          difficulty,
        }),
      });
      const data: AnalysisResponse = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || '分析失败，请稍后重试，也可以手动添加得分点');
        return;
      }
      setPoints(toEditable(data.points));
      setHints((data.hints || []).slice(0, MAX_HINTS));
      setAnalysisSource(data.source || 'ai');
      setNotice(data.notice || '分析完成，请逐条核对');
    } catch {
      setError('网络异常，分析未完成，可手动添加得分点');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitNotice('');

    if (!title.trim() || !soupFace.trim() || !answerKey.trim()) {
      setError('请填写标题、汤面和谜底');
      return;
    }
    if (soupFace.trim().length < 20) {
      setError('汤面至少 20 个字，否则玩家无从推理');
      return;
    }
    if (answerKey.trim().length < 20) {
      setError('谜底至少 20 个字，请把真相讲清楚');
      return;
    }

    const cleanPoints = points
      .map(p => ({
        text: p.text.trim().slice(0, 120),
        weight: p.weight,
        keywords: p.keywords
          .split(/[,，、\s]+/)
          .map(k => k.trim())
          .filter(Boolean)
          .slice(0, 6),
      }))
      .filter(p => p.text.length >= 2);

    setLoading(true);
    try {
      const res = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          soup_face: soupFace.trim(),
          answer_key: answerKey.trim(),
          difficulty,
          tags: [],
          key_points: cleanPoints,
          hints: hints.map(h => h.trim()).filter(Boolean).slice(0, MAX_HINTS),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.id) {
        // 命中高风险词：先转人工复核，不直接进题库，也不跳转到游戏页
        if (data.pending) {
          setSubmitNotice(data.notice || '谜题已提交，需人工复核后才会出现在题库中');
          return;
        }
        router.push(`/guess/${data.id}`);
        return;
      }
      setError(data.error || '发布失败，请稍后重试');
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  const hintCount = difficulty === 1 ? 3 : difficulty === 2 ? 5 : 7;

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-3xl font-bold mb-2">发布谜题</h1>
      <p className="text-sm text-[#9898b0] mb-8">
        写下汤面与谜底后，用「得分点」定义玩家必须推理出的关键事实。评分会按命中哪些得分点计算，作者可完全掌控难度。
      </p>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-sm font-medium mb-2">标题</label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="给谜题起个名字..."
              className="input-field"
              maxLength={LIMITS.title}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">难度</label>
            <div className="flex gap-3">
              {[1, 2, 3].map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDifficulty(d)}
                  className={`px-4 py-2 rounded-lg border ${
                    difficulty === d
                      ? 'border-[#6366f1] bg-[#6366f1]/20 text-[#8b8cf8]'
                      : 'border-[#232332] text-[#9898b0]'
                  }`}
                >
                  {d === 1 ? '简单' : d === 2 ? '中等' : '困难'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">
            汤面（谜题）<span className="text-xs text-[#9898b0] ml-2">{soupFace.length}/{LIMITS.face}</span>
          </label>
          <textarea
            value={soupFace}
            onChange={e => setSoupFace(e.target.value)}
            placeholder="写出引人入胜的情境，只描述现象，不点破真相…"
            className="input-field min-h-[150px] resize-y"
            maxLength={LIMITS.face}
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">
            谜底（答案）<span className="text-xs text-[#9898b0] ml-2">{answerKey.length}/{LIMITS.answer}</span>
          </label>
          <textarea
            value={answerKey}
            onChange={e => setAnswerKey(e.target.value)}
            placeholder="写出完整的真相解释，逐一对应汤面中的疑点…"
            className="input-field min-h-[150px] resize-y"
            maxLength={LIMITS.answer}
            required
          />
        </div>

        {/* ------------------------------ 得分点 ------------------------------ */}
        <section className="rounded-xl border border-[#232332] bg-[#141420]/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="text-lg font-semibold">得分点（评分依据）</h2>
              <p className="text-xs text-[#9898b0] mt-1">
                每条是一个「玩家必须推理出来」的关键事实。权重 3 = 核心真相，2 = 关键因果，1 = 细节。
                这些内容不会展示给挑战者。
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={analyzing}
                className="px-3 py-2 rounded-lg border border-[#6366f1] text-[#8b8cf8] text-sm hover:bg-[#6366f1]/10 disabled:opacity-50"
              >
                {analyzing ? '分析中...' : 'AI 智能分析'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setPoints(prev =>
                    prev.length >= MAX_POINTS
                      ? prev
                      : [...prev, { text: '', weight: 2, keywords: '' }]
                  )
                }
                disabled={points.length >= MAX_POINTS}
                className="px-3 py-2 rounded-lg border border-[#232332] text-[#9898b0] text-sm hover:text-[#e8e8f0] disabled:opacity-40"
              >
                手动添加
              </button>
            </div>
          </div>

          {analysisSource && (
            <p className="text-xs mb-3 text-[#a1a1b5]">
              来源：{analysisSource === 'ai' ? 'AI 分析' : '本地规则建议'} · {notice}
            </p>
          )}

          {points.length === 0 ? (
            <p className="text-sm text-[#9898b0] py-4 text-center border border-dashed border-[#2a2a3a] rounded-lg">
              还没有得分点。点「AI 智能分析」自动生成，或「手动添加」自己写；留空则由系统按谜底生成建议。
            </p>
          ) : (
            <div className="space-y-3">
              {points.map((p, i) => (
                <div key={i} className="rounded-lg border border-[#2a2a3a] bg-[#101018] p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-[#8b8cf8]">得分点 {i + 1}</span>
                    <div className="flex items-center gap-3">
                      <label className="text-xs text-[#9898b0]">
                        权重
                        <select
                          value={p.weight}
                          onChange={e => updatePoint(i, { weight: Number(e.target.value) })}
                          className="ml-2 bg-[#1c1c28] border border-[#2a2a3a] rounded px-2 py-1 text-[#e8e8f0]"
                        >
                          <option value={3}>3 核心</option>
                          <option value={2}>2 关键</option>
                          <option value={1}>1 细节</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => setPoints(prev => prev.filter((_, idx) => idx !== i))}
                        className="text-xs text-[#ef4444] hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={p.text}
                    onChange={e => updatePoint(i, { text: e.target.value })}
                    placeholder="例如：死者并非被杀害，而是坠落后脱水身亡"
                    className="input-field mb-2"
                    maxLength={120}
                  />
                  <input
                    type="text"
                    value={p.keywords}
                    onChange={e => updatePoint(i, { keywords: e.target.value })}
                    placeholder="判定关键词，用顿号或逗号分隔，例如：坠落、脱水"
                    className="input-field text-sm"
                    maxLength={120}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ------------------------------- 提示 ------------------------------- */}
        <section className="rounded-xl border border-[#232332] bg-[#141420]/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="text-lg font-semibold">推理提示</h2>
              <p className="text-xs text-[#9898b0] mt-1">
                难度 {difficulty} 建议 {hintCount} 条。提示给方向但不剧透，AI 分析时会自动生成，可随时修改。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setHints(prev => (prev.length >= MAX_HINTS ? prev : [...prev, '']))
              }
              disabled={hints.length >= MAX_HINTS}
              className="px-3 py-2 rounded-lg border border-[#232332] text-[#9898b0] text-sm hover:text-[#e8e8f0] disabled:opacity-40 shrink-0"
            >
              添加提示
            </button>
          </div>

          {hints.length === 0 ? (
            <p className="text-sm text-[#9898b0] py-3 text-center border border-dashed border-[#2a2a3a] rounded-lg">
              暂无提示（可留空）。点「AI 智能分析」会一并生成专属提示。
            </p>
          ) : (
            <div className="space-y-2">
              {hints.map((h, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    type="text"
                    value={h}
                    onChange={e =>
                      setHints(prev => prev.map((item, idx) => (idx === i ? e.target.value : item)))
                    }
                    placeholder={`提示 ${i + 1}`}
                    className="input-field text-sm"
                    maxLength={160}
                  />
                  <button
                    type="button"
                    onClick={() => setHints(prev => prev.filter((_, idx) => idx !== i))}
                    className="px-3 text-xs text-[#ef4444] hover:underline shrink-0"
                  >
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {notice && !analysisSource && <p className="text-sm text-[#a1a1b5]">{notice}</p>}
        {submitNotice && (
          <div className="rounded-lg border border-[#6366f1]/40 bg-[#6366f1]/10 px-4 py-3 text-sm text-[#c7d2fe]">
            ℹ️ {submitNotice}
          </div>
        )}
        {error && <p className="text-[#ef4444] text-sm">{error}</p>}

        <button type="submit" disabled={loading || analyzing} className="btn-primary w-full py-3">
          {loading ? '发布中...' : '发布谜题'}
        </button>
      </form>
    </div>
  );
}
