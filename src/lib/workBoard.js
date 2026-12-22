import { addDays } from './recurrence';
import { findRole } from './permissions';
import { STORE_INFO, STORE_KEYS } from '../constants';

// 作業ボード（不定期作業のテンプレートと案件）の共通処理

// 担当者が決まる作業（自動・固定）は、すべて通常の依頼タスク（受け取り承認あり）として届く
export const WORK_MODES = [
  { v: 'auto', l: '自動で依頼（手の空いている人）' },
  { v: 'fixed', l: '担当者を決めて依頼' },
  { v: 'open', l: '複数人に依頼（早い者勝ち）' },
];
// 以前の「指名して依頼」は「担当者を決めて依頼」と同じ扱い
export const workModeLabel = (v) => WORK_MODES.find((m) => m.v === (v === 'request' ? 'fixed' : v))?.l || '';

// 店舗別作業：テンプレートで「店舗別作業」をオンにすると、次の2つを設定できる
//   重複作業     : 共通の作業のうち dup: true のもの。生成時に選んだ店舗ごとに「作業名（店舗名）」で作る
//   店舗だけの作業: store を持つ作業。生成時にその店舗を選んだときだけ作る
// 生成時に店舗を1つも選ばなければ、重複作業は共通の作業として1つだけ作り、店舗だけの作業は作らない
// 「店舗別作業」はデータベースに別の項目を持たず、重複作業か店舗だけの作業が1つでもあればオンとみなす
export const hasStoreSteps = (template) => (template?.steps || []).some((s) => s.dup || s.store);
export const commonSteps = (template) => (template?.steps || []).filter((s) => !s.store);
export const storeOnlySteps = (template, store) => (template?.steps || []).filter((s) => s.store === store);
export { STORE_INFO, STORE_KEYS };
const storeLabel = (k) => STORE_INFO[k]?.label || k;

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

// テンプレートと基準日、選んだ店舗から、作られる作業と担当の案を出す。
// 店舗ごとの作業は「作業名（伏見店）」として店舗の数だけ展開し、担当・候補はその店舗のスタッフから選ぶ。
// assign: { type: 'request' | 'open', key, targets }
export function planWork(template, baseDate, staff, roles, tasks, todayStr, stores = []) {
  const pool = selectableStaff(staff);
  const activeKeys = pool.map((s) => s.key);
  const storeOf = (k) => pool.find((s) => s.key === k)?.stores || [];
  // 自動で振るときの既定の候補：オーナーを除いた在籍スタッフ
  const defaultAuto = pool.filter((s) => !findRole(roles, s.role)?.is_owner).map((s) => s.key);
  const loads = {};
  activeKeys.forEach((k) => { loads[k] = openLoad(tasks, k); });

  // 作業を店舗ごとに展開する
  const expanded = [];
  const storeWork = hasStoreSteps(template);
  const steps = template?.steps || [];
  // 共通の作業（重複作業を含む）を先に、店舗だけの作業をそのあとに並べる
  steps.forEach((st, si) => {
    if (st.store) return;
    if (storeWork && st.dup && stores.length) stores.forEach((k) => expanded.push({ st, si, store: k }));
    else expanded.push({ st, si, store: null });
  });
  if (storeWork) {
    stores.forEach((k) => steps.forEach((st, si) => { if (st.store === k) expanded.push({ st, si, store: k }); }));
  }

  return expanded.map(({ st, si, store }, i) => {
    // 重複作業で店舗ごとに担当者を決めてあれば、その店舗の分だけを使う（両店舗所属の人も片方だけにできる）
    const perStore = !!(store && st.dup && st.store_staff);
    const chosen = (perStore ? (st.store_staff[store] || []) : (st.staff_keys || [])).filter((k) => activeKeys.includes(k));
    // 店舗の作業は、その店舗に所属する人を優先する
    const inStore = (keys) => (store ? keys.filter((k) => storeOf(k).includes(store)) : keys);
    const chosenHere = perStore ? chosen : (inStore(chosen).length ? inStore(chosen) : chosen);
    const deadline = baseDate ? addDays(baseDate, -(Number(st.offset) || 0)) : todayStr;
    let assign;
    if (st.mode === 'fixed' || st.mode === 'request') {
      // 担当者を決めて依頼：テンプレートで決めた人。決めていなければ未選択にして、生成画面で選んでもらう
      assign = { type: 'request', key: chosenHere[0] || '', targets: [] };
      if (chosenHere[0]) loads[chosenHere[0]] += 1;
    } else if (st.mode === 'open') {
      assign = { type: 'open', key: '', targets: chosen.length ? chosenHere : (store ? inStore(defaultAuto) : []) };
    } else {
      const cands = chosenHere.length ? chosenHere : (inStore(defaultAuto).length ? inStore(defaultAuto) : defaultAuto);
      const key = [...cands].sort((a, b) => loads[a] - loads[b] || cands.indexOf(a) - cands.indexOf(b))[0];
      if (key) {
        loads[key] += 1;
        assign = { type: 'request', key, targets: [] };
      } else {
        assign = { type: 'open', key: '', targets: [] };
      }
    }
    const title = store ? `${st.title}（${storeLabel(store)}）` : st.title;
    const fixed = st.mode === 'fixed' || st.mode === 'request';
    // 重複作業で店舗ごとに通知先を決めてあれば、その店舗の分だけに知らせる
    const notifyKeys = (store && st.dup && st.store_notify ? st.store_notify[store] : st.notify_keys) || [];
    return { key: `${si}-${store || ''}`, title, order: i, deadline, assign, fixed, notifyKeys };
  });
}

// 全部のタスクが完了した日（完了日のうち一番遅い日）
export function finishedDate(items) {
  const dates = items.map((i) => i.row.done_date).filter(Boolean).sort();
  return dates[dates.length - 1] || null;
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
  return { type: 'request', key: item.staffKey, targets: [] };
}
