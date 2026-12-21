import { MEMO_TYPES } from '../../lib/db';
import { fmtTime } from './NotificationPanel';

// 保存されている文面「〇〇さんへメモを送信しました: 本文」「〇〇さんからのメモ: 本文」を
// 見出しと本文に分ける（自分用メモは見出しなし）
function splitMemo(message) {
  const m = message.match(/^(.+?さんへメモを送信しました|.+?さんからのメモ): ?([\s\S]*)$/);
  if (!m) return { head: null, body: message };
  return { head: `${m[1]}：`, body: m[2] };
}

function MemoRow({ n, onDelete, onRetract }) {
  const isSent = n.type === 'memo_sent';
  const { head, body } = splitMemo(n.message);
  const canRetract = isSent && n.related_id;
  return (
    <div className="px-4 py-3 border-b border-stone-100 flex gap-2.5 items-start">
      <span className="text-sm flex-shrink-0">{isSent ? '📤' : '💬'}</span>
      <div className="min-w-0 flex-1">
        {head && <p className="text-[11px] text-stone-500 break-words">{head}</p>}
        <p className={`text-[13px] text-stone-700 break-words whitespace-pre-wrap${head ? ' mt-0.5' : ''}`}>{body}</p>
        <p className="text-[11px] text-stone-400 mt-1">{fmtTime(n.created_at)}</p>
      </div>
      {canRetract ? (
        <button type="button" onClick={onRetract} className="text-stone-300 hover:text-[#E24B4A] px-1 text-[10px] flex-shrink-0 whitespace-nowrap">取り消す</button>
      ) : (
        <button type="button" onClick={onDelete} className="text-stone-300 hover:text-[#E24B4A] px-1 text-xs flex-shrink-0">✕</button>
      )}
    </div>
  );
}

export default function MemoPanel({ open, onClose, notifications, onDeleteNotification, onOpenMemoCompose, onRetractMemo }) {
  if (!open) return null;

  const memos = notifications.filter((n) => MEMO_TYPES.includes(n.type));

  const retract = (n) => {
    if (window.confirm('このメモを取り消しますか？相手のメモからも削除されます。')) onRetractMemo(n.id, n.related_id);
  };

  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div className="fixed inset-0 bg-black/30" />
      {/* カレンダーと同じ大きめのポップアップ */}
      <div
        className="fixed inset-x-2 bottom-4 sm:inset-x-8 md:inset-x-20 bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        style={{ top: 'max(2.75rem, env(safe-area-inset-top))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between flex-shrink-0">
          <span className="text-sm font-semibold">💬 メモ</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onOpenMemoCompose} className="px-2.5 py-1 rounded-md bg-stone-900 text-white text-[11px]">＋ メモを書く</button>
            <button type="button" onClick={onClose} className="text-stone-400 hover:text-stone-900 text-lg leading-none px-1">✕</button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {memos.length === 0 ? (
            <p className="text-xs text-stone-400 text-center py-6">メモはありません</p>
          ) : memos.map((n) => <MemoRow key={n.id} n={n} onDelete={() => onDeleteNotification(n.id)} onRetract={() => retract(n)} />)}
          <p className="text-[10px] text-stone-400 text-center py-3">受け取ったメモは2週間で自動的に消えます</p>
        </div>
      </div>
    </div>
  );
}
