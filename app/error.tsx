'use client';

import { useEffect } from 'react';

/**
 * 全局错误边界：任何页面渲染 / 数据请求抛错时兜底，避免真机白屏。
 * 平台把「打不开」列为驳回首因，这里必须给一个能继续操作出口。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[ui] 页面异常：', error);
  }, [error]);

  return (
    <div className="max-w-lg mx-auto py-20 text-center space-y-4">
      <h1 className="text-2xl font-bold text-[#e8e8f0]">出了点问题</h1>
      <p className="text-sm text-[#9898b0]">
        页面加载失败，可能是网络波动或服务暂时不可用。你的对局进度已保存在服务端，重试不会丢失。
      </p>
      <div className="flex gap-3 justify-center">
        <button onClick={reset} className="btn-primary">
          重新加载
        </button>
        <a
          href="/"
          className="px-4 py-2 rounded-lg border border-[#232332] text-[#9898b0] hover:text-[#e8e8f0] transition-colors"
        >
          返回首页
        </a>
      </div>
    </div>
  );
}
