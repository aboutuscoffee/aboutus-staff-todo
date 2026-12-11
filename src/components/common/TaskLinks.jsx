// タスクのコメントに入っているURLを、タップして開けるボタンにする
// （発注表の「お願い」から届いたタスクは、発注リストのページに直接飛べる）
const URL_RE = /https?:\/\/[^\s　]+/g;

function labelOf(url) {
  if (/\/aboutus-order-sheet\/#\/list/.test(url)) return '発注リストを開く';
  if (/\/aboutus-order-sheet\/#\/proposals/.test(url)) return '発注表の「検討」を開く';
  return 'リンクを開く';
}

export default function TaskLinks({ comment, className = '' }) {
  const urls = [...new Set((comment || '').match(URL_RE) || [])];
  if (urls.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {urls.map((u) => (
        <a
          key={u}
          href={u}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-stone-800 bg-white text-stone-800 text-[13px] no-underline"
        >
          {labelOf(u)} ›
        </a>
      ))}
    </div>
  );
}
