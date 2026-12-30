import { useEffect, useRef } from 'react';
import { fetchAll, fetchNotifications } from './db';
import { writeState } from './supabase';
import { isoDate, today } from '../utils';

const MIN_INTERVAL_MS = 15000;
const MAX_TRIES = 3;

function isTyping() {
  const el = document.activeElement;
  return !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(el.type)));
}

// アプリに戻ってきたときに、最新のデータを読み込み直す
export function useAutoRefresh(staffKey, onLoaded) {
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  useEffect(() => {
    if (!staffKey) return undefined;
    let cancelled = false;
    let running = false;
    let lastAt = Date.now();

    const refresh = async () => {
      if (document.visibilityState !== 'visible' || running || Date.now() - lastAt < MIN_INTERVAL_MS) return;
      // 「今日」は読み込み時に決まるため、日付が変わっていたら画面ごと読み込み直す（入力欄が開いているときは避ける）
      if (isoDate(new Date()) !== today && !isTyping() && !document.querySelector('textarea, [contenteditable="true"], .fixed input')) {
        window.location.reload();
        return;
      }
      running = true;
      lastAt = Date.now();
      try {
        for (let i = 0; i < MAX_TRIES && !cancelled; i += 1) {
          const before = writeState();
          const [data, notifications] = await Promise.all([fetchAll(), fetchNotifications(staffKey)]);
          const after = writeState();
          // 読み込み中に保存が重なったら、古い内容で上書きしないよう読み込み直す
          if (before.pending === 0 && after.pending === 0 && before.count === after.count) {
            if (!cancelled) onLoadedRef.current(data, notifications);
            return;
          }
        }
      } catch {
        // 通信できないときは、今の表示のままにして次に戻ってきたときにまた試す
        lastAt = 0;
      } finally {
        running = false;
      }
    };

    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [staffKey]);
}
