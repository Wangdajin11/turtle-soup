/**
 * AI 服务商配置层（纯配置，无网络副作用）。
 *
 * 目的：本项目所有调用都是 OpenAI 兼容格式（openai SDK 的 chat.completions），
 * 因此换服务商本质只是换 baseURL / apiKey / model。这里把差异集中管理，
 * 业务代码（lib/ai.ts）不再硬编码任何厂商地址。
 *
 * 预设数据放在 lib/ai-providers.json，供 TS 与 scripts/check-ai-provider.js 共用，避免两份配置漂移。
 *
 * 切换方式（改 .env.local 即可，无需改代码）：
 *   AI_PROVIDER=zhipu
 *   OPENAI_API_KEY=<智谱的 key>
 * 备援链（主端点 429 / 超时 / 拒答时按顺序自动切换，全部失败才走本地判定器）：
 *   AI_FALLBACK_PROVIDERS=agnes,siliconflow,modelscope
 *   每个端点的 Key 用 AI_<大写ID>_API_KEY 配置，例如：
 *   AI_AGNES_API_KEY=sk-xxx
 *   AI_ZHIPU_API_KEY=xxx
 * 兼容旧单数写法 AI_FALLBACK_PROVIDER / AI_FALLBACK_API_KEY（作为链首追加）。
 *
 * 没有配置 Key 的端点不会崩溃：调用时 401 → 该端点冷却 → 自动跳到下一个，站点依旧可玩。
 *
 * 若未设置 AI_PROVIDER，则完全沿用旧的三变量 OPENAI_BASE_URL / OPENAI_API_KEY / AI_MODEL，
 * 保证现有部署零改动可用。
 */
import presets from './ai-providers.json';

export interface ProviderPreset {
  label: string;
  baseUrl: string;
  model: string;
  supportsJsonMode: boolean;
  dmTimeoutMs: number;
  defaultApiKey: string;
  freeTier: string;
  reach: string;
  speed: string;
  note: string;
  signup: string;
}

export interface AIEndpoint {
  /** 预设 id 或 'env'（旧环境变量模式），同时用作冷却计数的 key */
  id: string;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  supportsJsonMode: boolean;
  dmTimeoutMs: number;
}

const PRESETS = presets as Record<string, ProviderPreset>;

export function listProviders(): Array<{ id: string } & ProviderPreset> {
  return Object.entries(PRESETS).map(([id, p]) => ({ id, ...p }));
}

function boolFromEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value !== '0' && value.toLowerCase() !== 'false';
}

function timeoutFromEnv(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 3000 && n <= 120_000 ? Math.round(n) : fallback;
}

function fromPreset(id: string, p: ProviderPreset, key: string): AIEndpoint {
  return {
    id,
    label: p.label,
    baseUrl: process.env.AI_PROVIDER_BASE_URL || p.baseUrl,
    apiKey: key || p.defaultApiKey || '',
    model: process.env.AI_PROVIDER_MODEL || p.model,
    supportsJsonMode: boolFromEnv(process.env.AI_JSON_MODE, p.supportsJsonMode),
    dmTimeoutMs: timeoutFromEnv(process.env.AI_DM_TIMEOUT_MS, p.dmTimeoutMs),
  };
}

export function getAIConfig(): { primary: AIEndpoint; fallbacks: AIEndpoint[] } {
  const mainKey = process.env.OPENAI_API_KEY || '';
  const id = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  // 主端点若指定了预设，优先读该预设专属 Key（AI_ZHIPU_API_KEY 等），
  // 再退回通用的 OPENAI_API_KEY。否则「AI_PROVIDER=zhipu + 只配了 AI_ZHIPU_API_KEY」
  // 会拿空 Key 去打上游，401 冷却后静默退到备援链，看起来像「智谱不可用」。
  const presetKey = id && PRESETS[id]
    ? process.env[`AI_${id.toUpperCase().replace(/-/g, '_')}_API_KEY`] || ''
    : '';

  // 无 AI_PROVIDER：兼容旧配置，三个环境变量完全决定端点。
  // 若地址与某个预设一致，沿用该预设的 id / 名称，让日志与冷却计数显示真实厂商而非「env」，
  // 也避免把同一个厂商误配成「主 + 备」两个端点。
  const envBase = (process.env.OPENAI_BASE_URL || '').replace(/\/$/, '');
  const matched = Object.entries(PRESETS).find(
    ([, p]) => p.baseUrl.replace(/\/$/, '') === envBase
  );
  const primary: AIEndpoint = PRESETS[id]
    ? fromPreset(id, PRESETS[id], presetKey || mainKey)
    : {
        id: matched ? matched[0] : 'env',
        label: matched ? matched[1].label : '自定义（环境变量）',
        baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
        apiKey: mainKey,
        model: process.env.AI_MODEL || 'gpt-4o-mini',
        supportsJsonMode: boolFromEnv(process.env.AI_JSON_MODE, matched ? matched[1].supportsJsonMode : true),
        dmTimeoutMs: timeoutFromEnv(process.env.AI_DM_TIMEOUT_MS, matched ? matched[1].dmTimeoutMs : 15_000),
      };

  // 备援链：主端点 429 / 超时 / 拒答时按顺序自动尝试，仍全部失败才走本地判定器。
  // AI_FALLBACK_PROVIDERS=zhipu,siliconflow,modelscope（逗号分隔，顺序即切换顺序）；
  // 兼容旧单数 AI_FALLBACK_PROVIDER（作为链首追加）。
  // 不同厂商的 Key 通常不通用：AI_<大写ID>_API_KEY 为每端点专用 Key；
  // 未配置 Key 的端点调用时 401 → 冷却 → 跳过，不阻塞备援链。
  const rawList = [
    (process.env.AI_FALLBACK_PROVIDER || '').trim(),
    (process.env.AI_FALLBACK_PROVIDERS || '').trim(),
  ]
    .filter(Boolean)
    .join(',')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  const seen = new Set<string>([primary.id]);
  const fallbacks: AIEndpoint[] = [];
  for (const fbId of rawList) {
    if (seen.has(fbId)) continue;
    const fbPreset = PRESETS[fbId];
    if (!fbPreset) continue;
    seen.add(fbId);
    const upper = fbId.toUpperCase().replace(/-/g, '_');
    fallbacks.push({
      id: fbId,
      label: fbPreset.label,
      baseUrl: process.env[`AI_${upper}_BASE_URL`] || fbPreset.baseUrl,
      apiKey: process.env[`AI_${upper}_API_KEY`] || fbPreset.defaultApiKey || '',
      model: process.env[`AI_${upper}_MODEL`] || fbPreset.model,
      supportsJsonMode: boolFromEnv(process.env[`AI_${upper}_JSON_MODE`], fbPreset.supportsJsonMode),
      dmTimeoutMs: timeoutFromEnv(process.env.AI_DM_TIMEOUT_MS, fbPreset.dmTimeoutMs),
    });
  }

  // 兼容旧聚合写法：AI_FALLBACK_BASE_URL / KEY / MODEL 只作用于链中第一个端点。
  if (
    fallbacks.length &&
    (process.env.AI_FALLBACK_API_KEY || process.env.AI_FALLBACK_BASE_URL || process.env.AI_FALLBACK_MODEL)
  ) {
    const first = fallbacks[0];
    fallbacks[0] = {
      ...first,
      baseUrl: process.env.AI_FALLBACK_BASE_URL || first.baseUrl,
      apiKey: process.env.AI_FALLBACK_API_KEY || first.apiKey,
      model: process.env.AI_FALLBACK_MODEL || first.model,
    };
  }

  return { primary, fallbacks };
}
