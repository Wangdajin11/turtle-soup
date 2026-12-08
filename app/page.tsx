'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import PetCompanion from '@/app/components/PetCompanion';

interface SoupItem {
  id: string;
  title: string;
  excerpt: string;
  difficulty: number;
  tags: string[];
  created_at: string;
  hint_count: number;
}

const DIFFICULTY_LABEL: Record<number, { text: string; cls: string }> = {
  1: { text: '简单', cls: 'bg-[#22c55e]/20 text-[#22c55e]' },
  2: { text: '中等', cls: 'bg-[#f59e0b]/20 text-[#f59e0b]' },
  3: { text: '困难', cls: 'bg-[#ef4444]/20 text-[#ef4444]' },
};

const RULES: Array<{ step: string; desc: string }> = [
  { step: '1', desc: '系统给出一个神秘情境（汤面），真相被藏在谜底里' },
  { step: '2', desc: '向 AI 主持人提问，只能得到「是 / 不是 / 是也不是」' },
  { step: '3', desc: '每提问 2 次解锁一条新线索，线索越多真相越近' },
  { step: '4', desc: '胸有成竹时提交你的答案，AI 会按还原度给你打分' },
];

export default function Home() {
  const router = useRouter();
  const [soups, setSoups] = useState<SoupItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/library?limit=6', { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error('加载失败');
        return res.json();
      })
      .then(data => {
        if (cancelled) return;
        setSoups(Array.isArray(data.items) ? data.items : []);
        setTotal(Number(data.total) || 0);
      })
      .catch(() => {
        if (!cancelled) setError('题库加载失败，可稍后重试');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleStartGame = async () => {
    setLoading(true);
    setError('');

    try {
      // 服务端随机抽题：题库超过 100 条后，前端只从最新一页里随机会永远抽不到老题
      const res = await fetch('/api/library?random=1', { cache: 'no-store' });
      const data = res.ok ? await res.json() : {};
      if (data.id) {
        router.push(`/guess/${data.id}`);
        return;
      }

      // 题库为空时才调用 AI 出题
      const genRes = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ difficulty: 2 }),
      });
      const genData = await genRes.json().catch(() => ({}));

      if (genRes.ok && genData.id) {
        router.push(`/guess/${genData.id}`);
        return;
      }
      setError(genData.error || '出题失败，请稍后重试');
    } catch {
      setError('网络异常，请检查连接后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-12">
      <section className="text-center py-10 md:py-16">
        <div className="hero-pet mb-6">
          <PetCompanion mood="idle" message="嗨！我是汤小喵，陪你一起破悬案～" />
        </div>
        <h1 className="text-4xl md:text-5xl font-bold mb-4 bg-gradient-to-r from-[#6366f1] to-[#8b5cf6] bg-clip-text text-transparent">
          海龟汤
        </h1>
        <p className="text-lg md:text-xl text-[#9898b0] mb-8">
          AI 驱动的情境推理游戏，提问、解锁线索、还原真相
        </p>
        <div className="flex gap-4 justify-center flex-wrap">
          <button onClick={handleStartGame} disabled={loading} className="btn-primary px-8 py-3 text-lg">
            {loading ? '准备中...' : '🎲 随机开局'}
          </button>
          <Link
            href="/library"
            className="px-8 py-3 border border-[#6366f1] text-[#6366f1] rounded-lg hover:bg-[#6366f1]/10 transition-colors"
          >
            浏览题库{total > 0 ? `（${total}）` : ''}
          </Link>
        </div>
        {error && <p className="text-[#ef4444] mt-4">{error}</p>}
      </section>

      {/* 怎么玩 */}
      <section className="soup-card">
        <h2 className="text-2xl font-bold mb-6 text-center">怎么玩</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          {RULES.map(r => (
            <div key={r.step} className="text-center md:text-left">
              <div className="w-10 h-10 mx-auto md:mx-0 mb-3 rounded-full bg-[#6366f1]/20 text-[#6366f1] font-bold flex items-center justify-center">
                {r.step}
              </div>
              <p className="text-sm text-[#9898b0] leading-relaxed">{r.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold">热门谜题</h2>
          <Link href="/library" className="text-sm text-[#6366f1] hover:text-[#8b5cf6] transition-colors">
            查看全部 →
          </Link>
        </div>
        {soups.length === 0 ? (
          <p className="text-[#9898b0]">题库还在准备中…</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {soups.map(soup => {
              const d = DIFFICULTY_LABEL[soup.difficulty] || DIFFICULTY_LABEL[1];
              return (
                <Link key={soup.id} href={`/guess/${soup.id}`} className="soup-card">
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-xs px-2 py-1 rounded ${d.cls}`}>{d.text}</span>
                    {(soup.tags || []).includes('AI生成') && (
                      <span className="text-xs px-2 py-1 rounded bg-[#6366f1]/15 text-[#a5b4fc]">
                        AI 生成
                      </span>
                    )}
                    <span className="text-xs text-[#9898b0]">
                      {soup.hint_count > 0 ? `${soup.hint_count} 条线索` : ''}
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold mb-2 line-clamp-1">{soup.title}</h3>
                  <p className="text-[#9898b0] text-sm line-clamp-2">{soup.excerpt}</p>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
