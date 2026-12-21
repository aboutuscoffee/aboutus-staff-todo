import { addDays } from './recurrence';
import { findRole } from './permissions';

// 作業ボード（不定期作業のテンプレートと案件）の共通処理

export const WORK_MODES = [
  { v: 'auto', l: '自動（手の空いている人）' },
  { v: 'fixed', l: '担当者を固定' },
  { v: 'request', l: '指名して依頼' },
  { v: 'open', l: '募集する' },
];
export const workModeLabel = (v) => WORK_MODES.find((m) => m.v === v)?.l || '';

// タスク名は「【案件名】作業名」で保存し、個人ページでもどの案件の作業か分かるようにする
export const workText = (projectName, title) => `【${projectName}】${title}`;
export const stripProject = (text) => String(text || '').replace(/^【[^】]*】/, '');
export const replaceProjectName = (text, newName) => workText(newName, stripProject(text));

// 作業ボードで選べるスタッフ（在籍中・並び順どおり）
export function selectableStaff(staff) {
  return staff.filter((s) => s.is_active).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

// 担当中（未完了）のタスク数
export function openLoad(tasks, staffKey) {
  return tasks.filter((t) => t.staff_key === staffKey && !t.done).length;
}

// テンプレートと基準日から、作られる作業と担当の案を出す。
// assign: { type: 'assign' | 'request' | 'open', key, targets }
export function planWork(template, baseDate, staff, roles, tasks, todayStr) {
  const pool = selectableStaff(staff);
  const activeKeys = pool.map((s) => s.key);
  // 自動で振るときの既定の候補：オーナーを除いた在籍スタッフ
  const defaultAuto = pool.filter((s) => !findRole(roles, s.role)?.is_owner).map((s) => s.key);
  const loads = {};
  activeKeys.forEach((k) => { loads[k] = openLoad(tasks, k); });

  return (template?.steps || []).map((st, i) => {
    const chosen = (st.staff_keys || []).filter((k) => activeKeys.includes(k));
    const deadline = baseDate ? addDays(baseDate, -(Number(st.offset) || 0)) : todayStr;
    let assign;
    if (st.mode === 'fixed' && chosen[0]) {
      assign = { type: 'assign', key: chosen[0], targets: [] };
      loads[chosen[0]] += 1;
    } else if (st.mode === 'request' && chosen[0]) {
      assign = { type: 'request', key: chosen[0], targets: [] };
    } else if (st.mode === 'open') {
      assign = { type: 'open', key: '', targets: chosen };
    } else {
      const cands = chosen.length ? chosen : defaultAuto;
      const key = [...cands].sort((a, b) => loads[a] - loads[b] || cands.indexOf(a) - cands.indexOf(b))[0];
      if (key) {
        loads[key] += 1;
        assign = { type: 'assign', key, targets: [] };
      } else {
        assign = { type: 'open', key: '', targets: [] };
      }
    }
    return { title: st.title, order: i, deadline, assign };
  });
}

// 案件にひも付くタスク・募集タスクを、作業ボードで扱いやすい形にまとめる
export function projectItems(projectId, tasks, poolTasks) {
  const items = [
    ...tasks.filter((t) => t.work_project_id === projectId).map((t) => ({
      kind: 'task',
      id: t.id,
      row: t,
      title: stripProject(t.text),
      deadline: t.deadline,
      order: t.work_order ?? 999,
      staffKey: t.staff_key,
      state: t.done ? 'done' : t.pending_approval ? 'pending' : t.status === 'review' ? 'review' : 'doing',
    })),
    ...poolTasks.filter((p) => p.work_project_id === projectId).map((p) => ({
      kind: 'pool',
      id: p.id,
      row: p,
      title: stripProject(p.text),
      deadline: p.deadline,
      order: p.work_order ?? 999,
      staffKey: '',
      targets: p.target_keys || [],
      state: 'open',
    })),
  ];
  return items.sort((a, b) => a.order - b.order || String(a.deadline || '').localeCompare(String(b.deadline || '')));
}

export function projectProgress(items) {
  const total = items.length;
  const done = items.filter((i) => i.state === 'done').length;
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0, finished: total > 0 && done === total };
}

// 今の担当の状態を、担当の選択欄の値に変換する
export function itemAssign(item) {
  if (item.kind === 'pool') return { type: 'open', key: '', targets: item.targets || [] };
  return { type: item.state === 'pending' ? 'request' : 'assign', key: item.staffKey, targets: [] };
}
