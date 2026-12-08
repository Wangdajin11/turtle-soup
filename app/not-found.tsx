import Link from 'next/link';

/** 404：谜题被下架 / 链接写错时给出明确出口，而不是浏览器默认页 */
export default function NotFound() {
  return (
    <div className="max-w-lg mx-auto py-20 text-center space-y-4">
      <h1 className="text-2xl font-bold text-[#e8e8f0]">没有找到这个页面</h1>
      <p className="text-sm text-[#9898b0]">
        这道谜题可能已被作者删除，或正在复核中。去题库换一道试试？
      </p>
      <div className="flex gap-3 justify-center">
        <Link href="/library" className="btn-primary">
          去题库
        </Link>
        <Link
          href="/"
          className="px-4 py-2 rounded-lg border border-[#232332] text-[#9898b0] hover:text-[#e8e8f0] transition-colors"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
