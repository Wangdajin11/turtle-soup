'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import PetCompanion from '@/app/components/PetCompanion';
import { playAsk, playSuccess, playFail, playReveal, playUnlock, unlockAudio, setMuted, isMuted } from '@/lib/sound';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** system：服务端引导 / 降级说明 / 失败提示，用中性样式，不冒充 DM 的三值答案 */
  tone?: 'system';
}

interface PublicSoup {
  id: string;
  title: string;
  soup_face: string;
  difficulty: number;
  tags: string[];
  /** 线索总条数；具体线索按提问进度下发 */
  hint_count: number;
  dm_mode?: 'local' | 'ai';
}

interface GameInfo {
  id: string;
  question_count: number;
  max_questions: number;
  status: string;
  started_at?: string;
}

interface Hit {
  text: string;
  weight: number;
  hit: boolean;
  matched: string[];
}

interface ResultData {
  similarity: number;
  reason?: string;
  isExactMatch?: boolean;
  medals?: string[];
  hits?: Hit[];
  score_source?: 'ai' | 'local';
  counted?: boolean;
  notice?: string;
}

/** /api/games/[id] 与 /api/games/latest 的统一返回结构 */
interface GameView {
  game: GameInfo & { soup_id: string };
  soup: { id: string; title: string; soup_face: string; difficulty: number; tags: string[]; hint_count: number };
  messages: Array<{ role: string; content: string }>;
  hints: string[];
  hint_count: number;
  scored: boolean;
  given_up: boolean;
  result: (ResultData & { completed_at?: string }) | null;
  answer_key: string | null;
}

interface ScoreEntry {
  similarity_score: number;
  is_exact_match: number;
  medals: string[];
  completed_at: string;
}

const DIFFICULTY_LABEL: Record<number, { text: string; cls: string }> = {
  1: { text: '简单', cls: 'bg-[#22c55e]/20 text-[#22c55e]' },
  2: { text: '中等', cls: 'bg-[#f59e0b]/20 text-[#f59e0b]' },
  3: { text: '困难', cls: 'bg-[#ef4444]/20 text-[#ef4444]' },
};

const COUNT_NOTICE = '你已查看过本题答案，本次挑战不计入成绩，可正常游玩';

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return data?.error || fallback;
  } catch {
    return fallback;
  }
}

/** 线索渐进解锁：每 2 次提问解锁 1 条（与 lib/hints.ts 保持一致，仅用于提示文案） */
function unlockedHintCount(questionCount: number, totalHints: number): number {
  if (questionCount <= 0 || totalHints <= 0) return 0;
  const unlocked = 1 + Math.floor((questionCount - 1) / 2);
  return Math.min(totalHints, Math.max(1, unlocked));
}

function formatDuration(seconds: number): string {
  if (seconds >= 60) return `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
  return `${seconds}秒`;
}

export default function GuessPage() {
  const params = useParams();
  const router = useRouter();
  const soupId = params.id as string;

  const [soup, setSoup] = useState<PublicSoup | null>(null);
  const [game, setGame] = useState<GameInfo | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hints, setHints] = useState<string[]>([]);
  const [hintTotal, setHintTotal] = useState(0);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  // 最近一次未得到回应的提问，用于「重试上一次提问」按钮
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [finished, setFinished] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [revealedAnswer, setRevealedAnswer] = useState('');
  const [userAnswer, setUserAnswer] = useState('');
  const [result, setResult] = useState<ResultData | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [mood, setMood] = useState<'idle' | 'thinking' | 'happy' | 'sad'>('idle');
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reported, setReported] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const [startedAt, setStartedAt] = useState<number>(() => Date.now());
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // 同步锁：React 的 loading state 更新是异步的，快速连按 Enter 会在同一次渲染里通过校验两次
  const inFlightRef = useRef(false);

  const buildIntro = (soupData: PublicSoup, maxQuestions: number): Message => ({
    id: 'intro',
    role: 'assistant',
    content: `欢迎来到海龟汤游戏！\n\n谜题：《${soupData.title}》\n\n"${soupData.soup_face}"\n\n你共有 ${maxQuestions} 次提问机会。每次提问请用「是 / 不是 / 是也不是」能回答的问题，我会据此回答。推理完成后，在下方提交你的答案。${
      soupData.dm_mode === 'local'
        ? '\n\n本关由内置逻辑程序判定，回答即时且不受网络影响。'
        : '\n\n本关由 AI 担任主持人，判断更细腻；高峰时段可能出现短暂延迟，请耐心等待。'
    }`,
  });

  // 把服务端会话视图灌进页面状态：历史、线索、成绩、谜底一次到位
  const hydrate = useCallback((view: GameView, soupData: PublicSoup) => {
    const finishedNow = view.game.status !== 'playing';
    setGame(view.game);
    setHintTotal(view.hint_count);
    setHints(view.hints || []);
    setMessages(
      view.messages.length > 0
        ? view.messages.map((m, i) => ({
            id: `m-${i}`,
            role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
            content: m.content,
          }))
        : [buildIntro(soupData, view.game.max_questions)]
    );
    setFinished(finishedNow);
    setRevealedAnswer(view.answer_key || '');
    setResult(view.result || null);
    setNotice(view.given_up ? COUNT_NOTICE : '');
    setShowAnswer(finishedNow && Boolean(view.answer_key));
    setMood(view.result ? (view.result.similarity >= 80 ? 'happy' : 'sad') : finishedNow ? 'sad' : 'idle');

    const start = view.game.started_at ? Date.parse(view.game.started_at) : NaN;
    setStartedAt(Number.isFinite(start) ? start : Date.now());
    const completed = view.result?.completed_at ? Date.parse(view.result.completed_at) : NaN;
    setFinishedAt(Number.isFinite(completed) ? completed : null);
  }, []);

  // 开局 / 恢复会话
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const soupRes = await fetch(`/api/soups/${encodeURIComponent(soupId)}`, { cache: 'no-store' });
        if (!soupRes.ok) {
          if (!cancelled) router.replace('/');
          return;
        }
        const soupData: PublicSoup = await soupRes.json();
        if (cancelled) return;
        setSoup(soupData);

        // 先看有没有历史会话：已提交 / 已放弃的局要能恢复结果页，而不是刷新就重开
        const latestRes = await fetch(`/api/games/latest?soup_id=${encodeURIComponent(soupData.id)}`, {
          cache: 'no-store',
        });
        if (latestRes.ok) {
          const view: GameView & { game: GameView['game'] | null } = await latestRes.json();
          if (cancelled) return;
          if (view.game) {
            hydrate(view as GameView, soupData);
            if (view.game.status !== 'playing') void loadScores(soupData.id);
            return;
          }
        }

        const gameRes = await fetch('/api/games', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ soup_id: soupData.id }),
        });
        if (!gameRes.ok) {
          if (!cancelled) setError(await readError(gameRes, '开局失败，请刷新重试'));
          return;
        }
        const gameData: GameInfo = await gameRes.json();
        if (cancelled) return;

        const detailRes = await fetch(`/api/games/${encodeURIComponent(gameData.id)}`, { cache: 'no-store' });
        if (detailRes.ok) {
          const view: GameView = await detailRes.json();
          if (!cancelled) hydrate(view, soupData);
        } else {
          setGame(gameData);
          setHintTotal(soupData.hint_count);
          setMessages([buildIntro(soupData, gameData.max_questions)]);
        }
      } catch {
        if (!cancelled) setError('网络异常，请刷新页面重试');
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [soupId, router, hydrate]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    if (result) {
      setMood(result.similarity >= 80 ? 'happy' : 'sad');
    } else if (loading) {
      setMood('thinking');
    } else if (finished) {
      setMood('sad');
    } else {
      setMood('idle');
    }
  }, [result, loading, finished]);

  // 提交后拉该题排行榜
  const loadScores = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/scores?soup_id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setScores(Array.isArray(data) ? data : []);
    } catch {
      /* 榜单加载失败不打断体验 */
    }
  }, []);

  const questionCount = game?.question_count ?? 0;
  const maxQuestions = game?.max_questions ?? 20;
  const outOfQuestions = questionCount >= maxQuestions;
  const unlockedHints = unlockedHintCount(questionCount, hintTotal);
  const prevUnlockedRef = useRef(0);

  // 新线索解锁提示 + 音效（仅在提问后数量增长时触发）
  useEffect(() => {
    if (unlockedHints > prevUnlockedRef.current && prevUnlockedRef.current > 0) {
      playUnlock();
      setShowHints(true);
    }
    prevUnlockedRef.current = unlockedHints;
  }, [unlockedHints]);

  const sendMessage = async (override?: string) => {
    const question = (override ?? input).trim();
    if (!question || loading || !game || finished || outOfQuestions) return;
    if (inFlightRef.current) return; // 防连击，避免重复消耗提问次数
    inFlightRef.current = true;

    unlockAudio();
    const userMsgId = `u-${Date.now()}`;
    const systemMsgId = `s-${Date.now()}`;
    setMessages(prev => [...prev, { id: userMsgId, role: 'user', content: question }]);
    setInput('');
    setLoading(true);
    setError('');
    setLastFailedQuestion('');

    // 前端兜底超时：服务端最坏 15s 后即本地代答，30s 足够；绝不让界面一直转圈
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    /** 失败时回滚用户气泡并恢复输入框，同时在聊天区留下明确提示 */
    const fail = (text: string) => {
      setMessages(prev => prev.filter(m => m.id !== userMsgId));
      setInput(question);
      setLastFailedQuestion(question);
      setMessages(prev => [
        ...prev,
        { id: systemMsgId, role: 'assistant', tone: 'system', content: text },
      ]);
      setError(text);
    };

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game_id: game.id, user_question: question }),
        signal: controller.signal,
      });

      if (!res.ok) {
        fail(await readError(res, 'DM 没有回应，请稍后重试'));
        return;
      }

      const data = await res.json();

      // 开放式问句（如「谜底是什么」）：服务端不落库、不计次，
      // 因此这里也回滚用户气泡，只留一条临时引导，保证刷新后前后端历史一致。
      if (data.needsRephrase) {
        setMessages(prev => [
          ...prev.filter(m => m.id !== userMsgId),
          {
            id: systemMsgId,
            role: 'assistant',
            tone: 'system',
            content: String(data.response || '请换成能用「是 / 不是 / 是也不是」回答的问题。'),
          },
        ]);
        setInput(question);
        return;
      }

      playAsk();
      const incoming: Message[] = [
        { id: `d-${Date.now()}`, role: 'assistant', content: String(data.response || '是也不是。') },
      ];
      // 降级 / 关键词补全说明放独立系统气泡，DM 气泡严格保持只有三种答案
      if (data.interpreted) {
        incoming.push({
          id: `s-${Date.now()}-i`,
          role: 'assistant',
          tone: 'system',
          content: `已按「${String(data.interpreted)}」理解你的提问`,
        });
      }
      if (data.degraded) {
        incoming.push({
          id: `s-${Date.now()}-d`,
          role: 'assistant',
          tone: 'system',
          content: `${String(data.note || '本次由本地规则代答')}${
            data.reason ? `（${String(data.reason)}）` : ''
          }`,
        });
      }
      setMessages(prev => [...prev, ...incoming]);
      setGame(prev =>
        prev ? { ...prev, question_count: data.question_count ?? prev.question_count + 1 } : prev
      );
      // 线索由服务端按进度下发，前端不再自行切片
      if (Array.isArray(data.hints)) setHints(data.hints);
      if (typeof data.hint_count === 'number') setHintTotal(data.hint_count);
    } catch (err: any) {
      fail(
        err?.name === 'AbortError'
          ? 'DM 响应超时，请点「重试上一次提问」再试一次'
          : '网络异常，请稍后重试'
      );
    } finally {
      clearTimeout(timer);
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleGuess = async () => {
    if (!userAnswer.trim() || !game || loading || finished) return;
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game_id: game.id, user_answer: userAnswer }),
      });

      if (!res.ok) {
        setError(await readError(res, '评分失败，请稍后重试'));
        return;
      }

      const data = await res.json();
      setResult(data);
      if (data.counted === false) setNotice(data.notice || COUNT_NOTICE);
      setRevealedAnswer(data.answer_key || '');
      setFinished(true);
      setFinishedAt(Date.now());
      setShowAnswer(true);
      if (data.similarity >= 80) playSuccess();
      else playFail();
      void loadScores(soupId);
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  const handleGiveUp = async () => {
    if (!game || loading || finished) return;
    setConfirmGiveUp(true);
  };

  const confirmGiveUpNow = async () => {
    if (!game || loading) return;
    setConfirmGiveUp(false);
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/giveup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game_id: game.id }),
      });

      if (!res.ok) {
        setError(await readError(res, '操作失败，请稍后重试'));
        return;
      }

      const data = await res.json();
      playReveal();
      setRevealedAnswer(data.answer_key || '');
      setShowAnswer(true);
      setFinished(true);
      setFinishedAt(Date.now());
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  // 重新挑战本题：强制开新局
  const handleRestart = async () => {
    if (!soup || loading) return;
    setBooting(true);
    setFinished(false);
    setResult(null);
    setShowAnswer(false);
    setRevealedAnswer('');
    setMessages([]);
    setScores([]);
    setGame(null);
    setUserAnswer('');
    setError('');
    setNotice('');
    setLastFailedQuestion('');
    setFinishedAt(null);
    setHints([]);
    setStartedAt(Date.now());

    try {
      const gameRes = await fetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ soup_id: soup.id, force_new: true }),
      });
      if (!gameRes.ok) {
        setError(await readError(gameRes, '重新开局失败，请稍后重试'));
        setBooting(false);
        return;
      }
      const gameData: GameInfo = await gameRes.json();
      setGame(gameData);
      setStartedAt(Date.now());
      setMessages([buildIntro(soup, gameData.max_questions)]);
      // 重挑后延续「不计分」提示：该题历史上看过答案，新局仍可正常游玩
      const detailRes = await fetch(`/api/games/${encodeURIComponent(gameData.id)}`, { cache: 'no-store' });
      if (detailRes.ok) {
        const view: GameView = await detailRes.json();
        setNotice(view.given_up ? COUNT_NOTICE : '');
        setHints(view.hints || []);
        setHintTotal(view.hint_count);
      }
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setBooting(false);
    }
  };

  const handleShare = async () => {
    const text = `我在「海龟汤」挑战了《${soup?.title ?? ''}》，还原度 ${result?.similarity ?? 0}%，你也来试试？`;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* 剪贴板不可用时静默 */
    }
  };

  const handleReport = async () => {
    if (!soup || reported) return;
    if (!window.confirm('确认举报本题？内容存在问题时会转人工复核并可能下架。')) return;
    try {
      const res = await fetch(`/api/soups/${encodeURIComponent(soup.id)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: '玩家举报' }),
      });
      if (res.ok) {
        setReported(true);
        setNotice('已收到举报，我们会尽快复核');
      } else {
        setError(await readError(res, '举报失败，请稍后重试'));
      }
    } catch {
      setError('网络异常，请稍后重试');
    }
  };

  if (booting) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="typing-dot"></div>
        <div className="typing-dot"></div>
        <div className="typing-dot"></div>
      </div>
    );
  }

  if (!soup) {
    return (
      <div className="soup-card text-center py-16 space-y-4">
        <p className="text-[#e8e8f0]">没有找到这道谜题</p>
        <Link href="/library" className="text-[#6366f1] hover:text-[#8b5cf6]">
          去题库看看 →
        </Link>
      </div>
    );
  }

  const progressPct = Math.min((questionCount / maxQuestions) * 100, 100);
  const difficulty = DIFFICULTY_LABEL[soup.difficulty] || DIFFICULTY_LABEL[1];
  const elapsedSec =
    finished && finishedAt ? Math.max(1, Math.round((finishedAt - startedAt) / 1000)) : 0;
  const elapsedText = elapsedSec > 0 ? formatDuration(elapsedSec) : '—';
  const isAiGenerated = (soup.tags || []).includes('AI生成');

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      {/* 谜面 */}
      <div className="soup-card">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold mb-2">{soup.title}</h1>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-xs px-2 py-1 rounded ${difficulty.cls}`}>{difficulty.text}</span>
              {isAiGenerated && (
                <span className="text-xs px-2 py-1 rounded bg-[#6366f1]/15 text-[#a5b4fc]">
                  AI 生成
                </span>
              )}
            </div>
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="flex justify-between text-xs text-[#9898b0] mb-1">
              <span>提问进度</span>
              <span className={outOfQuestions ? 'text-[#ef4444]' : 'text-[#e8e8f0]'}>
                {questionCount} / {maxQuestions}
              </span>
            </div>
            <div className="progress-bar h-2">
              <div className="progress-fill" style={{ width: `${progressPct}%` }}></div>
            </div>
          </div>
          <button
            onClick={() => {
              const next = !muted;
              setMutedState(next);
              setMuted(next);
            }}
            className="text-xs text-[#9898b0] hover:text-[#e8e8f0] transition-colors"
          >
            {muted ? '🔇 音效关' : '🔊 音效开'}
          </button>
        </div>
        <p className="text-[#9898b0] mt-3 whitespace-pre-wrap">{soup.soup_face}</p>
      </div>

      {error && (
        <div className="rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 px-4 py-3 text-sm text-[#fca5a5]">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-[#6366f1]/40 bg-[#6366f1]/10 px-4 py-3 text-sm text-[#c7d2fe]">
          ℹ️ {notice}
        </div>
      )}

      <div className="lg:grid lg:grid-cols-3 gap-6">
        <aside className="lg:col-span-1 space-y-4">
          <PetCompanion mood={mood} />
          {/* 线索：渐进解锁 */}
          <div className="soup-card">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-[#e8e8f0]">推理线索</h3>
              <button
                onClick={() => setShowHints(!showHints)}
                className="text-xs text-[#6366f1] hover:text-[#8b5cf6] transition-colors"
                disabled={unlockedHints === 0}
              >
                {showHints ? '收起' : `查看 (${unlockedHints}/${hintTotal})`}
              </button>
            </div>
            <p className="text-xs text-[#9898b0] mb-3">
              每提问 2 次解锁一条新线索，问得越多，真相越近。
            </p>
            {unlockedHints > 0 && showHints ? (
              <ul className="space-y-2 text-sm text-[#9898b0]">
                {hints.map((h, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-[#6366f1] shrink-0">{i + 1}.</span>
                    <span>{h}</span>
                  </li>
                ))}
                {unlockedHints < hintTotal && (
                  <li className="text-xs text-[#6366f1]/70 pt-1">
                    继续提问，还有 {hintTotal - unlockedHints} 条线索待解锁…
                  </li>
                )}
              </ul>
            ) : unlockedHints === 0 ? (
              <p className="text-xs text-[#6366f1]/80">🔒 线索已封印：先提问 1 次，解开第一条。</p>
            ) : (
              <p className="text-xs text-[#9898b0]">
                已解锁 {unlockedHints} 条线索，点击「查看」展开。
              </p>
            )}
          </div>
        </aside>

        <section className="lg:col-span-2">
          <div className="soup-card min-h-[420px] flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto space-y-4 p-4 h-[52vh] md:h-[460px]">
              {messages.map(msg => (
                <div
                  key={msg.id}
                  className={`chat-message ${
                    msg.tone === 'system'
                      ? 'chat-system'
                      : msg.role === 'user'
                        ? 'chat-user'
                        : 'chat-dm'
                  }`}
                >
                  {msg.content}
                </div>
              ))}
              {loading && (
                <div className="chat-message chat-dm">
                  <span className="typing-dot"></span>
                  <span className="typing-dot"></span>
                  <span className="typing-dot"></span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="border-t border-[#232332] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      unlockAudio();
                      void sendMessage();
                    }
                  }}
                  placeholder={
                    finished
                      ? '本局已结束，可重新挑战或返回题库'
                      : outOfQuestions
                        ? '提问次数已用完，请提交答案'
                        : '问一个「是/不是/是也不是」能回答的问题…'
                  }
                  className="input-field flex-1"
                  maxLength={120}
                  disabled={loading || finished || outOfQuestions}
                />
                <button
                  onClick={() => void sendMessage()}
                  disabled={loading || finished || !input.trim() || outOfQuestions}
                  className="btn-primary"
                >
                  发送
                </button>
              </div>
              {lastFailedQuestion && !loading && !finished && !outOfQuestions && (
                <button
                  onClick={() => {
                    const q = lastFailedQuestion;
                    setLastFailedQuestion('');
                    void sendMessage(q);
                  }}
                  className="mt-2 text-xs text-[#8b5cf6] hover:text-[#a78bfa] transition-colors"
                >
                  ↻ 重试上一次提问：{lastFailedQuestion.slice(0, 20)}
                  {lastFailedQuestion.length > 20 ? '…' : ''}
                </button>
              )}
              {outOfQuestions && !finished && (
                <p className="text-xs text-[#ef4444] mt-2">
                  已用完 {maxQuestions} 次提问，请在下方提交你推理出的答案。
                </p>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* 提交答案 */}
      <div className="soup-card">
        <h2 className="text-lg font-semibold mb-4">提交你的答案</h2>
        <textarea
          value={userAnswer}
          onChange={e => setUserAnswer(e.target.value)}
          placeholder="写下你对谜底的推理（包括真相、关键线索、手法等）…"
          className="input-field mb-4 min-h-[120px] resize-none"
          maxLength={1000}
          disabled={loading || finished}
        />
        <div className="flex gap-4 flex-wrap">
          <button
            onClick={handleGuess}
            disabled={loading || finished || !userAnswer.trim()}
            className="btn-primary"
          >
            {loading ? '评判中...' : '提交答案'}
          </button>
          <button
            onClick={() => setShowAnswer(!showAnswer)}
            disabled={!revealedAnswer}
            className="px-4 py-2 text-[#9898b0] hover:text-[#e8e8f0] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {showAnswer ? '隐藏答案' : '查看谜底'}
          </button>
          {!finished && (
            <button
              onClick={handleGiveUp}
              disabled={loading}
              className="px-4 py-2 text-[#ef4444] hover:text-[#fca5a5] transition-colors disabled:opacity-40"
            >
              放弃并公布答案
            </button>
          )}
        </div>

        {showAnswer && revealedAnswer && (
          <div className="mt-4 p-4 bg-[#232332] rounded-lg">
            <h3 className="text-sm font-semibold text-[#e8e8f0] mb-2">标准谜底</h3>
            <p className="text-[#9898b0] whitespace-pre-wrap">{revealedAnswer}</p>
          </div>
        )}

        {result && (
          <div className="mt-4 p-4 bg-[#232332] rounded-lg">
            <div className="flex items-center gap-4 mb-2">
              <span className="text-3xl font-bold text-[#8b5cf6] score-pop">{result.similarity}%</span>
              <span className="text-[#9898b0]">还原度</span>
              <span className="text-xs text-[#9898b0] ml-auto">
                用时 {elapsedText} · 提问 {questionCount} 次
              </span>
            </div>
            <div className="progress-bar h-2 mb-3">
              <div className="progress-fill" style={{ width: `${result.similarity}%` }}></div>
            </div>
            {result.reason && <p className="text-sm text-[#c4b5fd] mb-3">🐾 {result.reason}</p>}

            {/* 得分点命中明细：谜底已公布后展示，不构成剧透 */}
            {result.hits && result.hits.length > 0 && (
              <div className="mb-3 rounded-lg border border-[#2f2f42] bg-[#1b1b28] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-[#e8e8f0]">关键事实命中情况</span>
                  <span className="text-xs text-[#9898b0]">
                    命中 {result.hits.filter(h => h.hit).length}/{result.hits.length} 条
                    {result.score_source === 'local' ? ' · 本地比对' : ' · AI 判定'}
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {result.hits.map((h, i) => (
                    <li
                      key={i}
                      className={`flex gap-2 text-sm ${h.hit ? 'text-[#86efac]' : 'text-[#89899f]'}`}
                    >
                      <span className="shrink-0">{h.hit ? '✓' : '○'}</span>
                      <span className="flex-1">{h.text}</span>
                      <span className="shrink-0 text-xs opacity-70">权重 {h.weight}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.similarity >= 80 && (
              <p className="text-[#22c55e] font-semibold">🎉 挑战成功！</p>
            )}
            {result.isExactMatch && (
              <p className="text-[#f59e0b] font-semibold">🌟 精准补全，获得额外勋章！</p>
            )}
            <div className="flex gap-2 mt-2 flex-wrap">
              {result.medals?.includes('challenge_success') && (
                <span className="px-2 py-1 bg-[#22c55e]/20 text-[#22c55e] text-sm rounded">
                  挑战成功
                </span>
              )}
              {result.medals?.includes('exact_match') && (
                <span className="px-2 py-1 bg-[#f59e0b]/20 text-[#f59e0b] text-sm rounded">
                  精准匹配
                </span>
              )}
            </div>

            {/* 排行榜 + 分享 + 重开 */}
            {scores.length > 0 && (
              <div className="mt-5">
                <h4 className="text-sm font-semibold text-[#e8e8f0] mb-2">本题挑战榜</h4>
                <ul className="space-y-1.5 text-sm">
                  {scores.slice(0, 5).map((s, i) => (
                    <li key={i} className="flex items-center gap-2 text-[#9898b0]">
                      <span className="w-5 text-center text-xs">
                        {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`}
                      </span>
                      <span>神秘玩家</span>
                      <span className="ml-auto text-[#c4b5fd]">{s.similarity_score}%</span>
                      {s.is_exact_match === 1 && <span className="text-xs text-[#f59e0b]">精准</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3 mt-5 flex-wrap">
              <button onClick={handleRestart} className="btn-primary" disabled={loading}>
                重新挑战本题
              </button>
              <button
                onClick={handleShare}
                className="px-4 py-2 border border-[#232332] rounded-lg text-[#9898b0] hover:text-[#e8e8f0] transition-colors"
              >
                {copied ? '已复制 ✓' : '复制战报'}
              </button>
              <Link href="/" className="px-4 py-2 text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
                随机新题 →
              </Link>
            </div>
          </div>
        )}

        {/* 已放弃但未评分：只展示谜底 + 重开 */}
        {finished && !result && (
          <div className="mt-4 flex gap-3 flex-wrap">
            <button onClick={handleRestart} className="btn-primary" disabled={loading}>
              重新挑战本题
            </button>
            <Link href="/" className="px-4 py-2 text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
              随机新题 →
            </Link>
          </div>
        )}
      </div>

      {/* 放弃确认弹窗 */}
      {confirmGiveUp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="soup-card max-w-sm w-full">
            <h3 className="text-lg font-semibold text-[#e8e8f0] mb-3">确认公布谜底？</h3>
            <p className="text-sm text-[#9898b0] mb-5">
              公布后本局将结束且不计成绩。你可以先多问几个问题，线索会逐步解锁。
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setConfirmGiveUp(false)}
                className="px-4 py-2 text-[#9898b0] hover:text-[#e8e8f0] transition-colors"
              >
                再想想
              </button>
              <button
                onClick={() => void confirmGiveUpNow()}
                className="px-4 py-2 rounded-lg bg-[#ef4444]/20 text-[#ef4444] hover:bg-[#ef4444]/30 transition-colors"
              >
                公布答案
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex gap-6 flex-wrap items-center">
        <Link href="/" className="text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
          返回主页
        </Link>
        <Link href="/library" className="text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
          题库
        </Link>
        <button
          onClick={() => void handleReport()}
          disabled={reported}
          className="text-xs text-[#6b6b80] hover:text-[#ef4444] transition-colors disabled:opacity-50 ml-auto"
        >
          {reported ? '已举报' : '举报本题'}
        </button>
      </div>
    </div>
  );
}
