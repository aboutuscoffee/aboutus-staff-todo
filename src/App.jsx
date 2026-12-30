import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchAll, upsertItem, deleteItem, renameWithTimestamp, fetchNotifications, markNotificationsRead, deleteNotification, clearNotifications, uploadMeetingPdf, uploadManualPdf, uploadLinkPdf, MEMO_TYPES } from './lib/db';
import { subscribeToPush, sendPush } from './lib/push';
import { resetStaffPassword, createStaffWithAuth } from './lib/adminAuth';
import { today, pastMonthKeys, monthKey, monthLabel, isoDate } from './utils';
import { supabase } from './lib/supabase';
import { useAutoRefresh } from './lib/useAutoRefresh';
import { SessionProvider, useSession } from './context/SessionContext';
import { isAdminRole, canProxyDone, proxyDoneRecipients, isOwnerRole, canAssignOwner, canRestrictTask, canConfirmTraining, currentOwnerKey } from './lib/permissions';
import { computeMonthlyStats, pendingReviewTasks } from './lib/selectors';
import { pendingOccurrences, addDays, addMonths, recurrenceLabel } from './lib/recurrence';
import { ADVANCED_GROUP_INDEX } from './lib/trainingData';
import { STORE_INFO } from './constants';
import Sidebar from './components/common/Sidebar';
import LoginModal from './components/common/LoginModal';
import LoginScreen from './components/common/LoginScreen';
import QuickAddModal from './components/common/QuickAddModal';
import NotificationPanel from './components/common/NotificationPanel';
import MemoPanel from './components/common/MemoPanel';
import CalendarModal from './components/common/CalendarModal';
import TaskOfferModal from './components/common/TaskOfferModal';
import { ReviewRequestDialog, ReviewReturnDialog, ReviewInboxModal } from './components/common/ReviewDialogs';
import Toast, { showToast } from './components/common/Toast';
import HomeView from './components/home/HomeView';
import OverviewView from './components/overview/OverviewView';
import StoreTodosView from './components/storetodos/StoreTodosView';
import ManualsView, { LINK_LABELS } from './components/manuals/ManualsView';
import SettingsView from './components/settings/SettingsView';
import PersonalView from './components/personal/PersonalView';
import OwnerView from './components/owner/OwnerView';
import OwnerReviewQueue from './components/owner/OwnerReviewQueue';
import PrintRecord from './components/personal/PrintRecord';
import WorkBoardView from './components/workboard/WorkBoardView';
import GuideView from './components/guide/GuideView';
import { workText, replaceProjectName } from './lib/workBoard';

const VIEW_TITLES = { overview: '全員一覧', storetodos: '店舗月次目標', manuals: 'マニュアル一覧', links: 'リンク一覧', guide: '使い方ガイド', workboard: '作業ボード', worktemplates: '作業ボード', settings: '設定', owner: 'オーナーページ' };
const MONTHLY_EVAL_START_YM = '2026-07';

export default function App() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    fetchAll().then(setData).catch((e) => setLoadError(e.message));
  }, []);

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f4efe9' }}>
        <p className="text-sm text-red-500">データの読み込みに失敗しました: {loadError}</p>
      </div>
    );
  }

  if (data === null) return <LoadingScreen />;

  return (
    <SessionProvider staff={data.staff}>
      <Gate data={data} setData={setData} />
    </SessionProvider>
  );
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f4efe9' }}>
      <p className="text-sm text-stone-400 tracking-widest">読み込み中...</p>
    </div>
  );
}

function Gate({ data, setData }) {
  const { loggedInUserKey, sessionLoading } = useSession();
  if (sessionLoading) return <LoadingScreen />;
  if (!loggedInUserKey) return <LoginScreen staff={data.staff} roles={data.roles} />;
  return <AppShell data={data} setData={setData} />;
}

function AppShell({ data, setData }) {
  const { loggedInUserKey, logout } = useSession();
  const [collapsed, setCollapsed] = useState(true);
  const isOwnerLogin = loggedInUserKey && isOwnerRole(data.staff, data.roles, loggedInUserKey);
  const [view, setView] = useState(() => {
    if (isOwnerLogin) return 'owner';
    if (typeof window !== 'undefined' && window.innerWidth < 768) return 'home';
    return 'overview';
  });
  const [si, setSi] = useState(null);
  const [personalTab, setPersonalTab] = useState(null);
  const [printData, setPrintData] = useState(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddMode, setQuickAddMode] = useState('task');
  const [quickAddPrefill, setQuickAddPrefill] = useState(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [memoOpen, setMemoOpen] = useState(false);
  const [dismissedOfferIds, setDismissedOfferIds] = useState([]);
  const [dismissedReviewIds, setDismissedReviewIds] = useState([]);
  const [reviewRequestId, setReviewRequestId] = useState(null);
  const [reviewReturnId, setReviewReturnId] = useState(null);

  const { staff, roles, tasks, poolTasks, goals, goalInitiatives, goalMilestones, storeTodos, storeWeeklyTasks, dailyChecklistItems, dailyChecklistChecks, evalRecords, monthlyEvalRecords, storeMonthNotes, trainingProgress, manualCategories, manuals, linkCategories, links, workTemplates, workProjects, workBoardReady } = data;
  const loggedInStaff = staff.find((s) => s.key === loggedInUserKey);
  const isMemo = (n) => MEMO_TYPES.includes(n.type);
  const unreadAlertCount = notifications.filter((n) => !n.read && !isMemo(n)).length;
  // 自分用メモや送ったメモの控えでは赤い点を出さない（他の人から届いたメモだけ）
  const unreadMemoCount = notifications.filter((n) => !n.read && n.type === 'memo' && n.from_key && n.from_key !== loggedInUserKey).length;
  const viewerIsOwner = loggedInUserKey && isOwnerRole(staff, roles, loggedInUserKey);
  const canViewPersonal = (key) => key === loggedInUserKey || !isOwnerRole(staff, roles, key);
  const myPendingOffers = tasks.filter((t) => t.pending_approval && t.staff_key === loggedInUserKey);
  const offersToPopup = myPendingOffers.filter((t) => !dismissedOfferIds.includes(t.id));
  // オーナーに届いている確認依頼（依頼タスクのポップアップと重ならないよう、そちらが片付いてから出す）
  const reviewsToPopup = viewerIsOwner && offersToPopup.length === 0
    ? pendingReviewTasks(tasks).filter((t) => t.staff_key !== loggedInUserKey && !dismissedReviewIds.includes(t.id))
    : [];
  const reviewRequestTask = tasks.find((t) => t.id === reviewRequestId);
  const reviewReturnTask = tasks.find((t) => t.id === reviewReturnId);
  // task_offered は承認するまでバッジを減らさないので、通常の未読カウントからは除外
  const badgeCount = notifications.filter((n) => !n.read && n.type !== 'task_offered').length + myPendingOffers.length;

  useEffect(() => {
    if (loggedInUserKey) fetchNotifications(loggedInUserKey).then(setNotifications).catch(() => {});
  }, [loggedInUserKey]);

  useAutoRefresh(loggedInUserKey, (freshData, freshNotifications) => {
    setData(freshData);
    setNotifications(freshNotifications);
    // 一度片付いた確認依頼は「後で」の記録から外し、もう一度依頼されたらまたポップアップを出す
    const waiting = new Set(pendingReviewTasks(freshData.tasks).map((t) => t.id));
    setDismissedReviewIds((ids) => ids.filter((id) => waiting.has(id)));
  });

  useEffect(() => {
    if (!('setAppBadge' in navigator)) return;
    if (badgeCount > 0) navigator.setAppBadge(badgeCount).catch(() => {});
    else navigator.clearAppBadge().catch(() => {});
  }, [badgeCount]);

  // --- 月次評価スナップショット：先月以前の未保存分を自動生成 ---
  const didBackfillMonthly = useRef(false);
  useEffect(() => {
    if (didBackfillMonthly.current) return;
    didBackfillMonthly.current = true;
    const missing = [];
    pastMonthKeys(3).filter((ym) => ym >= MONTHLY_EVAL_START_YM).forEach((ym) => {
      staff.filter((s) => s.is_active).forEach((s) => {
        if (monthlyEvalRecords.some((r) => r.staff_key === s.key && r.year_month === ym)) return;
        const stats = computeMonthlyStats(tasks, goals, goalInitiatives, goalMilestones, s.key, ym);
        missing.push({
          staff_key: s.key,
          year_month: ym,
          total_tasks: stats.totalTasks,
          completed_tasks: stats.completedTasks,
          on_time_pct: stats.onTimePct,
          goal_pct: stats.goalPct,
        });
      });
    });
    if (missing.length) {
      Promise.all(missing.map((m) => upsertItem('monthly_eval_records', m, 'id')))
        .then((saved) => setData((d) => ({ ...d, monthlyEvalRecords: [...d.monthlyEvalRecords, ...saved] })))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notify = useCallback((staffKey, type, message, fromKey, relatedId) => {
    if (fromKey && fromKey !== staffKey && (type === 'task_offered' || type === 'memo' || type === 'work_done' || type === 'pool_available' || type.startsWith('review_'))) {
      sendPush(staffKey, 'ABOUT US STAFF TODO', message).catch(() => {});
    }
    return upsertItem('notifications', { staff_key: staffKey, type, message, from_key: fromKey || null, related_id: relatedId || null, read: false }, 'id')
      .then((saved) => {
        if (staffKey === loggedInUserKey) setNotifications((n) => [saved, ...n]);
        return saved;
      })
      .catch(() => {});
  }, [loggedInUserKey]);

  const openNotifications = () => {
    setNotifOpen(true);
    if (unreadAlertCount > 0) {
      markNotificationsRead(loggedInUserKey, 'alert')
        .then(() => setNotifications((n) => n.map((x) => (isMemo(x) ? x : { ...x, read: true }))))
        .catch(() => {});
    }
  };

  const openMemos = () => {
    setMemoOpen(true);
    if (notifications.some((n) => !n.read && isMemo(n))) {
      markNotificationsRead(loggedInUserKey, 'memo')
        .then(() => setNotifications((n) => n.map((x) => (isMemo(x) ? { ...x, read: true } : x))))
        .catch(() => {});
    }
  };

  const onSendMemo = (toKey, text) => {
    if (toKey === loggedInUserKey) {
      notify(loggedInUserKey, 'memo', text);
      showToast('メモを保存しました');
      return;
    }
    const toName = staff.find((s) => s.key === toKey)?.name || '';
    notify(toKey, 'memo', `${loggedInStaff?.name}さんからのメモ: ${text}`, loggedInUserKey).then((saved) => {
      notify(loggedInUserKey, 'memo_sent', `${toName}さんへメモを送信しました: ${text}`, loggedInUserKey, saved?.id);
    });
    showToast('メモを送信しました');
  };

  const onDeleteNotification = (id) => {
    setNotifications((n) => n.filter((x) => x.id !== id));
    deleteNotification(id).catch(() => {});
  };

  const onRetractMemo = (notificationId, relatedId) => {
    if (relatedId) deleteNotification(relatedId).catch(() => {});
    onDeleteNotification(notificationId);
    showToast('メモを取り消しました');
  };

  const onClearNotifications = () => {
    setNotifications((n) => n.filter(isMemo));
    clearNotifications(loggedInUserKey).catch(() => {});
  };

  // --- 汎用ヘルパー：単一行のupsert結果でローカル状態を更新 ---
  const upsertInto = useCallback((key, table, pk = 'id') => async (item) => {
    const saved = await upsertItem(table, item, pk);
    setData((d) => {
      const list = d[key];
      const exists = list.some((x) => x[pk] === saved[pk]);
      return { ...d, [key]: exists ? list.map((x) => (x[pk] === saved[pk] ? saved : x)) : [...list, saved] };
    });
    return saved;
  }, [setData]);

  const removeFrom = useCallback((key, table, pk = 'id') => async (id) => {
    await deleteItem(table, id, pk);
    setData((d) => ({ ...d, [key]: d[key].filter((x) => x[pk] !== id) }));
  }, [setData]);

  const upsertStaff = upsertInto('staff', 'staff', 'key');
  const upsertRole = upsertInto('roles', 'roles', 'key');
  const upsertTask = upsertInto('tasks', 'tasks', 'id');
  const upsertPool = upsertInto('poolTasks', 'pool_tasks', 'id');
  const upsertGoal = upsertInto('goals', 'goals', 'id');
  const upsertInitiative = upsertInto('goalInitiatives', 'goal_initiatives', 'id');
  const upsertMilestone = upsertInto('goalMilestones', 'goal_milestones', 'id');
  const upsertStoreTodo = upsertInto('storeTodos', 'store_todos', 'id');
  const upsertStoreWeeklyTask = upsertInto('storeWeeklyTasks', 'store_weekly_tasks', 'id');
  const upsertDailyChecklistItem = upsertInto('dailyChecklistItems', 'daily_checklist_items', 'id');
  const upsertDailyChecklistCheck = upsertInto('dailyChecklistChecks', 'daily_checklist_checks', 'id');
  const upsertRecurringTask = upsertInto('recurringTasks', 'recurring_tasks', 'id');
  const upsertEvalRecord = upsertInto('evalRecords', 'eval_records', 'id');
  const upsertStoreMonthNote = upsertInto('storeMonthNotes', 'store_month_notes', 'id');
  const upsertMonthlyEvalRecord = upsertInto('monthlyEvalRecords', 'monthly_eval_records', 'id');
  const upsertTrainingProgress = upsertInto('trainingProgress', 'training_progress', 'id');
  const upsertManualCategory = upsertInto('manualCategories', 'manual_categories', 'id');
  const upsertManual = upsertInto('manuals', 'manuals', 'id');
  const upsertLinkCategory = upsertInto('linkCategories', 'link_categories', 'id');
  const upsertLink = upsertInto('links', 'links', 'id');
  const upsertWorkTemplate = upsertInto('workTemplates', 'work_templates', 'id');
  const upsertWorkProject = upsertInto('workProjects', 'work_projects', 'id');

  const removeTask = removeFrom('tasks', 'tasks', 'id');
  const removePool = removeFrom('poolTasks', 'pool_tasks', 'id');
  const removeRoleRow = removeFrom('roles', 'roles', 'key');
  const removeStoreTodoRow = removeFrom('storeTodos', 'store_todos', 'id');
  const removeStoreWeeklyTaskRow = removeFrom('storeWeeklyTasks', 'store_weekly_tasks', 'id');
  const removeDailyChecklistItemRow = removeFrom('dailyChecklistItems', 'daily_checklist_items', 'id');
  const removeDailyChecklistCheckRow = removeFrom('dailyChecklistChecks', 'daily_checklist_checks', 'id');
  const removeGoalRow = removeFrom('goals', 'goals', 'id');
  const removeInitiativeRow = removeFrom('goalInitiatives', 'goal_initiatives', 'id');
  const removeMilestoneRow = removeFrom('goalMilestones', 'goal_milestones', 'id');
  const removeManualCategoryRow = removeFrom('manualCategories', 'manual_categories', 'id');
  const removeManualRow = removeFrom('manuals', 'manuals', 'id');
  const removeLinkCategoryRow = removeFrom('linkCategories', 'link_categories', 'id');
  const removeLinkRow = removeFrom('links', 'links', 'id');
  const removeWorkTemplateRow = removeFrom('workTemplates', 'work_templates', 'id');
  const removeWorkProjectRow = removeFrom('workProjects', 'work_projects', 'id');

  // --- 繰り返しタスクの自動生成（常に本日から1ヶ月先まで生成しておく） ---
  const generateOccurrencesFor = useCallback((rt, currentTasks) => {
    const horizonStr = addMonths(isoDate(new Date()), 1);
    const dates = pendingOccurrences(rt, horizonStr);
    dates.forEach((d) => {
      const alreadyExists = currentTasks.some((t) => t.recurring_task_id === rt.id && t.workdate === d);
      if (alreadyExists) return;
      upsertTask({
        staff_key: rt.staff_key, text: rt.text, duty: rt.duty || 'その他', priority: rt.priority || 'mid',
        status: '', done: false, done_date: null, workdate: d, deadline: addDays(d, rt.deadline_offset_days || 0),
        minutes: rt.minutes, restricted: false, recurring_task_id: rt.id,
      });
    });
    if (horizonStr !== rt.last_generated_date) {
      upsertRecurringTask({ ...rt, last_generated_date: horizonStr });
    }
  }, [upsertTask, upsertRecurringTask]);

  // 読み込み時に1回だけ、これまでの未生成分をまとめて生成する
  const recurringGeneratedRef = useRef(false);
  useEffect(() => {
    if (!data || recurringGeneratedRef.current) return;
    recurringGeneratedRef.current = true;
    const activeKeys = new Set(data.staff.filter((s) => s.is_active).map((s) => s.key));
    data.recurringTasks.filter((rt) => rt.active && activeKeys.has(rt.staff_key)).forEach((rt) => generateOccurrencesFor(rt, data.tasks));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // --- ナビゲーション ---
  const goView = (v) => { setView(v); setCollapsed(true); };
  const goPersonal = (key) => {
    if (key === loggedInUserKey && isOwnerRole(staff, roles, key)) { goView('owner'); return; }
    setView('personal'); setSi(key); setPersonalTab(null); setCollapsed(true);
  };
  const goPersonalEval = (key) => { setView('personal'); setSi(key); setPersonalTab('eval'); setCollapsed(true); };
  const trySettings = () => { setCollapsed(true); setView('settings'); };

  // --- 全員一覧・担当者募集プール ---
  const onAddPool = (text, kind, deadline, priority, targetKeys, broadcastAll, excludeOwner, extra = {}) => {
    if (kind === 'assign' && !isAdminRole(staff, roles, loggedInUserKey)) return;
    if (kind === 'todo' && broadcastAll && (!targetKeys || !targetKeys.length)) {
      const recipientKeys = staff
        .filter((s) => s.is_active && s.key !== loggedInUserKey && !(excludeOwner && isOwnerRole(staff, roles, s.key)))
        .map((s) => s.key);
      Promise.all(recipientKeys.map((key) => upsertTask({
        staff_key: key, text, duty: 'その他', priority: priority || 'mid', status: '',
        done: false, done_date: null, deadline: deadline || today, workdate: today, minutes: null,
        from_pool: true, offered_by: loggedInUserKey, ...extra,
      }))).then(() => {
        showToast();
        notify(loggedInUserKey, 'pool_posted', `「${text}」を全員のタスクとして配布しました`);
        recipientKeys.forEach((key) => notify(key, 'pool_available', `新しい依頼タスク「${text}」が届きました`));
      });
      return;
    }
    if (kind === 'todo' && targetKeys && targetKeys.length === 1) {
      const recipientKey = targetKeys[0];
      const recipientName = staff.find((s) => s.key === recipientKey)?.name || '';
      upsertTask({
        staff_key: recipientKey, text, duty: 'その他', priority: priority || 'mid', status: '',
        done: false, done_date: null, deadline: deadline || today, workdate: today, minutes: null,
        from_pool: true, pending_approval: true, offered_by: loggedInUserKey, ...extra,
      }).then(() => {
        showToast();
        notify(loggedInUserKey, 'pool_posted', `「${text}」を${recipientName}さんに依頼しました`);
        notify(recipientKey, 'task_offered', `${loggedInStaff?.name}さんから「${text}」の依頼が届きました`, loggedInUserKey);
      });
      return;
    }
    const recipients = targetKeys && targetKeys.length ? targetKeys : staff.filter((s) => s.is_active && s.key !== loggedInUserKey).map((s) => s.key);
    upsertPool({ text, kind, deadline, workdate: null, minutes: null, priority: priority || 'mid', target_keys: targetKeys && targetKeys.length ? targetKeys : null, created_by: loggedInUserKey, created_at: today, ...extra }).then(() => {
      showToast();
      notify(loggedInUserKey, 'pool_posted', `「${text}」を依頼タスクとして投稿しました`);
      recipients.forEach((key) => notify(key, 'pool_available', `新しい依頼タスク「${text}」が届きました`));
    });
  };
  // deadline：作業ボードから届いた依頼は、受け取る人が期限を決めて受け取れる
  const onApproveTaskOffer = (taskId, deadline) => {
    const t = tasks.find((x) => x.id === taskId);
    if (!t) return;
    const newDeadline = deadline && deadline !== t.deadline ? deadline : null;
    upsertTask({ ...t, pending_approval: false, ...(newDeadline ? { deadline: newDeadline } : {}) }).then(() => {
      showToast();
      if (t.offered_by && t.offered_by !== loggedInUserKey) {
        const [, m, d] = (newDeadline || '').split('-').map(Number);
        notify(t.offered_by, 'pool_claimed', `${loggedInStaff?.name}さんが「${t.text}」の依頼を受け取りました${newDeadline ? `（期限を${m}/${d}に変更）` : ''}`);
      }
    });
  };
  const onHandOffTaskOffer = (taskId, newStaffKey) => {
    const t = tasks.find((x) => x.id === taskId);
    if (!t) return;
    const newStaffName = staff.find((s) => s.key === newStaffKey)?.name || '';
    upsertTask({ ...t, staff_key: newStaffKey, pending_approval: true, handed_off_by: loggedInUserKey }).then(() => {
      showToast();
      notify(newStaffKey, 'task_offered', `${loggedInStaff?.name}さんから「${t.text}」の依頼が届きました`, loggedInUserKey);
      if (t.offered_by) notify(t.offered_by, 'task_offer_handoff', `「${t.text}」の依頼が${newStaffName}さんに振り替えられました`);
    });
  };
  const onConvertToRequest = (task) => {
    setQuickAddPrefill({ text: task.text, priority: task.priority, deadline: task.deadline, sourceTaskId: task.id });
    setQuickAddMode('pool');
    setQuickAddOpen(true);
  };
  const onClaimPool = async (poolId, staffKey, deadline) => {
    const p = poolTasks.find((x) => x.id === poolId);
    const s = staff.find((x) => x.key === staffKey);
    if (!p || !s) { alert('担当者を選択してください'); return; }
    if (p.target_keys && p.target_keys.length && !p.target_keys.includes(staffKey)) return;
    // 作業ボードの依頼は、受け取る人が期限を変えて受け取れる
    const newDeadline = p.work_project_id && deadline && deadline !== p.deadline ? deadline : null;
    await removePool(poolId);
    if (p.kind === 'assign') {
      if (!s.duties.includes(p.text)) await upsertStaff({ ...s, duties: [...s.duties, p.text] });
    } else {
      // 作業ボードの募集を受け取ったら、案件のメモをタスクのメモにする
      const projectNote = p.work_project_id ? workProjects.find((x) => x.id === p.work_project_id)?.note : null;
      await upsertTask({ staff_key: staffKey, text: p.text, duty: 'その他', priority: p.priority || 'mid', status: '', done: false, done_date: null, deadline: newDeadline || p.deadline || today, workdate: today, minutes: p.minutes, from_pool: true, offered_by: p.created_by || null, work_project_id: p.work_project_id ?? null, work_order: p.work_order ?? null, work_notify_keys: p.work_notify_keys ?? null, ...(projectNote ? { comment: projectNote } : {}) });
    }
    if (p.created_by && p.created_by !== staffKey) {
      const [, m, d] = (newDeadline || '').split('-').map(Number);
      notify(p.created_by, 'pool_claimed', `「${p.text}」を${s.name}さんが受け取りました${newDeadline ? `（期限を${m}/${d}に変更）` : ''}`);
    }
    showToast();
  };
  const onDeletePool = (id) => removePool(id);

  const onToggleTaskDone = async (staffKey, taskId) => {
    const t = tasks.find((x) => x.id === taskId);
    if (!t) return;
    const done = !t.done;
    await upsertTask({ ...t, done, done_date: done ? today : null, status: done ? '' : t.status });
    if (done) {
      const staffName = staff.find((s) => s.key === staffKey)?.name || '';
      const sent = new Set([staffKey]);
      if (t.status === 'review' && viewerIsOwner && staffKey !== loggedInUserKey) {
        notify(staffKey, 'review_confirmed', `${loggedInStaff?.name}さんが「${t.text}」を確認し、完了になりました`, loggedInUserKey);
        sent.add(loggedInUserKey);
        showToast('確認しました（完了）');
      } else {
        notify(staffKey, 'task_done', `「${t.text}」を完了しました`);
      }
      if (t.offered_by && t.offered_by !== staffKey) {
        if (!sent.has(t.offered_by)) notify(t.offered_by, 'task_offer_done', `${staffName}さんが依頼タスク「${t.text}」を完了しました`);
        sent.add(t.offered_by);
        if (t.handed_off_by && !sent.has(t.handed_off_by)) {
          notify(t.handed_off_by, 'task_offer_done', `${staffName}さんが依頼タスク「${t.text}」を完了しました`);
          sent.add(t.handed_off_by);
        }
      }
      notifyWorkDone(t, staffName, staffKey, sent);
    }
  };

  // 作業ボードのタスクが完了したら、テンプレートで「完了したら通知する人」に選んだスタッフに知らせる
  const notifyWorkDone = (t, doneByName, fromKey, sent = new Set()) => {
    (t.work_notify_keys || []).forEach((key) => {
      if (sent.has(key)) return;
      sent.add(key);
      notify(key, 'work_done', `${doneByName}さんが「${t.text}」を完了しました`, fromKey);
    });
  };

  // --- ホーム ---
  const onSetTodayStore = (staffKey, storeKey) => {
    const s = staff.find((x) => x.key === staffKey);
    if (!s) return;
    upsertStaff({ ...s, today_store: storeKey, today_store_date: isoDate(new Date()) });
  };

  // --- 店舗月次目標 ---
  const onAddStoreTodo = (storeKey, text) => {
    const ym = monthKey();
    const order = storeTodos.filter((t) => t.store_key === storeKey && t.year_month === ym).length;
    upsertStoreTodo({ store_key: storeKey, text, done: false, sort_order: order, year_month: ym });
  };
  const onToggleStoreTodo = (id) => {
    const t = storeTodos.find((x) => x.id === id);
    if (t) upsertStoreTodo({ ...t, done: !t.done });
  };
  const onDeleteStoreTodo = (id) => removeStoreTodoRow(id);

  // --- 週間タスク ---
  const onAddWeeklyTask = (storeKey, weekday, text) => {
    const order = storeWeeklyTasks.filter((t) => t.store_key === storeKey && t.weekday === weekday).length;
    upsertStoreWeeklyTask({ store_key: storeKey, weekday, text, sort_order: order });
  };
  const onDeleteWeeklyTask = (id) => removeStoreWeeklyTaskRow(id);

  // --- デイリーチェックリスト（個人管理） ---
  const onAddDailyChecklistItem = (staffKey, text) => {
    const order = dailyChecklistItems.filter((i) => i.staff_key === staffKey).length;
    upsertDailyChecklistItem({ staff_key: staffKey, text, sort_order: order });
  };
  const onDeleteDailyChecklistItem = (id) => {
    removeDailyChecklistItemRow(id).then(() => {
      setData((d) => ({ ...d, dailyChecklistChecks: d.dailyChecklistChecks.filter((c) => c.item_id !== id) }));
    });
  };
  const onToggleDailyChecklistCheck = (itemId, dateStr) => {
    const existing = dailyChecklistChecks.find((c) => c.item_id === itemId && c.date === dateStr);
    if (existing) removeDailyChecklistCheckRow(existing.id);
    else upsertDailyChecklistCheck({ item_id: itemId, date: dateStr });
  };

  const onSaveStoreMonthComment = (storeKey, ym, comment) => {
    const existing = storeMonthNotes.find((n) => n.store_key === storeKey && n.year_month === ym);
    upsertStoreMonthNote(existing ? { ...existing, comment } : { store_key: storeKey, year_month: ym, comment }).then(() => {
      showToast();
      staff
        .filter((s) => s.stores.includes(storeKey) && s.key !== loggedInUserKey)
        .forEach((s) => notify(s.key, 'store_comment', `${STORE_INFO[storeKey].label}の${monthLabel(ym)}目標にコメントが届きました`));
    });
  };
  const onUploadMeetingPdf = (storeKey, ym, file) => {
    uploadMeetingPdf(storeKey, ym, file).then(({ url, name }) => {
      const existing = storeMonthNotes.find((n) => n.store_key === storeKey && n.year_month === ym);
      return upsertStoreMonthNote(existing ? { ...existing, pdf_url: url, pdf_name: name } : { store_key: storeKey, year_month: ym, pdf_url: url, pdf_name: name });
    }).then(() => {
      showToast('ミーティング記録をアップロードしました');
      staff
        .filter((s) => s.stores.includes(storeKey) && s.key !== loggedInUserKey)
        .forEach((s) => notify(s.key, 'store_comment', `${STORE_INFO[storeKey].label}の${monthLabel(ym)}目標にミーティング記録が届きました`));
    }).catch(() => showToast('アップロードに失敗しました'));
  };

  // --- マニュアル一覧 ---
  const onAddManualCategory = (name) => {
    const order = manualCategories.length;
    upsertManualCategory({ name, sort_order: order });
  };
  const onRenameManualCategory = (id, name) => {
    const c = manualCategories.find((x) => x.id === id);
    if (!c || name === c.name) return;
    renameWithTimestamp('manual_categories', id, { name }).then((saved) => {
      setData((d) => ({ ...d, manualCategories: d.manualCategories.map((x) => (x.id === id ? saved : x)) }));
    });
  };
  const onDeleteManualCategory = (id) => {
    removeManualCategoryRow(id).then(() => {
      setData((d) => ({ ...d, manuals: d.manuals.filter((m) => m.category_id !== id) }));
      showToast();
    });
  };
  const onAddManualLink = (categoryId, title, url) => {
    const order = manuals.filter((m) => m.category_id === categoryId).length;
    upsertManual({ category_id: categoryId, title, type: 'link', url, sort_order: order }).then(() => showToast('マニュアルを追加しました'));
  };
  const onUploadManualPdf = (categoryId, title, file) => {
    uploadManualPdf(categoryId, file).then((url) => {
      const order = manuals.filter((m) => m.category_id === categoryId).length;
      return upsertManual({ category_id: categoryId, title, type: 'pdf', url, sort_order: order });
    }).then(() => showToast('マニュアルをアップロードしました')).catch(() => showToast('アップロードに失敗しました'));
  };
  const onDeleteManual = (id) => removeManualRow(id);

  // --- リンク一覧（マニュアル一覧と同じ仕様） ---
  const onAddLinkCategory = (name) => {
    const order = linkCategories.length;
    upsertLinkCategory({ name, sort_order: order });
  };
  const onRenameLinkCategory = (id, name) => {
    const c = linkCategories.find((x) => x.id === id);
    if (!c || name === c.name) return;
    renameWithTimestamp('link_categories', id, { name }).then((saved) => {
      setData((d) => ({ ...d, linkCategories: d.linkCategories.map((x) => (x.id === id ? saved : x)) }));
    });
  };
  const onDeleteLinkCategory = (id) => {
    removeLinkCategoryRow(id).then(() => {
      setData((d) => ({ ...d, links: d.links.filter((m) => m.category_id !== id) }));
      showToast();
    });
  };
  const onAddLinkItem = (categoryId, title, url) => {
    const order = links.filter((m) => m.category_id === categoryId).length;
    upsertLink({ category_id: categoryId, title, type: 'link', url, sort_order: order }).then(() => showToast('リンクを追加しました'));
  };
  const onUploadLinkPdf = (categoryId, title, file) => {
    uploadLinkPdf(categoryId, file).then((url) => {
      const order = links.filter((m) => m.category_id === categoryId).length;
      return upsertLink({ category_id: categoryId, title, type: 'pdf', url, sort_order: order });
    }).then(() => showToast('PDFをアップロードしました')).catch(() => showToast('アップロードに失敗しました'));
  };
  const onDeleteLink = (id) => removeLinkRow(id);

  // --- 作業ボード（テンプレートから不定期作業をタスク化） ---
  // assign.type: 'request'（依頼・受け取り承認あり）/ 'open'（担当者を募集）。古いデータの 'assign' も依頼として扱う
  const createWorkItem = async (project, { title, deadline, order, assign, notifyKeys }) => {
    const text = workText(project.name, title);
    const link = { work_project_id: project.id, work_order: order, work_notify_keys: notifyKeys?.length ? notifyKeys : null };
    const due = deadline || today;
    if (assign.type === 'open') {
      const targets = assign.targets || [];
      await upsertPool({ text, kind: 'todo', deadline: due, workdate: null, minutes: null, priority: 'mid', target_keys: targets.length ? targets : null, created_by: loggedInUserKey, created_at: today, ...link });
      const recipients = targets.length ? targets : staff.filter((s) => s.is_active && s.key !== loggedInUserKey).map((s) => s.key);
      // 依頼した人を渡すと、プッシュ通知も送られる
      recipients.forEach((key) => notify(key, 'pool_available', `新しい依頼タスク「${text}」が届きました`, loggedInUserKey));
      return;
    }
    // 担当者が決まった作業は、通常の依頼タスクと同じく「受け取り承認あり」で依頼する（通知・プッシュ通知つき）。
    // 生成した人自身が担当の作業も、同じく受け取り待ちの依頼として届く
    await upsertTask({
      staff_key: assign.key, text, duty: 'その他', priority: 'mid', status: '', done: false, done_date: null,
      deadline: due, workdate: today, minutes: null, restricted: false,
      from_pool: true, pending_approval: true,
      offered_by: loggedInUserKey, ...(project.note ? { comment: project.note } : {}), ...link,
    });
    notify(assign.key, 'task_offered', `${loggedInStaff?.name}さんから「${text}」の依頼が届きました`, loggedInUserKey);
  };

  const onGenerateWork = async ({ template, name, baseDate, rows, note }) => {
    try {
      const project = await upsertWorkProject({ name, template_id: template.id, template_name: template.name, base_date: baseDate || null, created_by: loggedInUserKey, ...(note ? { note } : {}) });
      for (const row of rows) await createWorkItem(project, row);
      showToast(`${rows.length}件のタスクを配りました`);
    } catch {
      showToast('生成に失敗しました', 'error');
    }
  };

  const onAddWorkItem = (project, row) => {
    createWorkItem(project, row).then(() => showToast()).catch(() => showToast('追加に失敗しました', 'error'));
  };

  // 作業ボードでの完了・未完了は GM・オーナーだけ。受け取り待ち・募集中のタスクも強制的に完了にできる
  const onToggleWorkDone = async (item) => {
    if (!isAdminRole(staff, roles, loggedInUserKey)) return;
    const me = loggedInStaff?.name || '';
    try {
      if (item.kind === 'task') {
        const t = item.row;
        if (t.done) {
          await upsertTask({ ...t, done: false, done_date: null });
          return;
        }
        await upsertTask({ ...t, done: true, done_date: today, status: '', pending_approval: false });
        const sent = new Set([loggedInUserKey]);
        if (t.staff_key !== loggedInUserKey) {
          if (t.status === 'review' && viewerIsOwner) notify(t.staff_key, 'review_confirmed', `${me}さんが「${t.text}」を確認し、完了になりました`, loggedInUserKey);
          else notify(t.staff_key, 'task_done', `${me}さんが「${t.text}」を完了にしました`);
          sent.add(t.staff_key);
        }
        if (t.offered_by && !sent.has(t.offered_by)) { notify(t.offered_by, 'task_offer_done', `${me}さんが依頼タスク「${t.text}」を完了にしました`); sent.add(t.offered_by); }
        notifyWorkDone(t, me, loggedInUserKey, sent);
      } else {
        // 募集中のタスクは、完了にした人（GM・オーナー）の完了済みタスクに置き換える
        const p = item.row;
        await removePool(p.id);
        const t = await upsertTask({
          staff_key: loggedInUserKey, text: p.text, duty: 'その他', priority: p.priority || 'mid', status: '', done: true, done_date: today,
          deadline: p.deadline || today, workdate: today, minutes: p.minutes ?? null, restricted: false, from_pool: false, pending_approval: false,
          offered_by: null, work_project_id: p.work_project_id ?? null, work_order: p.work_order ?? null, work_notify_keys: p.work_notify_keys ?? null,
        });
        notifyWorkDone(t || p, me, loggedInUserKey, new Set([loggedInUserKey]));
      }
      showToast('完了にしました');
    } catch {
      showToast('変更に失敗しました', 'error');
    }
  };

  // オーナーのタスクをスタッフが代理で完了にする（確認は画面側で出す）。オーナーとGMに知らせる
  const onProxyWorkDone = async (item) => {
    const t = item.row;
    if (item.kind !== 'task' || !canProxyDone(staff, roles, loggedInUserKey, t)) return;
    const me = loggedInStaff?.name || '';
    try {
      await upsertTask({ ...t, done: true, done_date: today, status: '', pending_approval: false });
      const sent = new Set([loggedInUserKey]);
      proxyDoneRecipients(staff, roles, t).forEach((key) => {
        if (sent.has(key)) return;
        sent.add(key);
        notify(key, 'work_done', `${me}さんがオーナーのタスク「${t.text}」を代理で完了しました`, loggedInUserKey);
      });
      if (t.offered_by && !sent.has(t.offered_by)) {
        sent.add(t.offered_by);
        notify(t.offered_by, 'task_offer_done', `${me}さんが依頼タスク「${t.text}」を代理で完了しました`);
      }
      notifyWorkDone(t, me, loggedInUserKey, sent);
      showToast('代理で完了しました');
    } catch {
      showToast('変更に失敗しました', 'error');
    }
  };

  // 担当の変更。タスク⇔募集の切り替えは行を作り直し、担当者の変更はタスクをそのまま更新する
  const onReassignWorkItem = async (item, assign) => {
    const project = workProjects.find((p) => p.id === item.row.work_project_id);
    if (!project) return;
    try {
      if (item.kind === 'task' && assign.type !== 'open') {
        // 担当者を変えたら、新しい担当者に通常の依頼として出し直す（受け取り承認あり）
        const t = item.row;
        if (t.staff_key === assign.key) return;
        await upsertTask({ ...t, staff_key: assign.key, pending_approval: true, from_pool: true, offered_by: loggedInUserKey });
        notify(assign.key, 'task_offered', `${loggedInStaff?.name}さんから「${t.text}」の依頼が届きました`, loggedInUserKey);
        if (t.staff_key !== assign.key && t.staff_key !== loggedInUserKey) notify(t.staff_key, 'work_assigned', `「${t.text}」の担当が${staff.find((s) => s.key === assign.key)?.name || ''}さんに変わりました`);
      } else if (item.kind === 'pool' && assign.type === 'open') {
        await upsertPool({ ...item.row, target_keys: assign.targets?.length ? assign.targets : null });
        // 依頼先に新しく加わった人だけに知らせる（変更前が「全員」なら、もう全員に届いている）
        const before = item.row.target_keys || [];
        if (before.length) {
          const after = assign.targets?.length ? assign.targets : staff.filter((s) => s.is_active && s.key !== loggedInUserKey).map((s) => s.key);
          after.filter((key) => !before.includes(key)).forEach((key) => notify(key, 'pool_available', `新しい依頼タスク「${item.row.text}」が届きました`, loggedInUserKey));
        }
      } else {
        if (item.kind === 'task') await removeTask(item.id); else await removePool(item.id);
        await createWorkItem(project, { title: item.title, deadline: item.deadline, order: item.order === 999 ? null : item.order, assign, notifyKeys: item.row.work_notify_keys });
      }
      showToast('担当を変更しました');
    } catch {
      showToast('変更に失敗しました', 'error');
    }
  };

  const onDeleteWorkItem = (item) => (item.kind === 'task' ? removeTask(item.id) : removePool(item.id)).catch(() => showToast('削除に失敗しました', 'error'));

  const onSaveWorkProject = async (project, fields, shiftDays) => {
    try {
      const saved = await upsertWorkProject({ ...project, ...fields, edited_at: new Date().toISOString() });
      const renamed = saved.name !== project.name;
      // メモを変えたら、タスクのメモも変える（担当者が自分でメモを書き換えたタスクはそのまま）
      const oldNote = project.note || '';
      const noteChanged = (saved.note || '') !== oldNote;
      if (renamed || shiftDays || noteChanged) {
        const shift = (d) => (d && shiftDays ? addDays(d, shiftDays) : d);
        for (const t of tasks.filter((x) => x.work_project_id === project.id)) {
          const comment = noteChanged && (t.comment || '') === oldNote ? (saved.note || null) : t.comment;
          await upsertTask({ ...t, text: renamed ? replaceProjectName(t.text, saved.name) : t.text, deadline: t.done ? t.deadline : shift(t.deadline), comment });
        }
        if (renamed || shiftDays) {
          for (const p of poolTasks.filter((x) => x.work_project_id === project.id)) {
            await upsertPool({ ...p, text: renamed ? replaceProjectName(p.text, saved.name) : p.text, deadline: shift(p.deadline) });
          }
        }
      }
      showToast();
    } catch {
      showToast('保存に失敗しました', 'error');
    }
  };

  const onDeleteWorkProject = async (project) => {
    try {
      for (const t of tasks.filter((x) => x.work_project_id === project.id)) await removeTask(t.id);
      for (const p of poolTasks.filter((x) => x.work_project_id === project.id)) await removePool(p.id);
      await removeWorkProjectRow(project.id);
      showToast('削除しました');
    } catch {
      showToast('削除に失敗しました', 'error');
    }
  };

  const onSaveWorkTemplate = (template) => {
    upsertWorkTemplate({ ...template, edited_at: new Date().toISOString() }).then(() => showToast()).catch((e) => { console.error('work_templates', e); showToast('保存に失敗しました', 'error'); });
  };
  const onDeleteWorkTemplate = (id) => removeWorkTemplateRow(id).then(() => showToast('削除しました')).catch(() => showToast('削除に失敗しました', 'error'));

  // --- 設定 ---
  const onReorderStaff = (newOrderArr) => {
    const withOrder = newOrderArr.map((s, i) => ({ ...s, sort_order: i }));
    setData((d) => ({ ...d, staff: withOrder }));
    withOrder.forEach((s) => upsertItem('staff', s, 'key').catch(() => {}));
    showToast();
  };
  const onUpdateStaffField = (key, partial) => {
    const s = staff.find((x) => x.key === key);
    if (!s) return;
    if (partial.role) {
      const newRole = roles.find((r) => r.key === partial.role);
      if (newRole?.is_owner) {
        const prevOwner = staff.find((x) => x.key !== key && roles.find((r) => r.key === x.role)?.is_owner);
        if (prevOwner) upsertStaff({ ...prevOwner, role: 'GM' });
      }
    }
    upsertStaff({ ...s, ...partial }).then(() => showToast());
  };
  // 退職処理。staffレコードはDELETEせず、is_activeをfalseに更新するだけにする。
  // 過去のタスク・評価等はstaff_key経由でそのまま参照され続け、Authユーザーも削除しない
  const onArchiveStaff = async (key) => {
    const s = staff.find((x) => x.key === key);
    if (!s) return { ok: false, message: 'エラーが発生しました' };
    try {
      await upsertStaff({ ...s, is_active: false });
    } catch {
      return { ok: false, message: '退職処理に失敗しました' };
    }
    // 退職した人の繰り返しタスクは止める（作成済みのタスクは残す）
    let stopFailed = false;
    try {
      await Promise.all(data.recurringTasks.filter((rt) => rt.active && rt.staff_key === key).map((rt) => upsertRecurringTask({ id: rt.id, active: false })));
    } catch {
      stopFailed = true;
    }
    if (si === key) { setSi(null); setView('overview'); }
    if (loggedInUserKey === key) logout();
    if (stopFailed) return { ok: false, message: '退職処理はできましたが、繰り返しタスクを止められませんでした。一度「再有効化」してから、もう一度退職処理をしてください' };
    showToast('退職処理をしました');
    return { ok: true };
  };
  // 再有効化。is_activeをtrueに戻すだけで、同じAuthアカウントで再びログインできるようになる
  const onReactivateStaff = async (key) => {
    const s = staff.find((x) => x.key === key);
    if (!s) return { ok: false, message: 'エラーが発生しました' };
    try {
      await upsertStaff({ ...s, is_active: true });
    } catch {
      return { ok: false, message: '再有効化に失敗しました' };
    }
    showToast('再有効化しました');
    return { ok: true };
  };
  const onAddStaff = async ({ name, stores, role, email, initialPassword }) => {
    const key = `staff_${Date.now()}`;
    if (roles.find((r) => r.key === role)?.is_owner) {
      const prevOwner = staff.find((x) => roles.find((r) => r.key === x.role)?.is_owner);
      if (prevOwner) upsertStaff({ ...prevOwner, role: 'GM' });
    }
    // Supabase Authユーザー作成とstaffレコード作成をEdge Function側で一連の処理として行う
    // （Auth作成成功→staff INSERT失敗、またはその逆、という中途半端な状態を避けるため）
    const result = await createStaffWithAuth({
      key, name, stores, role, email, initialPassword,
      sortOrder: staff.length, hireDate: today,
    });
    if (!result.ok) return result;
    setData((d) => ({ ...d, staff: [...d.staff, result.staff] }));
    showToast();
    return { ok: true };
  };
  const onTogglePerm = (roleKey, permKey, value) => {
    const r = roles.find((x) => x.key === roleKey);
    if (r) upsertRole({ ...r, [permKey]: value }).then(() => showToast());
  };
  const onToggleViewScope = (roleKey, targetKey, checked) => {
    const r = roles.find((x) => x.key === roleKey);
    if (!r) return;
    const scope = checked ? [...r.view_scope, targetKey] : r.view_scope.filter((x) => x !== targetKey);
    upsertRole({ ...r, view_scope: scope }).then(() => showToast());
  };
  const onAddRole = ({ label, can_login, can_edit, show_in_overview, view_scope }) => {
    const key = `role_${Date.now()}`;
    upsertRole({ key, label, can_login, can_edit, show_in_overview, is_owner: false, view_scope, is_base_role: false }).then(() => showToast());
  };
  const onDeleteRole = (roleKey) => {
    removeRoleRow(roleKey).then(() => {
      roles.forEach((r) => {
        if (r.key !== roleKey && r.view_scope.includes(roleKey)) {
          upsertRole({ ...r, view_scope: r.view_scope.filter((x) => x !== roleKey) });
        }
      });
      showToast();
    });
  };
  const onResetPassword = async (key, newPassword) => {
    const s = staff.find((x) => x.key === key);
    if (!s) return { ok: false, message: 'エラーが発生しました' };
    // 実際のログインに使われるSupabase Authのパスワードを更新する。
    // 権限確認（GM/オーナーか）はEdge Function側で必ず再判定される
    const result = await resetStaffPassword(key, newPassword);
    if (!result.ok) return result;
    showToast('パスワードを変更しました');
    return { ok: true };
  };
  const onChangeOwnPassword = async (currentPassword, newPassword) => {
    const s = staff.find((x) => x.key === loggedInUserKey);
    if (!s || !s.email) return { ok: false, message: 'エラーが発生しました' };
    // updateUser自体は現在のパスワードを検証しないため、先にsignInWithPasswordで
    // 現在のパスワードを再確認してから新しいパスワードに変更する
    const { error: reauthError } = await supabase.auth.signInWithPassword({ email: s.email, password: currentPassword });
    if (reauthError) return { ok: false, message: '現在のパスワードが正しくありません' };
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    if (updateError) return { ok: false, message: 'パスワードの変更に失敗しました' };
    showToast('パスワードを変更しました');
    return { ok: true };
  };

  // --- 個人ページ：タスク ---
  const onAddTask = (staffKey, fields) => {
    upsertTask({ staff_key: staffKey, text: fields.text, duty: fields.duty, priority: fields.priority || 'mid', status: '', done: false, done_date: null, deadline: fields.deadline, workdate: fields.workdate || today, minutes: fields.minutes, restricted: !!fields.restricted }).then(() => showToast());
  };
  const onDeleteTask = (id) => removeTask(id);
  const onAddRecurringTask = (staffKey, fields) => {
    upsertRecurringTask({
      staff_key: staffKey, text: fields.text, duty: fields.duty, priority: fields.priority || 'mid', minutes: fields.minutes,
      kind: fields.kind, weekday: fields.kind === 'weekly' ? fields.weekday : null, day_of_month: fields.kind === 'monthly' ? fields.dayOfMonth : null,
      deadline_offset_days: fields.deadlineOffsetDays || 0, active: true, last_generated_date: null,
    }).then((saved) => {
      const generatesToday = pendingOccurrences(saved, isoDate(new Date())).length > 0;
      generateOccurrencesFor(saved, tasks);
      showToast(generatesToday ? '繰り返しタスクを設定し、本日分をタスクに追加しました' : `繰り返しタスクを設定しました（${recurrenceLabel(saved)}に追加されます）`);
    });
  };
  const onStopRecurringTask = (recurringTaskId) => {
    upsertRecurringTask({ id: recurringTaskId, active: false }).then(() => showToast('繰り返しを停止しました'));
  };
  const onSaveTaskEdit = (id, updates) => {
    const t = tasks.find((x) => x.id === id);
    if (t) upsertTask({ ...t, ...updates }).then(() => showToast());
  };
  // 確認待ち：スタッフはコメント付きで依頼し、オーナーは「確認した」（＝完了）か「差し戻し」で返す
  const onTaskStatusChange = (id, status) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    const isMine = t.staff_key === loggedInUserKey;
    if (status === 'review' && t.status !== 'review' && !viewerIsOwner) { setReviewRequestId(id); return; }
    if (status === '' && t.status === 'review' && viewerIsOwner && !isMine) { setReviewReturnId(id); return; }
    const withdrawn = t.status === 'review' && status === '' && !viewerIsOwner;
    if (withdrawn && !window.confirm('オーナーへの確認依頼を取り下げますか？')) return;
    upsertTask({ ...t, status }).then(() => showToast(withdrawn ? '確認依頼を取り下げました' : undefined)).catch(() => showToast('変更に失敗しました', 'error'));
  };
  const onRequestReview = async (t, comment) => {
    try {
      await upsertTask({ ...t, status: 'review', review_comment: comment || null, review_feedback: null });
    } catch {
      showToast('確認依頼を送れませんでした', 'error');
      return false;
    }
    setReviewRequestId(null);
    showToast('オーナーに確認を依頼しました');
    const staffName = staff.find((x) => x.key === t.staff_key)?.name || '';
    staff.filter((o) => o.is_active && o.key !== t.staff_key && isOwnerRole(staff, roles, o.key))
      .forEach((o) => notify(o.key, 'review_owner', `${staffName}さんから「${t.text}」の確認依頼が届きました${comment ? `：${comment}` : ''}`, loggedInUserKey));
    return true;
  };
  const onReturnReview = async (t, comment) => {
    try {
      await upsertTask({ ...t, status: '', review_feedback: comment || null });
    } catch {
      showToast('差し戻しに失敗しました', 'error');
      return false;
    }
    setReviewReturnId(null);
    setDismissedReviewIds((ids) => ids.filter((id) => id !== t.id));
    showToast('差し戻しました');
    notify(t.staff_key, 'review_returned', `${loggedInStaff?.name}さんが「${t.text}」を差し戻しました${comment ? `：${comment}` : ''}`, loggedInUserKey);
    return true;
  };
  const onReleaseTaskToPool = (id) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    removeTask(id).then(() => {
      upsertPool({ text: t.text, kind: 'todo', deadline: t.deadline, workdate: null, minutes: t.minutes, created_at: today, work_project_id: t.work_project_id ?? null, work_order: t.work_order ?? null, work_notify_keys: t.work_notify_keys ?? null }).then(() => showToast());
    });
  };

  // --- 個人ページ：成長目標 ---
  const notifyAdmins = (message) => {
    staff
      .filter((s) => s.key !== loggedInUserKey && isAdminRole(staff, roles, s.key))
      .forEach((s) => notify(s.key, 'goal_deleted', message));
  };
  const onAddGoal = (staffKey, title) => {
    const order = goals.filter((g) => g.staff_key === staffKey).length;
    upsertGoal({ staff_key: staffKey, title, sort_order: order });
  };
  const onRenameGoal = (goalId, title) => {
    const g = goals.find((x) => x.id === goalId);
    if (!g || title === g.title) return;
    renameWithTimestamp('goals', goalId, { title }).then((saved) => {
      setData((d) => ({ ...d, goals: d.goals.map((x) => (x.id === goalId ? saved : x)) }));
    });
  };
  const onDeleteGoal = (goalId) => {
    const g = goals.find((x) => x.id === goalId);
    if (!g) return;
    const staffName = staff.find((s) => s.key === g.staff_key)?.name || '';
    const removedInitiativeIds = goalInitiatives.filter((i) => i.goal_id === goalId).map((i) => i.id);
    removeGoalRow(goalId).then(() => {
      setData((d) => ({
        ...d,
        goalInitiatives: d.goalInitiatives.filter((i) => i.goal_id !== goalId),
        goalMilestones: d.goalMilestones.filter((m) => !removedInitiativeIds.includes(m.initiative_id)),
      }));
      showToast();
      notifyAdmins(`${staffName}さんの目標「${g.title}」が削除されました`);
    });
  };
  const onAddInitiative = (goalId, text) => {
    const order = goalInitiatives.filter((i) => i.goal_id === goalId).length;
    upsertInitiative({ goal_id: goalId, text, sort_order: order });
  };
  const onRenameInitiative = (initiativeId, text) => {
    const i = goalInitiatives.find((x) => x.id === initiativeId);
    if (!i || text === i.text) return;
    renameWithTimestamp('goal_initiatives', initiativeId, { text }).then((saved) => {
      setData((d) => ({ ...d, goalInitiatives: d.goalInitiatives.map((x) => (x.id === initiativeId ? saved : x)) }));
    });
  };
  const onDeleteInitiative = (initiativeId) => {
    const i = goalInitiatives.find((x) => x.id === initiativeId);
    if (!i) return;
    const g = goals.find((x) => x.id === i.goal_id);
    const staffName = g ? staff.find((s) => s.key === g.staff_key)?.name || '' : '';
    removeInitiativeRow(initiativeId).then(() => {
      setData((d) => ({ ...d, goalMilestones: d.goalMilestones.filter((m) => m.initiative_id !== initiativeId) }));
      showToast();
      notifyAdmins(`${staffName}さんの取り組み「${i.text}」が削除されました`);
    });
  };
  const onAddMilestone = (initiativeId, text) => {
    const order = goalMilestones.filter((m) => m.initiative_id === initiativeId).length;
    upsertMilestone({ initiative_id: initiativeId, text, done: false, sort_order: order });
  };
  const onToggleMilestone = (milestoneId) => {
    const m = goalMilestones.find((x) => x.id === milestoneId);
    if (m) upsertMilestone({ ...m, done: !m.done });
  };
  const onRenameMilestone = (milestoneId, text) => {
    const m = goalMilestones.find((x) => x.id === milestoneId);
    if (!m || text === m.text) return;
    upsertMilestone({ ...m, text });
  };
  const onDeleteMilestone = (milestoneId) => {
    const m = goalMilestones.find((x) => x.id === milestoneId);
    if (!m) return;
    const i = goalInitiatives.find((x) => x.id === m.initiative_id);
    const g = i ? goals.find((x) => x.id === i.goal_id) : null;
    const staffName = g ? staff.find((s) => s.key === g.staff_key)?.name || '' : '';
    removeMilestoneRow(milestoneId).then(() => {
      showToast();
      notifyAdmins(`${staffName}さんのマイルストーン「${m.text}」が削除されました`);
    });
  };

  // --- 個人ページ：評価 ---
  const onSaveProfile = (fields) => {
    const s = staff.find((x) => x.key === si);
    if (s) upsertStaff({ ...s, ...fields }).then(() => showToast());
  };
  const onCreateRecord = async (fields) => {
    const saved = await upsertEvalRecord({ staff_key: si, ...fields, created_at: today, updated_at: today });
    showToast();
    return saved;
  };
  const onSaveRecord = (id, fields) => {
    const r = evalRecords.find((x) => x.id === id);
    if (r) upsertEvalRecord({ ...r, ...fields, updated_at: today }).then(() => showToast());
  };
  const onPublishRecord = (id) => {
    const r = evalRecords.find((x) => x.id === id);
    if (!r) return;
    const published = !r.published;
    upsertEvalRecord({ ...r, published }).then(() => {
      if (published) {
        notify(r.staff_key, 'eval_published', '面談記録が公開されました');
        showToast('面談記録を公開しました');
      } else {
        showToast('公開を取り消しました');
      }
    });
  };
  const onPrint = (staffName, record) => setPrintData({ staffName, record });
  const onSaveMonthlyEvalComment = (recordId, comment) => {
    const r = monthlyEvalRecords.find((x) => x.id === recordId);
    if (!r) return;
    upsertMonthlyEvalRecord({ ...r, comment }).then(() => {
      showToast();
      notify(r.staff_key, 'eval_comment', `${monthLabel(r.year_month)}の月次評価にコメントが届きました`);
    });
  };

  // --- 個人ページ：新人研修 ---
  const onStartTraining = (staffKey) => {
    const s = staff.find((x) => x.key === staffKey);
    if (!s || s.training_started_at) return;
    upsertStaff({ ...s, training_started_at: new Date().toISOString() }).then(() => {
      upsertGoal({ staff_key: staffKey, title: '研修を完了する', is_training: true, training_kind: 'base', sort_order: 0 }).then(() => {
        notify(staffKey, 'training_started', '新人研修が開始されました');
        showToast();
      });
    });
  };
  const onToggleTrainingItem = (staffKey, itemId, field) => {
    // 追加スキルアップ研修の項目チェックは本人が自由に操作できるが、
    // カテゴリ単位の最終チェック（item_idの末尾が"final"）は常にSM・GM限定。
    // 新人研修側の「できる」チェックも従来通りSM・GM限定。
    const isAdvancedGroupItem = Number(itemId.split('-')[0]) === ADVANCED_GROUP_INDEX && !itemId.endsWith('-final');
    const needsConfirm = !isAdvancedGroupItem && field === 'can';
    if (needsConfirm && !canConfirmTraining(staff, roles, loggedInUserKey)) return;
    const existing = trainingProgress.find((p) => p.staff_key === staffKey && p.item_id === itemId);
    const base = existing || { staff_key: staffKey, item_id: itemId, taught: false, can: false };
    const updated = { ...base, [field]: !base[field] };
    if (field === 'taught' && !updated.taught) updated.can = false;
    upsertTrainingProgress(updated);
  };
  const onAddOnlineStoreModule = (staffKey) => {
    if (!canConfirmTraining(staff, roles, loggedInUserKey)) return;
    const s = staff.find((x) => x.key === staffKey);
    if (!s || s.training_online_store) return;
    upsertStaff({ ...s, training_online_store: true }).then(() => showToast());
  };
  const onStartAdvancedTraining = (staffKey) => {
    if (!canConfirmTraining(staff, roles, loggedInUserKey)) return;
    const s = staff.find((x) => x.key === staffKey);
    if (!s || s.advanced_training_started_at) return;
    upsertStaff({ ...s, advanced_training_started_at: new Date().toISOString() }).then(() => {
      upsertGoal({ staff_key: staffKey, title: 'スキルアップ研修を完了する', is_training: true, training_kind: 'advanced', sort_order: 1 }).then(() => {
        notify(staffKey, 'training_started', '追加スキルアップ研修が開始されました');
        showToast();
      });
    });
  };

  // 作業ボードでは左のサイドバーを常に隠し、ヘッダー左の≡から開く
  const isWorkBoard = view === 'workboard' || view === 'worktemplates';

  const topbarTitle = view === 'personal' ? (staff.find((s) => s.key === si)?.name ?? '')
    : view === 'home' ? (loggedInStaff?.name ?? '')
    : (VIEW_TITLES[view] || view);

  return (
    <div className="flex h-screen overflow-hidden text-[14px] text-stone-900" style={{ fontFamily: 'inherit' }}>
      <Sidebar
        overlay={isWorkBoard}
        collapsed={collapsed}
        staff={staff}
        roles={roles}
        view={view}
        si={si}
        onGoView={goView}
        onGoPersonal={goPersonal}
        onTrySettings={trySettings}
        onClose={() => setCollapsed(true)}
      />
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="px-2.5 sm:px-3.5 pb-2.5 pt-11 sm:pt-[max(0.625rem,env(safe-area-inset-top))] border-b border-stone-100 flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
          <button type="button" onClick={() => setCollapsed((c) => !c)} className={`text-stone-500 text-lg px-1.5 py-0.5 rounded hover:bg-stone-100 ${isWorkBoard ? '' : 'md:hidden'}`} aria-label="メニュー">{isWorkBoard ? '≡' : '☰'}</button>
          <span className="text-base font-semibold flex-1 min-w-0 truncate">{topbarTitle}</span>
          <button type="button" onClick={() => { setQuickAddMode('task'); setQuickAddOpen(true); }} className="text-stone-900 text-base font-semibold leading-none px-1 flex-shrink-0" aria-label="タスク追加">＋</button>
          <button type="button" onClick={() => setCalendarOpen(true)} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-stone-100 flex-shrink-0" aria-label="カレンダー">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-stone-600">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </button>
          {loggedInStaff && (
            <button type="button" onClick={() => goPersonal(loggedInUserKey)} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-stone-100 flex-shrink-0" aria-label="マイページ">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-stone-600">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 20c0-4.4 3.6-7 8-7s8 2.6 8 7" />
              </svg>
            </button>
          )}
          <button type="button" onClick={openMemos} className="relative w-7 h-7 flex items-center justify-center rounded-full hover:bg-stone-100 flex-shrink-0" aria-label="メモ">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-stone-600">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            {unreadMemoCount > 0 && (
              <span className="absolute top-0.5 right-0.5 w-[7px] h-[7px] rounded-full bg-[#E24B4A] border border-white" />
            )}
          </button>
          <button type="button" onClick={openNotifications} className="relative w-7 h-7 flex items-center justify-center rounded-full hover:bg-stone-100 flex-shrink-0" aria-label="通知">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-stone-600">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {unreadAlertCount > 0 && (
              <span className="absolute top-0.5 right-0.5 w-[7px] h-[7px] rounded-full bg-[#E24B4A] border border-white" />
            )}
          </button>
          {loggedInStaff && (
            <button type="button" onClick={logout} className="px-2 sm:px-2.5 py-1 rounded-md border border-stone-300 bg-white text-[11px] flex-shrink-0 whitespace-nowrap">ログアウト</button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-4 bg-[#F5F3EE]">
          {view === 'home' && (
            <HomeView
              staff={staff} roles={roles} tasks={tasks} onSetTodayStore={onSetTodayStore}
              storeWeeklyTasks={storeWeeklyTasks} onAddWeeklyTask={onAddWeeklyTask} onDeleteWeeklyTask={onDeleteWeeklyTask}
              dailyChecklistItems={dailyChecklistItems} dailyChecklistChecks={dailyChecklistChecks}
              onAddDailyChecklistItem={onAddDailyChecklistItem} onDeleteDailyChecklistItem={onDeleteDailyChecklistItem}
              onToggleDailyChecklistCheck={onToggleDailyChecklistCheck}
            />
          )}
          {view === 'overview' && (
            <OverviewView
              staff={staff} roles={roles} tasks={tasks} poolTasks={poolTasks}
              onClaimPool={onClaimPool} onDeletePool={onDeletePool}
              onToggleTaskDone={onToggleTaskDone} onOpenPersonal={goPersonal}
              onDeleteTask={onDeleteTask} onSaveTaskEdit={onSaveTaskEdit} onTaskStatusChange={onTaskStatusChange}
              onReleaseTaskToPool={onReleaseTaskToPool} onConvertToRequest={onConvertToRequest} onStopRecurringTask={onStopRecurringTask}
            />
          )}
          {view === 'storetodos' && (
            <StoreTodosView
              staff={staff} roles={roles} storeTodos={storeTodos} storeMonthNotes={storeMonthNotes}
              onAdd={onAddStoreTodo} onToggle={onToggleStoreTodo} onDelete={onDeleteStoreTodo}
              onSaveComment={onSaveStoreMonthComment}
              onUploadPdf={onUploadMeetingPdf}
            />
          )}
          {view === 'manuals' && (
            <ManualsView
              staff={staff} roles={roles} manualCategories={manualCategories} manuals={manuals}
              onAddCategory={onAddManualCategory} onRenameCategory={onRenameManualCategory} onDeleteCategory={onDeleteManualCategory}
              onAddLink={onAddManualLink} onUploadPdf={onUploadManualPdf} onDeleteManual={onDeleteManual}
            />
          )}
          {view === 'links' && (
            <ManualsView
              labels={LINK_LABELS}
              staff={staff} roles={roles} manualCategories={linkCategories} manuals={links}
              onAddCategory={onAddLinkCategory} onRenameCategory={onRenameLinkCategory} onDeleteCategory={onDeleteLinkCategory}
              onAddLink={onAddLinkItem} onUploadPdf={onUploadLinkPdf} onDeleteManual={onDeleteLink}
            />
          )}
          {view === 'guide' && <GuideView />}
          {(view === 'workboard' || view === 'worktemplates') && (
            <WorkBoardView
              tab={view === 'worktemplates' ? 'templates' : 'progress'} onTab={(t) => goView(t === 'templates' ? 'worktemplates' : 'workboard')}
              staff={staff} roles={roles} tasks={tasks} poolTasks={poolTasks}
              canForceDone={isAdminRole(staff, roles, loggedInUserKey)}
              workTemplates={workTemplates} workProjects={workProjects} workBoardReady={workBoardReady}
              onGenerate={onGenerateWork} onSaveTemplate={onSaveWorkTemplate} onDeleteTemplate={onDeleteWorkTemplate}
              onToggleDone={onToggleWorkDone} onProxyDone={onProxyWorkDone} canProxyDone={(t) => canProxyDone(staff, roles, loggedInUserKey, t)} onReassign={onReassignWorkItem} onAddItem={onAddWorkItem} onDeleteItem={onDeleteWorkItem}
              onSaveProject={onSaveWorkProject} onDeleteProject={onDeleteWorkProject}
            />
          )}
          {view === 'settings' && loggedInUserKey && (
            <SettingsView
              staff={staff} roles={roles}
              isAdmin={isAdminRole(staff, roles, loggedInUserKey)}
              canAssignOwner={canAssignOwner(staff, roles, loggedInUserKey)}
              onReorderStaff={onReorderStaff} onUpdateStaffField={onUpdateStaffField} onArchiveStaff={onArchiveStaff} onReactivateStaff={onReactivateStaff} onAddStaff={onAddStaff}
              onTogglePerm={onTogglePerm} onToggleViewScope={onToggleViewScope} onAddRole={onAddRole} onDeleteRole={onDeleteRole}
              onResetPassword={onResetPassword} onChangeOwnPassword={onChangeOwnPassword}
            />
          )}
          {view === 'owner' && (
            viewerIsOwner ? (
              <OwnerView
                staff={staff} roles={roles} tasks={tasks} goals={goals} goalInitiatives={goalInitiatives} goalMilestones={goalMilestones}
                onGoPersonalEval={goPersonalEval}
                onToggleTaskDone={onToggleTaskDone} onDeleteTask={onDeleteTask} onSaveTaskEdit={onSaveTaskEdit}
                onTaskStatusChange={onTaskStatusChange} onReleaseTaskToPool={onReleaseTaskToPool} onConvertToRequest={onConvertToRequest} onStopRecurringTask={onStopRecurringTask}
                onApproveTaskOffer={onApproveTaskOffer} onHandOffTaskOffer={onHandOffTaskOffer}
                onAddGoal={onAddGoal} onRenameGoal={onRenameGoal} onDeleteGoal={onDeleteGoal}
                onAddInitiative={onAddInitiative} onRenameInitiative={onRenameInitiative} onDeleteInitiative={onDeleteInitiative}
                onAddMilestone={onAddMilestone} onToggleMilestone={onToggleMilestone}
                onRenameMilestone={onRenameMilestone} onDeleteMilestone={onDeleteMilestone}
              />
            ) : (
              <OwnerReviewQueue
                staff={staff} tasks={tasks}
                ownerKey={currentOwnerKey(staff, roles)}
                ownerName={staff.find((s) => s.key === currentOwnerKey(staff, roles))?.name || ''}
                onGoPersonalEval={goPersonalEval}
              />
            )
          )}
          {view === 'personal' && si && canViewPersonal(si) && (
            <PersonalView
              staffKey={si} staff={staff} roles={roles} tasks={tasks} goals={goals} goalInitiatives={goalInitiatives} goalMilestones={goalMilestones}
              storeTodos={storeTodos} evalRecords={evalRecords} monthlyEvalRecords={monthlyEvalRecords} trainingProgress={trainingProgress}
              initialTab={personalTab}
              onToggleTaskDone={onToggleTaskDone} onDeleteTask={onDeleteTask}
              onSaveTaskEdit={onSaveTaskEdit} onTaskStatusChange={onTaskStatusChange} onReleaseTaskToPool={onReleaseTaskToPool}
              onApproveTaskOffer={onApproveTaskOffer} onHandOffTaskOffer={onHandOffTaskOffer} onConvertToRequest={onConvertToRequest} onStopRecurringTask={onStopRecurringTask}
              onAddGoal={onAddGoal} onRenameGoal={onRenameGoal} onDeleteGoal={onDeleteGoal}
              onAddInitiative={onAddInitiative} onRenameInitiative={onRenameInitiative} onDeleteInitiative={onDeleteInitiative}
              onAddMilestone={onAddMilestone} onToggleMilestone={onToggleMilestone}
              onRenameMilestone={onRenameMilestone} onDeleteMilestone={onDeleteMilestone}
              onSaveProfile={onSaveProfile} onCreateRecord={onCreateRecord} onSaveRecord={onSaveRecord} onPublishRecord={onPublishRecord} onPrint={onPrint}
              onSaveMonthlyEvalComment={onSaveMonthlyEvalComment}
              onStartTraining={onStartTraining} onToggleTrainingItem={onToggleTrainingItem} onAddOnlineStoreModule={onAddOnlineStoreModule}
              onStartAdvancedTraining={onStartAdvancedTraining}
            />
          )}
        </div>
      </div>
      <LoginModal staff={staff} roles={roles} />
      <QuickAddModal
        open={quickAddOpen}
        onClose={() => { setQuickAddOpen(false); setQuickAddPrefill(null); }}
        staff={staff}
        roles={roles}
        duties={loggedInStaff?.duties || []}
        onAddTask={(fields) => onAddTask(loggedInUserKey, fields)}
        onAddRecurringTask={(fields) => onAddRecurringTask(loggedInUserKey, fields)}
        onAddPool={(text, kind, deadline, priority, targetKeys, broadcastAll, excludeOwner) => {
          const src = quickAddPrefill?.sourceTaskId ? tasks.find((t) => t.id === quickAddPrefill.sourceTaskId) : null;
          const extra = src?.work_project_id ? { work_project_id: src.work_project_id, work_order: src.work_order ?? null, work_notify_keys: src.work_notify_keys ?? null } : {};
          onAddPool(text, kind, deadline, priority, targetKeys, broadcastAll, excludeOwner, extra);
          if (quickAddPrefill?.sourceTaskId) removeTask(quickAddPrefill.sourceTaskId);
          setQuickAddPrefill(null);
        }}
        onSendMemo={onSendMemo}
        initialMode={quickAddMode}
        prefill={quickAddPrefill}
        canRestrictTask={loggedInUserKey ? canRestrictTask(staff, roles, loggedInUserKey) : false}
        canPostAssignPool={loggedInUserKey ? isAdminRole(staff, roles, loggedInUserKey) : false}
      />
      <TaskOfferModal
        offers={offersToPopup}
        staff={staff}
        canHandOff={isAdminRole(staff, roles, loggedInUserKey)}
        onApprove={(id, deadline) => { onApproveTaskOffer(id, deadline); setDismissedOfferIds((ids) => [...ids, id]); }}
        onHandOff={(id, newKey) => { onHandOffTaskOffer(id, newKey); setDismissedOfferIds((ids) => [...ids, id]); }}
        onClose={() => setDismissedOfferIds((ids) => [...ids, ...offersToPopup.map((t) => t.id)])}
      />
      {!reviewReturnTask && (
        <ReviewInboxModal
          tasks={reviewsToPopup}
          staff={staff}
          onConfirm={(t) => onToggleTaskDone(t.staff_key, t.id).catch(() => showToast('変更に失敗しました', 'error'))}
          onReturn={(t) => setReviewReturnId(t.id)}
          onLater={(t) => setDismissedReviewIds((ids) => [...ids, t.id])}
          onClose={() => setDismissedReviewIds((ids) => [...ids, ...reviewsToPopup.map((t) => t.id)])}
        />
      )}
      {reviewRequestTask && (
        <ReviewRequestDialog key={reviewRequestTask.id} task={reviewRequestTask} onSubmit={(c) => onRequestReview(reviewRequestTask, c)} onClose={() => setReviewRequestId(null)} />
      )}
      {reviewReturnTask && (
        <ReviewReturnDialog
          key={reviewReturnTask.id}
          task={reviewReturnTask}
          staffName={staff.find((s) => s.key === reviewReturnTask.staff_key)?.name || ''}
          onSubmit={(c) => onReturnReview(reviewReturnTask, c)}
          onClose={() => setReviewReturnId(null)}
        />
      )}
      <NotificationPanel
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        onDeleteNotification={onDeleteNotification}
        onClearNotifications={onClearNotifications}
        onEnablePush={() => subscribeToPush(loggedInUserKey)}
      />
      <MemoPanel
        open={memoOpen}
        onClose={() => setMemoOpen(false)}
        notifications={notifications}
        onDeleteNotification={onDeleteNotification}
        onRetractMemo={onRetractMemo}
        onOpenMemoCompose={() => { setMemoOpen(false); setQuickAddMode('memo'); setQuickAddOpen(true); }}
      />
      <CalendarModal
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        staff={staff}
        roles={roles}
        tasks={tasks}
        onOpenPersonal={goPersonal}
      />
      <Toast />
      <PrintRecord data={printData} onDone={() => setPrintData(null)} />
    </div>
  );
}
