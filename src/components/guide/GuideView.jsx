import { useState } from 'react';
import { GUIDE_SECTIONS } from './guideContent';

// **太字** だけを使える簡単な文章表示
function Text({ children }) {
  return children.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i} className="font-semibold text-stone-900">{part}</b> : part));
}

function Block({ b }) {
  if (b.h) return <h3 className="text-[14px] font-semibold text-stone-900 mt-5 mb-1.5 first:mt-0">{b.h}</h3>;
  if (b.p) return <p className="mb-2"><Text>{b.p}</Text></p>;
  if (b.note) return <p className="mb-2 px-3 py-2 rounded-md bg-[#F5F3EE] text-[12px]"><Text>{b.note}</Text></p>;
  if (b.ul || b.ol) {
    const List = b.ol ? 'ol' : 'ul';
    return (
      <List className={`mb-2 pl-5 flex flex-col gap-1 ${b.ol ? 'list-decimal' : 'list-disc'}`}>
        {(b.ol || b.ul).map((t) => <li key={t}><Text>{t}</Text></li>)}
      </List>
    );
  }
  if (b.img) return <img src={b.img} alt={b.alt} className="block w-full max-w-[300px] rounded-lg border border-stone-200 my-3" />;
  if (b.video) {
    return (
      <video
        src={b.video} poster={b.poster} aria-label={b.alt} controls muted playsInline preload="none"
        width="600" height="952" className="block w-full max-w-[300px] h-auto rounded-lg border border-stone-200 my-3"
      />
    );
  }
  return null;
}

// 使い方ガイド。画像と動画は、開いた項目の分だけ読み込む
export default function GuideView() {
  const [openIds, setOpenIds] = useState([]);
  const toggle = (id) => setOpenIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <div className="max-w-[640px]">
      <div className="text-[15px] font-semibold mb-1">📖 使い方ガイド</div>
      <p className="text-xs text-stone-500 mb-3">見たい項目を押すと開きます。画像と動画の名前やタスクは見本です。</p>
      {GUIDE_SECTIONS.map((s, i) => {
        const open = openIds.includes(s.id);
        return (
          <section key={s.id} className="rounded-2xl border border-stone-100 bg-white mb-2 overflow-hidden">
            <button type="button" onClick={() => toggle(s.id)} aria-expanded={open} className="w-full flex items-center gap-3 px-4 py-3 text-left">
              <span className="text-[13px] font-semibold text-[#1D9E75] w-5 flex-shrink-0">{i + 1}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold">{s.title}</span>
                <span className="block text-[11px] text-stone-500 mt-0.5">{s.summary}</span>
              </span>
              <span className="text-stone-400 text-xs flex-shrink-0">{open ? '▲' : '▼'}</span>
            </button>
            {open && (
              <div className="px-4 pb-4 pt-3 border-t border-stone-100 text-[13px] leading-relaxed text-stone-700">
                {s.blocks.map((b, j) => <Block key={j} b={b} />)}
                <button type="button" onClick={() => toggle(s.id)} className="mt-2 px-3 py-1.5 rounded-md border border-stone-300 bg-white text-xs text-stone-600">閉じる</button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
