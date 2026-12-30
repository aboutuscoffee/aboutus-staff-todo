import { useState } from 'react';
import DateBadge from './DateBadge';
import PriorityBadge from './PriorityBadge';
import TaskLinks from './TaskLinks';
import { dlClass } from '../../utils';

const DEFAULT_REQUEST = 'このタスクの確認をお願いします。';

function Dialog({ onClose, children }) {
  return (
    <div className="fixed inset-0 bg-black/35 flex items-center justify-center z-50" onClick={onClose}>
      <div className="w-[320px] max-h-[80vh] overflow-y-auto bg-white rounded-2xl px-[20px] py-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

const primaryBtn = 'flex-1 py-2 rounded-md bg-stone-900 text-white text-sm font-medium disabled:opacity-50';
const secondaryBtn = 'flex-1 py-2 rounded-md border border-stone-300 bg-white text-sm';
const textareaCls = 'w-full px-[9px] py-1.5 rounded-md border border-stone-300 text-[13px] mb-3 resize-none';

// スタッフ側：依頼するかの確認 → コメント入力 → 送信
export function ReviewRequestDialog({ task, onSubmit, onClose }) {
  const [writing, setWriting] = useState(false);
  const [comment, setComment] = useState(DEFAULT_REQUEST);
  const [sending, setSending] = useState(false);

  const submit = async () => {
    setSending(true);
    if (!(await onSubmit(comment.trim()))) setSending(false);
  };

  return (
    <Dialog onClose={onClose}>
      <div className="text-sm font-semibold mb-2">{writing ? '確認依頼のコメント' : 'オーナーに確認を依頼しますか？'}</div>
      <div className="text-[13px] text-stone-600 break-words mb-3">「{task.text}」</div>
      {writing && (
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={5} autoFocus aria-label="確認依頼のコメント" className={textareaCls} />
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className={secondaryBtn}>キャンセル</button>
        {writing
          ? <button type="button" onClick={submit} disabled={sending} className={primaryBtn}>送信</button>
          : <button type="button" onClick={() => setWriting(true)} className={primaryBtn}>依頼する</button>}
      </div>
    </Dialog>
  );
}

// オーナー側：差し戻しコメントの入力（空でも差し戻せる）
export function ReviewReturnDialog({ task, staffName, onSubmit, onClose }) {
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async () => {
    setSending(true);
    if (!(await onSubmit(comment.trim()))) setSending(false);
  };

  return (
    <Dialog onClose={onClose}>
      <div className="text-sm font-semibold mb-2">{staffName}さんに差し戻す</div>
      <div className="text-[13px] text-stone-600 break-words mb-3">「{task.text}」</div>
      <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={4} autoFocus placeholder="直してほしい点など（なくても差し戻せます）" aria-label="差し戻しのコメント" className={textareaCls} />
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className={secondaryBtn}>キャンセル</button>
        <button type="button" onClick={submit} disabled={sending} className={primaryBtn}>差し戻す</button>
      </div>
    </Dialog>
  );
}

export function ReviewActions({ onConfirm, onReturn, onLater }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" onClick={onConfirm} className="px-2.5 py-1.5 rounded-md bg-stone-900 text-white text-xs whitespace-nowrap">確認した</button>
      <button type="button" onClick={onReturn} className="px-2.5 py-1.5 rounded-md border border-stone-300 bg-white text-xs whitespace-nowrap">差し戻し</button>
      {onLater && <button type="button" onClick={onLater} className="px-2.5 py-1.5 rounded-md border border-stone-300 bg-white text-xs whitespace-nowrap">後で確認する</button>}
    </div>
  );
}

// オーナー側：届いている確認依頼のポップアップ
export function ReviewInboxModal({ tasks, staff, onConfirm, onReturn, onLater, onClose }) {
  if (tasks.length === 0) return null;
  return (
    <Dialog onClose={onClose}>
      <div className="text-sm font-semibold mb-3">📝 タスクの確認依頼</div>
      {tasks.map((t) => (
        <div key={t.id} className="rounded-md border border-[#CECBF6] bg-[#EEEDFE] p-[10px_12px] mb-1.5">
          <div className="text-[13px] break-words">{t.text}</div>
          <div className="text-[11px] text-stone-500 mt-0.5">{staff.find((s) => s.key === t.staff_key)?.name || ''}さんからの確認依頼</div>
          {t.review_comment && <p className="text-[13px] text-stone-700 whitespace-pre-wrap break-words mt-2">{t.review_comment}</p>}
          <TaskLinks comment={t.review_comment} className="mt-2" />
          {t.comment && <p className="text-[11px] text-stone-500 whitespace-pre-wrap break-words mt-2">タスクのコメント：{t.comment}</p>}
          <TaskLinks comment={t.comment} className="mt-2" />
          <div className="flex flex-wrap gap-1 my-2">
            <PriorityBadge priority={t.priority} />
            <DateBadge date={t.deadline} prefix="期限" cls={dlClass(t.deadline, false)} />
          </div>
          <ReviewActions onConfirm={() => onConfirm(t)} onReturn={() => onReturn(t)} onLater={() => onLater(t)} />
        </div>
      ))}
      {tasks.length > 1 && (
        <button type="button" onClick={onClose} className="w-full py-2 rounded-md border border-stone-300 bg-white text-sm mt-1">すべて後で確認する</button>
      )}
    </Dialog>
  );
}
