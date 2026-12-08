/**
 * 极简 Web Audio 合成音效：不依赖任何外部音频资源。
 * 首次用户交互时初始化 AudioContext（浏览器自动播放策略要求）。
 * 静音开关：localStorage 记忆。
 */

let ctx: AudioContext | null = null;
let muted = false;

try {
  muted = typeof window !== 'undefined' && localStorage.getItem('turtle-soup-muted') === '1';
} catch {
  muted = false;
}

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (muted) return null;
  if (!ctx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 解锁：在用户首次点击时调用，保证后续音效可播放 */
export function unlockAudio(): void {
  ensureCtx();
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem('turtle-soup-muted', value ? '1' : '0');
  } catch {
    /* 忽略存储失败 */
  }
}

export function isMuted(): boolean {
  return muted;
}

function tone(
  freq: number,
  start: number,
  duration: number,
  type: OscillatorType = 'sine',
  volume = 0.1
): void {
  const ac = ensureCtx();
  if (!ac) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ac.currentTime + start);
  gain.gain.setValueAtTime(0, ac.currentTime + start);
  gain.gain.linearRampToValueAtTime(volume, ac.currentTime + start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + duration);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(ac.currentTime + start);
  osc.stop(ac.currentTime + start + duration);
}

/** 提问送出：短促上行滴声 */
export function playAsk(): void {
  tone(660, 0, 0.12, 'triangle', 0.08);
  tone(880, 0.09, 0.14, 'triangle', 0.07);
}

/** 挑战成功：上行三连音 */
export function playSuccess(): void {
  tone(523, 0, 0.16, 'sine', 0.1);
  tone(659, 0.14, 0.16, 'sine', 0.1);
  tone(784, 0.28, 0.3, 'sine', 0.11);
  tone(1046, 0.44, 0.4, 'sine', 0.09);
}

/** 挑战失败：下行两连音 */
export function playFail(): void {
  tone(392, 0, 0.2, 'sine', 0.09);
  tone(294, 0.18, 0.32, 'sine', 0.09);
}

/** 公布谜底：神秘琶音 */
export function playReveal(): void {
  tone(330, 0, 0.18, 'sine', 0.08);
  tone(415, 0.14, 0.18, 'sine', 0.08);
  tone(494, 0.28, 0.26, 'sine', 0.08);
  tone(330, 0.5, 0.42, 'sine', 0.06);
}

/** 新线索解锁：清脆双音 */
export function playUnlock(): void {
  tone(740, 0, 0.1, 'triangle', 0.08);
  tone(987, 0.08, 0.16, 'triangle', 0.07);
}
