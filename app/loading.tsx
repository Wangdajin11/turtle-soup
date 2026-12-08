/** 路由级加载态：首屏与跳转时不出现空白页 */
export default function Loading() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="typing-dot"></div>
      <div className="typing-dot"></div>
      <div className="typing-dot"></div>
    </div>
  );
}
