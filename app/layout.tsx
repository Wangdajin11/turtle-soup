import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: '海龟汤 - AI推理游戏',
  description: 'AI生成的海龟汤推理游戏，提问、解锁线索、还原真相，体验沉浸式解谜乐趣',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: '海龟汤',
    statusBarStyle: 'black-translucent',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f0f14',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-[#0f0f14]">
        <header className="border-b border-[#232332] bg-[#0f0f14]/80 backdrop-blur sticky top-0 z-50">
          <div className="max-w-6xl mx-auto px-4 py-3 md:py-4 flex items-center justify-between">
            <Link href="/" className="text-xl font-bold text-[#6366f1]">
              海龟汤
            </Link>
            <nav className="flex gap-4 md:gap-6">
              <Link href="/" className="text-sm md:text-base text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
                开始游戏
              </Link>
              <Link href="/library" className="text-sm md:text-base text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
                题库
              </Link>
              <Link href="/create" className="text-sm md:text-base text-[#9898b0] hover:text-[#e8e8f0] transition-colors">
                发布谜题
              </Link>
            </nav>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-4 py-6 md:py-8 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {children}
        </main>
        <footer className="border-t border-[#232332] mt-10">
          <div className="max-w-6xl mx-auto px-4 py-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#6b6b80]">
            <span>© 2026 海龟汤</span>
            <Link href="/privacy" className="hover:text-[#e8e8f0] transition-colors">
              隐私与内容说明
            </Link>
            <span>部分谜题由 AI 生成，已在题目上标注</span>
            <span>文字推理 · 含悬疑情节 · 建议 16 岁以上游玩</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
