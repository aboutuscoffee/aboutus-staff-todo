import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error('Supabase 環境変数が設定されていません。.env を確認してください。');
}

// 保存中・保存済みの回数を数えておき、自動更新が古い内容で上書きするのを防ぐ（useAutoRefresh で使う）
let pendingWrites = 0;
let writeCount = 0;
export const writeState = () => ({ pending: pendingWrites, count: writeCount });

async function trackedFetch(input, init) {
  const method = (init?.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || !String(input?.url || input).includes('/rest/v1/')) return fetch(input, init);
  pendingWrites += 1;
  try {
    return await fetch(input, init);
  } finally {
    pendingWrites -= 1;
    writeCount += 1;
  }
}

export const supabase = createClient(url, key, { global: { fetch: trackedFetch } });
