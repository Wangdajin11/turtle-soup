import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';

/**
 * 匿名会话：用 httpOnly cookie 区分玩家，用于成绩归属与防刷。
 * 不做注册登录，但保证「同一个人」在服务端可识别。
 */
export const SESSION_COOKIE = 'hsid';
const SESSION_RE = /^[a-f0-9]{32}$/;

export function getSessionId(req: NextRequest): { sid: string; isNew: boolean } {
  const existing = req.cookies.get(SESSION_COOKIE)?.value;
  if (existing && SESSION_RE.test(existing)) return { sid: existing, isNew: false };
  return { sid: randomUUID().replace(/-/g, ''), isNew: true };
}

export function attachSession(res: NextResponse, sid: string, isNew: boolean): NextResponse {
  if (isNew) {
    res.cookies.set(SESSION_COOKIE, sid, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 180,
    });
  }
  return res;
}

/**
 * 取客户端 IP，仅用于应用层限流的粗粒度分桶。
 *
 * 安全说明：X-Forwarded-For 是普通请求头，任何客户端都能自行伪造。
 * 直连部署时绝不能把「按 IP 限流」当成可靠防线：攻击者换一个 XFF 就能重置计数。
 * 因此 /api/chat 另设固定 key 的「全局总闸」，保证打到 AI 上游的总量始终有上限；
 * 公网部署还应在 CDN / 网关层按真实连接 IP 做限流（见 DEPLOY_ROADMAP.md）。
 *
 * 部署在可信反向代理之后时，配置 TRUST_PROXY_HOPS=<反代层数>：
 * 反代会把真实 IP 追加到 XFF 末尾，取倒数第 hops 个地址才是真实客户端 IP，
 * 取第一个反而可能拿到客户端自带的伪造值。
 */
export function getClientIp(req: NextRequest): string {
  const hops = Math.max(0, Number(process.env.TRUST_PROXY_HOPS || 0) || 0);
  const chain = (req.headers.get('x-forwarded-for') || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (chain.length) {
    if (hops > 0) {
      const idx = chain.length - hops;
      if (idx >= 0 && chain[idx]) return chain[idx];
    }
    return chain[0];
  }
  return req.headers.get('x-real-ip') || 'unknown';
}
