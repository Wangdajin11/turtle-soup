'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

interface SoupItem {
  id: string;
  title: string;
  excerpt: string;
  difficulty: number;
  tags: string[];
  created_at: string;
  hint_count: number;
}

const PAGE_SIZE = 30;

const DIFFICULTY_LABEL: Record<number, { text: string; cls: string }> = {
  1: { text: '简单', cls: 'bg-[#22c55e]/20 text-[#22c55e]' },
  2: { text: '中等', cls: 'bg-[#f59e0b]/20 text-[#f59e0b]' },
  3: { text: '困难', cls: 'bg-[#ef4444]/20 text-[#ef4444]' },
};

export default function LibraryPage() {
  const [soups, setSoups] = useState<SoupItem[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (keyword: string, offset: number) => {
    const url = `/api/library?q=${encodeURIComponent(keyword)}&limit=${PAGE_SIZE}&offset=${offset}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('题库加载失败');
    const data = await res.json();
    return {
      items: Array.isArray(data.items) ? (data.items as SoupItem[]) : [],
      total: Number(data.total) || 0,
    };
  }, []);

  // 搜索防抖 + 首屏加载
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    const timer = setTimeout(async () => {
      try {
        const data = await load(search.trim(), 0);
        if (cancelled) return;
        setSoups(data.items);
        setTotal(data.total);
      } catch {
        if (!cancelled) setError('题库加载失败，请稍后重试');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, load]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const data = await load(search.trim(), soups.length);
      setSoups(prev => [...prev, ...data.items]);
      setTotal(data.total);
    } catch {
      setError('加载更多失败，请稍后重试');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">
          题库{total > 0 ? <span className="text-base text-[#9898b0] ml-2">共 {total} 题</span> : null}
        </h1>
        <Link href="/create" className="btn-primary">
          发布谜题
        </Link>
      </div>

      <input
        type="text"
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="搜索标题或汤面…"
        className="input-field max-w-md"
        maxLength={40}
      />

      {error && <p className="text-[#ef4444]">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="typing-dot"></div>
          <div className="typing-dot"></div>
          <div className="typing-dot"></div>
        </div>
      ) : soups.length === 0 ? (
        <p className="text-center text-[#9898b0] py-12">
          {search.trim() ? '没有匹配的谜题' : '暂无谜题'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
                      {new Date(soup.created_at).toLocaleDateString()}
                    </span>
                    {soup.hint_count > 0 && (
                      <span className="text-xs text-[#9898b0] ml-auto">{soup.hint_count} 条线索</span>
                    )}
                  </div>
                  <h2 className="text-xl font-semibold mb-2">{soup.title}</h2>
                  <p className="text-[#9898b0] text-sm line-clamp-3">{soup.excerpt}</p>
                </Link>
              );
            })}
          </div>

          {soups.length < total && (
            <div className="text-center">
              <button onClick={loadMore} disabled={loadingMore} className="btn-primary">
                {loadingMore ? '加载中...' : '加载更多'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
