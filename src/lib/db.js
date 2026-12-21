import { supabase } from './supabase';
import { fourMoAgo, isoDate } from '../utils';

function stripMeta(obj) {
  const { updated_at, ...rest } = obj;
  return rest;
}

export async function fetchAll() {
  const [staff, roles, tasks, poolTasks, goals, goalInitiatives, goalMilestones, storeTodos, storeWeeklyTasks, recurringTasks, dailyChecklistItems, dailyChecklistChecks, evalRecords, monthlyEvalRecords, storeMonthNotes, trainingProgress, manualCategories, manuals, linkCategories, links, workTemplates, workProjects] = await Promise.all([
    supabase.from('staff').select('*').order('sort_order'),
    supabase.from('roles').select('*'),
    supabase.from('tasks').select('*'),
    supabase.from('pool_tasks').select('*'),
    supabase.from('goals').select('*').order('sort_order'),
    supabase.from('goal_initiatives').select('*').order('sort_order'),
    supabase.from('goal_milestones').select('*').order('sort_order'),
    supabase.from('store_todos').select('*').order('sort_order'),
    supabase.from('store_weekly_tasks').select('*').order('sort_order'),
    supabase.from('recurring_tasks').select('*'),
    supabase.from('daily_checklist_items').select('*').order('sort_order'),
    supabase.from('daily_checklist_checks').select('*'),
    supabase.from('eval_records').select('*').order('date'),
    supabase.from('monthly_eval_records').select('*'),
    supabase.from('store_month_notes').select('*'),
    supabase.from('training_progress').select('*'),
    supabase.from('manual_categories').select('*').order('sort_order'),
    supabase.from('manuals').select('*').order('sort_order'),
    supabase.from('link_categories').select('*').order('sort_order'),
    supabase.from('links').select('*').order('sort_order'),
    supabase.from('work_templates').select('*').order('sort_order'),
    supabase.from('work_projects').select('*').order('created_at'),
  ]);

  for (const res of [staff, roles, tasks, poolTasks, goals, goalInitiatives, goalMilestones, storeTodos, storeWeeklyTasks, recurringTasks, dailyChecklistItems, dailyChecklistChecks, evalRecords, monthlyEvalRecords, storeMonthNotes, trainingProgress, manualCategories, manuals]) {
    if (res.error) throw new Error(res.error.message);
  }

  // 完了から4ヶ月以上経過したタスクは読み込み時に削除する
  const staleIds = (tasks.data ?? [])
    .filter((t) => t.done && t.done_date && t.done_date <= fourMoAgo)
    .map((t) => t.id);
  const freshTasks = (tasks.data ?? []).filter((t) => !staleIds.includes(t.id));
  if (staleIds.length) {
    supabase.from('tasks').delete().in('id', staleIds);
  }

  // 前日以前のデイリーチェックは読み込み時に削除する（毎日リセットするため）
  const todayStr = isoDate(new Date());
  const staleCheckIds = (dailyChecklistChecks.data ?? [])
    .filter((c) => c.date < todayStr)
    .map((c) => c.id);
  const freshChecks = (dailyChecklistChecks.data ?? []).filter((c) => !staleCheckIds.includes(c.id));
  if (staleCheckIds.length) {
    supabase.from('daily_checklist_checks').delete().in('id', staleCheckIds);
  }

  return {
    staff: staff.data ?? [],
    roles: roles.data ?? [],
    tasks: freshTasks,
    poolTasks: poolTasks.data ?? [],
    goals: goals.data ?? [],
    goalInitiatives: goalInitiatives.data ?? [],
    goalMilestones: goalMilestones.data ?? [],
    storeTodos: storeTodos.data ?? [],
    storeWeeklyTasks: storeWeeklyTasks.data ?? [],
    recurringTasks: recurringTasks.data ?? [],
    dailyChecklistItems: dailyChecklistItems.data ?? [],
    dailyChecklistChecks: freshChecks,
    evalRecords: evalRecords.data ?? [],
    monthlyEvalRecords: monthlyEvalRecords.data ?? [],
    storeMonthNotes: storeMonthNotes.data ?? [],
    trainingProgress: trainingProgress.data ?? [],
    manualCategories: manualCategories.data ?? [],
    manuals: manuals.data ?? [],
    // リンク一覧のテーブルが未作成でもアプリ全体は動くようにする
    linkCategories: linkCategories.error ? [] : (linkCategories.data ?? []),
    links: links.error ? [] : (links.data ?? []),
    // 作業ボードのテーブルが未作成でもアプリ全体は動くようにする
    workTemplates: workTemplates.error ? [] : (workTemplates.data ?? []),
    workProjects: workProjects.error ? [] : (workProjects.data ?? []),
    workBoardReady: !workTemplates.error && !workProjects.error,
  };
}

export async function upsertItem(table, item, pk = 'id') {
  const clean = stripMeta(item);
  const idVal = clean[pk];
  if (idVal != null) {
    const { [pk]: _omit, ...fields } = clean;
    const { data, error } = await supabase.from(table).update(fields).eq(pk, idVal).select();
    if (error) throw new Error(error.message);
    if (data && data.length > 0) return data[0];
    // pk was pre-assigned client-side (e.g. new staff/role) but no row exists yet — insert it
    const { data: inserted, error: insertError } = await supabase.from(table).insert(clean).select().single();
    if (insertError) throw new Error(insertError.message);
    return inserted;
  }
  const { data, error } = await supabase.from(table).insert(clean).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteItem(table, id, pk = 'id') {
  const { error } = await supabase.from(table).delete().eq(pk, id);
  if (error) throw new Error(error.message);
}

export async function renameWithTimestamp(table, id, fields) {
  const { data, error } = await supabase.from(table).update({ ...fields, edited_at: new Date().toISOString() }).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchNotifications(staffKey) {
  // メモ（受け取ったメモ・送ったメモの控え）は1ヶ月経過したら自動削除する
  const oneMonthAgo = new Date();
  oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
  await supabase.from('notifications').delete().eq('staff_key', staffKey).in('type', MEMO_TYPES).lt('created_at', oneMonthAgo.toISOString());

  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('staff_key', staffKey)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export const MEMO_TYPES = ['memo', 'memo_sent'];

// kind: 'memo' ならメモだけ、'alert' ならメモ以外の通知だけを既読にする
export async function markNotificationsRead(staffKey, kind) {
  let q = supabase
    .from('notifications')
    .update({ read: true })
    .eq('staff_key', staffKey)
    .eq('read', false);
  if (kind === 'memo') q = q.in('type', MEMO_TYPES);
  if (kind === 'alert') q = q.not('type', 'in', `(${MEMO_TYPES.join(',')})`);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

export async function deleteNotification(id) {
  const { error } = await supabase.from('notifications').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function clearNotifications(staffKey) {
  // メモ（受け取ったメモ・送ったメモの控え）は残し、通知だけを削除する
  const { error } = await supabase.from('notifications').delete().eq('staff_key', staffKey).not('type', 'in', `(${MEMO_TYPES.join(',')})`);
  if (error) throw new Error(error.message);
}

export async function addToReadBy(dateStr, storeKey, name) {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const getRes = await fetch(
    `${url}/rest/v1/sales_reports?select=read_by&store_id=eq.${storeKey}&date=eq.${dateStr}&limit=1`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store' }
  );
  if (!getRes.ok) return;
  const rows = await getRes.json();
  const current = Array.isArray(rows[0]?.read_by) ? rows[0].read_by : [];
  if (current.includes(name)) return;
  await fetch(
    `${url}/rest/v1/sales_reports?date=eq.${dateStr}&store_id=eq.${storeKey}`,
    {
      method: 'PATCH',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ read_by: [...current, name] }),
      cache: 'no-store',
    }
  );
}

export async function getYesterdayReport(storeKey) {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const res = await fetch(
    `${url}/rest/v1/sales_reports?select=date,read_by,sales,diary,closed&store_id=eq.${storeKey}&date=eq.${dateStr}&limit=1`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store' }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return rows[0] ?? null;
}

// Supabase Storage rejects object keys containing non-ASCII characters (e.g. Japanese filenames),
// so the storage path uses only the file extension; the original name is kept separately for display.
function safeExt(filename) {
  const m = /\.[a-zA-Z0-9]+$/.exec(filename);
  return m ? m[0].toLowerCase() : '';
}

export async function uploadMeetingPdf(storeKey, ym, file) {
  const path = `${storeKey}/${ym}-${Date.now()}${safeExt(file.name)}`;
  const { error } = await supabase.storage.from('meeting-records').upload(path, file);
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from('meeting-records').getPublicUrl(path);
  return { url: data.publicUrl, name: file.name };
}

export async function uploadManualPdf(categoryId, file) {
  const path = `${categoryId}/${Date.now()}${safeExt(file.name)}`;
  const { error } = await supabase.storage.from('manuals').upload(path, file);
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from('manuals').getPublicUrl(path);
  return data.publicUrl;
}

export async function uploadLinkPdf(categoryId, file) {
  const path = `links/${categoryId}/${Date.now()}${safeExt(file.name)}`;
  const { error } = await supabase.storage.from('manuals').upload(path, file);
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from('manuals').getPublicUrl(path);
  return data.publicUrl;
}


