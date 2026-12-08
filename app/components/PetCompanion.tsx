'use client';

import { useState } from 'react';

type Mood = 'idle' | 'thinking' | 'happy' | 'sad';

interface PetProps {
  mood?: Mood;
  message?: string;
}

/**
 * 陪伴宠物：一只会随游戏状态变化的小猫/小狗。
 * mood: idle 待命 / thinking 思考中 / happy 成功 / sad 再想想
 */
export default function PetCompanion({ mood = 'idle', message = '我来陪你一起推理吧～' }: PetProps) {
  const [kind, setKind] = useState<'cat' | 'dog'>('cat');

  const moodText: Record<Mood, string> = {
    idle: message || '我来陪你一起推理吧～',
    thinking: '唔…让我想想这个问题的答案…',
    happy: '太棒了！你越来越接近真相啦！',
    sad: '别灰心，再问几个问题试试看～',
  };

  return (
    <div className="soup-card flex items-center gap-3">
      <div className={`pet-avatar ${mood === 'thinking' ? 'pet-think' : ''} ${mood === 'happy' ? 'pet-bounce' : ''}`}>
        {kind === 'cat' ? <CatSVG mood={mood} /> : <DogSVG mood={mood} />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-sm font-semibold text-[#e8e8f0]">
            {kind === 'cat' ? '汤小喵' : '汤小汪'}
          </span>
          <button
            onClick={() => setKind(k => (k === 'cat' ? 'dog' : 'cat'))}
            className="text-[11px] px-2 py-0.5 rounded-full border border-[#6366f1]/40 text-[#9898b0] hover:text-[#e8e8f0] transition-colors"
          >
            换成{kind === 'cat' ? '小狗' : '小猫'}
          </button>
        </div>
        <p className="text-xs text-[#9898b0] leading-relaxed">{moodText[mood]}</p>
      </div>
    </div>
  );
}

function CatSVG({ mood }: { mood: Mood }) {
  const eyeOpen = mood !== 'thinking';
  return (
    <svg viewBox="0 0 100 100" width="64" height="64" className="pet-svg">
      {/* 身体 */}
      <ellipse cx="50" cy="78" rx="26" ry="18" fill="#8b5cf6" />
      {/* 头 */}
      <circle cx="50" cy="44" r="24" fill="#a78bfa" />
      {/* 耳朵 */}
      <path d="M30 28 L24 8 L44 22 Z" fill="#8b5cf6" />
      <path d="M70 28 L76 8 L56 22 Z" fill="#8b5cf6" />
      <path d="M32 24 L29 13 L40 21 Z" fill="#fbcfe8" />
      <path d="M68 24 L71 13 L60 21 Z" fill="#fbcfe8" />
      {/* 眼睛 */}
      {eyeOpen ? (
        <>
          <circle cx="41" cy="44" r="4" fill="#1f2937" />
          <circle cx="59" cy="44" r="4" fill="#1f2937" />
          <circle cx="42.5" cy="42.5" r="1.3" fill="#fff" />
          <circle cx="60.5" cy="42.5" r="1.3" fill="#fff" />
        </>
      ) : (
        <>
          <path d="M36 44 q5 4 10 0" stroke="#1f2937" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M54 44 q5 4 10 0" stroke="#1f2937" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {/* 鼻子嘴 */}
      <path d="M50 50 l-3 3 h6 z" fill="#f472b6" />
      <path d="M50 53 q-4 4 -8 1 M50 53 q4 4 8 1" stroke="#1f2937" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {/* 腮红 */}
      <circle cx="33" cy="52" r="4" fill="#fbcfe8" opacity="0.7" />
      <circle cx="67" cy="52" r="4" fill="#fbcfe8" opacity="0.7" />
      {/* 胡须 */}
      <path d="M30 50 l-14 2 M30 54 l-14 6 M70 50 l14 2 M70 54 l14 6" stroke="#c4b5fd" strokeWidth="1.4" strokeLinecap="round" />
      {/* 心情装饰 */}
      {mood === 'happy' && <text x="78" y="30" fontSize="14">💛</text>}
      {mood === 'sad' && <text x="76" y="34" fontSize="12">💧</text>}
      {mood === 'thinking' && <text x="74" y="26" fontSize="12">❓</text>}
    </svg>
  );
}

function DogSVG({ mood }: { mood: Mood }) {
  const eyeOpen = mood !== 'thinking';
  return (
    <svg viewBox="0 0 100 100" width="64" height="64" className="pet-svg">
      {/* 耳朵 */}
      <ellipse cx="28" cy="30" rx="10" ry="18" fill="#92400e" transform="rotate(-18 28 30)" />
      <ellipse cx="72" cy="30" rx="10" ry="18" fill="#92400e" transform="rotate(18 72 30)" />
      {/* 头 */}
      <circle cx="50" cy="50" r="26" fill="#d97706" />
      {/* 口鼻 */}
      <ellipse cx="50" cy="58" rx="16" ry="13" fill="#fbbf24" />
      {/* 眼睛 */}
      {eyeOpen ? (
        <>
          <circle cx="40" cy="46" r="4" fill="#1f2937" />
          <circle cx="60" cy="46" r="4" fill="#1f2937" />
          <circle cx="41.3" cy="44.7" r="1.2" fill="#fff" />
          <circle cx="61.3" cy="44.7" r="1.2" fill="#fff" />
        </>
      ) : (
        <>
          <path d="M35 46 q5 4 10 0" stroke="#1f2937" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M55 46 q5 4 10 0" stroke="#1f2937" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {/* 鼻子 */}
      <ellipse cx="50" cy="56" rx="4" ry="3" fill="#1f2937" />
      <path d="M50 59 v4 M50 63 q-5 3 -9 0 M50 63 q5 3 9 0" stroke="#1f2937" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {/* 舌头 */}
      {mood === 'happy' && <path d="M46 63 q4 8 8 0 z" fill="#f472b6" />}
      {/* 心情装饰 */}
      {mood === 'happy' && <text x="78" y="30" fontSize="14">💛</text>}
      {mood === 'sad' && <text x="76" y="34" fontSize="12">💧</text>}
      {mood === 'thinking' && <text x="74" y="26" fontSize="12">❓</text>}
    </svg>
  );
}
