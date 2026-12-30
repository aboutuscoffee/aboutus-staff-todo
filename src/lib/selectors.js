import { monthKeyRange, today } from '../utils';
import { findRole, canViewTask, isOwnerRole } from './permissions';
import { STORE_KEYS } from '../constants';
import { TRAINING_TOTAL, ONLINE_STORE_MODULE, ADVANCED_TRAINING_GROUP, ADVANCED_GROUP_INDEX, advancedFinalCheckId } from './trainingData';

const PRIORITY_RANK = { high: 0, mid: 1, low: 2 };

function cmpDate(da, db) {
  da = da || '';
  db = db || '';
  if (da === db) return 0;
  return da < db ? -1 : 1;
}

export function taskCompare(criterion) {
  return (a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (criterion === 'priority') {
      const pa = PRIORITY_RANK[a.priority] ?? 1;
      const pb = PRIORITY_RANK[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
    } else if (criterion === 'workdate') {
      const c = cmpDate(a.workdate, b.workdate);
      if (c !== 0) return c;
    } else {
      const c = cmpDate(a.deadline, b.deadline);
      if (c !== 0) return c;
    }
    const c2 = cmpDate(a.deadline, b.deadline);
    if (c2 !== 0) return c2;
    return (a.duty || '').localeCompare(b.duty || '');
  };
}

export function sortTasks(tasks, criterion = 'deadline') {
  return tasks.slice().sort(taskCompare(criterion));
}

export function tasksForStaff(tasks, staffKey, criterion = 'deadline') {
  return sortTasks(tasks.filter((t) => t.staff_key === staffKey && !t.pending_approval), criterion);
}

export function importantTasksForStaff(tasks, staffKey) {
  return sortTasks(tasks.filter((t) => t.staff_key === staffKey && t.important && !t.done));
}

export function pendingOffersForStaff(tasks, staffKey) {
  return tasks.filter((t) => t.staff_key === staffKey && t.pending_approval);
}

export function goalsForStaff(goals, goalInitiatives, goalMilestones, staffKey) {
  return goals
    .filter((g) => g.staff_key === staffKey)
    .map((g) => ({
      ...g,
      initiatives: goalInitiatives
        .filter((i) => i.goal_id === g.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((i) => ({
          ...i,
          milestones: goalMilestones.filter((m) => m.initiative_id === i.id).sort((a, b) => a.sort_order - b.sort_order),
        })),
    }));
}

export function milestonesForStaffGoals(goals, goalInitiatives, goalMilestones, staffKey) {
  const staffGoalIds = new Set(goals.filter((g) => g.staff_key === staffKey).map((g) => g.id));
  const staffInitiativeIds = new Set(goalInitiatives.filter((i) => staffGoalIds.has(i.goal_id)).map((i) => i.id));
  return goalMilestones.filter((m) => staffInitiativeIds.has(m.initiative_id));
}

export function trainingPctForStaff(trainingProgress, staffKey, hasOnlineStore) {
  const total = TRAINING_TOTAL + (hasOnlineStore ? ONLINE_STORE_MODULE.items.length : 0);
  const done = trainingProgress.filter(
    (p) => p.staff_key === staffKey && p.can && Number(p.item_id.split('-')[0]) !== ADVANCED_GROUP_INDEX
  ).length;
  return total ? Math.round((done / total) * 100) : 0;
}

// スキルアップ研修の目標達成率は項目ごとの本人チェックではなく、
// カテゴリ単位のSM・GM最終チェックの完了率で決まる。
export function advancedTrainingPctForStaff(trainingProgress, staffKey) {
  const totalCategories = ADVANCED_TRAINING_GROUP.subcategories.length;
  const done = ADVANCED_TRAINING_GROUP.subcategories.filter((_, si) =>
    trainingProgress.some((p) => p.staff_key === staffKey && p.item_id === advancedFinalCheckId(si) && p.can)
  ).length;
  return totalCategories ? Math.round((done / totalCategories) * 100) : 0;
}

export function evalRecordsForStaff(evalRecords, staffKey) {
  return evalRecords.filter((r) => r.staff_key === staffKey).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function storeTodosForStore(storeTodos, storeKey, ym) {
  return storeTodos
    .filter((t) => t.store_key === storeKey && t.year_month === ym)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function pastStoreMonths(storeTodos, currentYm) {
  const seen = new Set();
  const combos = [];
  storeTodos.forEach((t) => {
    if (t.year_month === currentYm) return;
    const key = `${t.store_key}|${t.year_month}`;
    if (seen.has(key)) return;
    seen.add(key);
    combos.push({ storeKey: t.store_key, yearMonth: t.year_month });
  });
  return combos.sort((a, b) => {
    if (a.yearMonth !== b.yearMonth) return a.yearMonth < b.yearMonth ? 1 : -1;
    return STORE_KEYS.indexOf(a.storeKey) - STORE_KEYS.indexOf(b.storeKey);
  });
}

export function storeMonthNoteFor(storeMonthNotes, storeKey, ym) {
  return storeMonthNotes.find((n) => n.store_key === storeKey && n.year_month === ym) || null;
}

export function allDuties(staff) {
  const set = new Set();
  staff.forEach((s) => (s.duties || []).forEach((d) => set.add(d)));
  set.add('その他');
  return Array.from(set);
}

export function monthlyEvalRecordsForStaff(monthlyEvalRecords, staffKey) {
  return monthlyEvalRecords
    .filter((r) => r.staff_key === staffKey)
    .slice()
    .sort((a, b) => (a.year_month < b.year_month ? 1 : -1));
}

export function computeMonthlyStats(tasks, goals, goalInitiatives, goalMilestones, staffKey, ym) {
  const { start, end, nextStart, nextEnd } = monthKeyRange(ym);
  const staffTasks = tasks.filter((t) => t.staff_key === staffKey && !t.pending_approval);

  const completedTasks = staffTasks.filter(
    (t) => t.done && t.done_date && t.done_date >= start && t.done_date <= end
  ).length;

  const totalTasks = staffTasks.filter((t) => {
    if (!t.deadline) return false;
    if (t.deadline >= start && t.deadline <= end) return true;
    if (t.deadline > end && t.workdate && t.workdate >= start && t.workdate <= end) return true;
    if (t.deadline >= nextStart && t.deadline <= nextEnd && !t.workdate) return true;
    return false;
  }).length;

  const onTimeBucket = staffTasks.filter((t) => {
    if (!t.deadline) return false;
    if (t.deadline >= start && t.deadline <= end) return true;
    if (t.deadline >= nextStart && t.deadline <= nextEnd && t.done && t.done_date && t.done_date >= start && t.done_date <= end) return true;
    return false;
  });
  const onTimePct = onTimeBucket.length
    ? Math.round((onTimeBucket.filter((t) => t.done && t.done_date && t.done_date <= t.deadline).length / onTimeBucket.length) * 100)
    : null;

  const milestones = milestonesForStaffGoals(goals, goalInitiatives, goalMilestones, staffKey);
  const goalPct = milestones.length ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100) : 0;

  return { totalTasks, completedTasks, onTimePct, goalPct };
}

export function computeSummary(tasks, goals, goalInitiatives, goalMilestones, staffKey, monthAgo, monthStart) {
  const staffTasks = tasks.filter((t) => t.staff_key === staffKey && !t.pending_approval);
  const total = staffTasks.length;
  const doneThisMonth = staffTasks.filter((t) => t.done && t.done_date && t.done_date >= monthStart).length;
  const recent = staffTasks.filter((t) => t.done && t.done_date && t.done_date >= monthAgo && t.deadline);
  const onTimePct = recent.length ? Math.round((recent.filter((t) => t.done_date <= t.deadline).length / recent.length) * 100) : null;
  const milestones = milestonesForStaffGoals(goals, goalInitiatives, goalMilestones, staffKey);
  const goalPct = milestones.length ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100) : 0;
  return { total, doneThisMonth, onTimePct, goalPct };
}

export function pendingReviewTasks(tasks, criterion = 'deadline') {
  return tasks.filter((t) => t.status === 'review' && !t.done).sort(taskCompare(criterion));
}

export function delegatedTasksForOwner(tasks, ownerKey) {
  return sortTasks(tasks.filter((t) => t.offered_by === ownerKey && !t.done));
}

export function ownerOwnTasks(tasks, ownerKey) {
  return sortTasks(tasks.filter((t) => t.staff_key === ownerKey && !t.pending_approval && !t.done));
}

// オーナーページの「タスク」タブ用：確認待ち・依頼タスク・自分のタスクを統合し、
// カード上部のカウント（今日のタスク＝期限が今日以前／期限超過の依頼／確認待ち）も併せて算出する。
export function ownerTaskFeed(tasks, ownerKey, todayStr) {
  const reviewTasks = pendingReviewTasks(tasks);
  const delegatedTasks = delegatedTasksForOwner(tasks, ownerKey);
  const ownTasks = ownerOwnTasks(tasks, ownerKey);
  const seen = new Map();
  [...reviewTasks, ...delegatedTasks, ...ownTasks].forEach((t) => { if (!seen.has(t.id)) seen.set(t.id, t); });
  const merged = sortTasks(Array.from(seen.values()));
  const todayItems = merged.filter((t) => t.deadline && t.deadline <= todayStr);
  return {
    reviewTasks,
    delegatedTasks,
    ownTasks,
    merged,
    todayItems,
    todayCount: todayItems.length,
    overdueDelegatedCount: delegatedTasks.filter((t) => t.deadline && t.deadline < todayStr).length,
    reviewCount: reviewTasks.length,
  };
}

export function ownerStaffSummaries(staff, roles, tasks, goals, goalInitiatives, goalMilestones, monthAgo) {
  return staff
    .filter((s) => s.is_active && !findRole(roles, s.role)?.is_owner)
    .map((s) => {
      const staffTasks = tasks.filter((t) => t.staff_key === s.key && !t.pending_approval);
      const poolDoneCount = staffTasks.filter((t) => t.done && t.from_pool).length;
      const recent = staffTasks.filter((t) => t.done && t.done_date && t.done_date >= monthAgo && t.deadline);
      const onTimePct = recent.length ? Math.round((recent.filter((t) => t.done_date <= t.deadline).length / recent.length) * 100) : null;
      const milestones = milestonesForStaffGoals(goals, goalInitiatives, goalMilestones, s.key);
      const goalPct = milestones.length ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100) : 0;
      return { key: s.key, name: s.name, duties: s.duties || [], overallEvalHtml: s.overall_eval_html, goalPct, poolDoneCount, onTimePct };
    });
}

// 2店舗を掛け持ちするスタッフは「今日はどちらの店舗にいるか」を自己申告するまで、
// どちらのTodayリストにもタスクを表示しない（誤って両方に出てしまうのを防ぐため）。
// この自己申告は「今日」の分しか持たないため、翌日分の判定では常に未確定として扱われる。
function isStaffAtStoreOnDate(s, storeKey, dateStr) {
  if (s.stores.length <= 1) return s.stores.includes(storeKey);
  return s.today_store === storeKey && s.today_store_date === dateStr;
}

// オーナーのto doは本人のみ、GMのto doは本人とオーナーのみに見える
// （他スタッフのTodayカードにはGM・オーナーのto doを出さない）。
function canSeeHomeTask(task, staff, roles, viewerKey) {
  if (task.staff_key === viewerKey) return true;
  const ownerRole = findRole(roles, staff.find((s) => s.key === task.staff_key)?.role);
  if (ownerRole?.is_owner) return false;
  if (ownerRole?.key === 'GM') return isOwnerRole(staff, roles, viewerKey);
  return true;
}

export function homeTasksForDate(tasks, staff, roles, viewerKey, storeKey, dateStr) {
  const storeStaffKeys = new Set(staff.filter((s) => s.is_active && isStaffAtStoreOnDate(s, storeKey, dateStr)).map((s) => s.key));
  return tasks
    .filter((t) => storeStaffKeys.has(t.staff_key) && !t.done && !t.pending_approval && (t.workdate === dateStr || t.deadline === dateStr))
    .filter((t) => canSeeHomeTask(t, staff, roles, viewerKey))
    .filter((t) => canViewTask(staff, roles, viewerKey, t))
    .map((t) => ({ id: t.id, text: t.text, staffName: staff.find((s) => s.key === t.staff_key)?.name || '' }))
    .sort((a, b) => a.staffName.localeCompare(b.staffName, 'ja'));
}

// GM・オーナーは所属店舗を持たないため、店舗別ではなく本人の役職に基づいてTodayを表示する。
// （一般スタッフの分は含めない。それは店舗別のhomeTasksForDateの役割）
export function homeTasksForRoleView(tasks, staff, roles, viewerKey, dateStr) {
  const viewerIsOwner = isOwnerRole(staff, roles, viewerKey);
  return tasks
    .filter((t) => !t.done && !t.pending_approval && (t.workdate === dateStr || t.deadline === dateStr))
    .filter((t) => {
      if (t.staff_key === viewerKey) return true;
      if (!viewerIsOwner) return false;
      const owner = staff.find((s) => s.key === t.staff_key);
      return !!owner?.is_active && findRole(roles, owner.role)?.key === 'GM';
    })
    .filter((t) => canViewTask(staff, roles, viewerKey, t))
    .map((t) => ({ id: t.id, text: t.text, staffName: staff.find((s) => s.key === t.staff_key)?.name || '' }))
    .sort((a, b) => a.staffName.localeCompare(b.staffName, 'ja'));
}

// オーナーのTodayカード専用：在籍中のスタッフの所属に関わらず、期限が今日または過ぎている確認待ちタスクを、期限の古い順に一覧する。
export function pendingReviewDueByDate(tasks, staff, roles, viewerKey, dateStr) {
  const activeKeys = new Set(staff.filter((s) => s.is_active).map((s) => s.key));
  return tasks
    .filter((t) => t.status === 'review' && !t.done && t.deadline && t.deadline <= dateStr && activeKeys.has(t.staff_key))
    .filter((t) => canViewTask(staff, roles, viewerKey, t))
    .map((t) => ({ id: t.id, text: t.text, deadline: t.deadline, overdue: t.deadline < dateStr, staffName: staff.find((s) => s.key === t.staff_key)?.name || '' }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.staffName.localeCompare(b.staffName, 'ja'));
}
