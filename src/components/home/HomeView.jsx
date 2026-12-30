import { useEffect, useRef, useState } from 'react';
import { STORE_INFO, STORE_KEYS } from '../../constants';
import { homeTasksForDate, homeTasksForRoleView, pendingReviewDueByDate, importantTasksForStaff } from '../../lib/selectors';
import ReminderCard from '../common/ReminderCard';
import { findRole } from '../../lib/permissions';
import { isoDate, businessDayJST } from '../../utils';
import { useSession } from '../../context/SessionContext';
import { getYesterdayReport, addToReadBy } from '../../lib/db';
import WeeklyTasksSection from './WeeklyTasksSection';
import DailyChecklistCard from './DailyChecklistCard';

const dateLabel = (d) => d.slice(5).replace('-', '/');
const weekdayLabel = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { weekday: 'short' });
};

const SWIPE_THRESHOLD = 50;

function DayPage({ day, items, weeklySections }) {
  return (
    <div className="w-full flex-shrink-0 px-4">
      <div className="text-[12px] text-stone-400 mb-3">{dateLabel(day.date)} {weekdayLabel(day.date)}</div>
      {items.length === 0 ? (
        <p className="text-xs text-stone-400">{day.emptyText}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {items.map((item) => (
            <div key={item.id} className="flex justify-between items-baseline gap-2 text-[13px]">
              <span className="min-w-0 truncate">・{item.text}</span>
              <span className="text-stone-500 flex-shrink-0">{item.staffName}</span>
            </div>
          ))}
        </div>
      )}
      {weeklySections.map((sec) => (
        <div key={sec.storeKey}>
          <div className="h-px bg-stone-100 my-3" />
          <WeeklyTasksSection {...sec} />
        </div>
      ))}
    </div>
  );
}

export default function HomeView({
  staff, roles, tasks, onSetTodayStore, storeWeeklyTasks, onAddWeeklyTask, onDeleteWeeklyTask,
  dailyChecklistItems, dailyChecklistChecks, onAddDailyChecklistItem, onDeleteDailyChecklistItem, onToggleDailyChecklistCheck,
}) {
  const { loggedInUserKey } = useSession();
  const me = staff.find((s) => s.key === loggedInUserKey);
  const meRole = findRole(roles, me?.role);
  const isRoleView = !!(meRole?.is_owner || meRole?.key === 'GM');
  const myStores = me?.stores || [];
  const isGM = meRole?.key === 'GM';

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  const todayStr = isoDate(now);
  const tomorrowStr = isoDate(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  // デイリーチェックだけはJST午前3時を境界とする営業日で判定する（today/tomorrowなど他の用途には影響させない）
  const dailyChecklistDateStr = businessDayJST(now);
  const todayWeekday = (now.getDay() + 6) % 7;
  const tomorrowWeekday = (todayWeekday + 1) % 7;

  const canManageStore = !meRole?.is_owner;
  const confirmedTodayStore = me?.today_store_date === todayStr ? me.today_store : null;
  const [pendingStore, setPendingStore] = useState(null);
  useEffect(() => { setPendingStore(null); }, [todayStr]);
  const selectedStore = pendingStore ?? confirmedTodayStore ?? (myStores.length === 1 ? myStores[0] : null);
  const needsChoice = canManageStore && myStores.length > 1 && !selectedStore;

  const REPORT_BANNER_STAFF = {
    'staff_1783595020166': '松田',   // nijo
    'staff_1783603208490': '宗清',   // nijo
    'staff_1783594992722': '芳野',   // nijo
    'staff_1783595130799': '宮田',   // nijo/fushimi
    'staff_1783595055042': '宮尾',   // fushimi
    'staff_1783595164275': '川端',   // fushimi
    'staff_1783595253634': '中尾',   // fushimi
    // 澤野井・金川はバナーなし
  };
  const myBannerName = REPORT_BANNER_STAFF[loggedInUserKey] ?? null;
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [yesterdayReport, setYesterdayReport] = useState(undefined); // undefined=未取得, null=存在しない

  useEffect(() => {
    if (!myBannerName || !selectedStore) return;
    getYesterdayReport(selectedStore).then((r) => setYesterdayReport(r ?? null));
  }, [myBannerName, selectedStore]); // eslint-disable-line react-hooks/exhaustive-deps

  const reportHasData = yesterdayReport != null
    && (yesterdayReport.sales != null || yesterdayReport.diary != null || yesterdayReport.closed != null);
  const reportNotRead = myBannerName != null && (!Array.isArray(yesterdayReport?.read_by) || !yesterdayReport.read_by.includes(myBannerName));
  const showReportBanner = myBannerName != null && !bannerDismissed && yesterdayReport !== undefined && reportHasData && reportNotRead;

  const SALES_APP_URL = 'https://aboutuscoffee.github.io/aboutus-sales/';

  const [pickerOpen, setPickerOpen] = useState(needsChoice);
  useEffect(() => {
    if (needsChoice) setPickerOpen(true);
  }, [needsChoice]);

  const [dayIndex, setDayIndex] = useState(0);
  const [dragOffset, setDragOffset] = useState(0);
  const touch = useRef(null);

  const chooseStore = (sk) => {
    setPendingStore(sk);
    onSetTodayStore(loggedInUserKey, sk);
    setPickerOpen(false);
  };

  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX };
  };
  const onTouchMove = (e) => {
    if (!touch.current) return;
    const t = e.touches[0];
    const dx = t.clientX - touch.current.x;
    if ((dayIndex === 0 && dx > 0) || (dayIndex === DAYS.length - 1 && dx < 0)) {
      setDragOffset(0);
      return;
    }
    setDragOffset(dx);
  };
  const onTouchEnd = () => {
    if (!touch.current) return;
    if (dragOffset < -SWIPE_THRESHOLD && dayIndex < DAYS.length - 1) setDayIndex((i) => i + 1);
    else if (dragOffset > SWIPE_THRESHOLD && dayIndex > 0) setDayIndex((i) => i - 1);
    setDragOffset(0);
    touch.current = null;
  };

  if (!me) return null;

  const myImportantTasks = importantTasksForStaff(tasks, loggedInUserKey);
  const canShowDays = isRoleView || !!selectedStore;
  const getItems = (dateStr) => (isRoleView
    ? homeTasksForRoleView(tasks, staff, roles, loggedInUserKey, dateStr)
    : homeTasksForDate(tasks, staff, roles, loggedInUserKey, selectedStore, dateStr));
  const reviewToday = meRole?.is_owner ? pendingReviewDueByDate(tasks, staff, roles, loggedInUserKey, todayStr) : [];

  const weeklySectionsFor = (weekday) => {
    if (!isRoleView && selectedStore) {
      return [{
        storeKey: selectedStore, label: STORE_INFO[selectedStore].label, weekday,
        tasks: storeWeeklyTasks, canEdit: meRole?.key === 'SM',
        onAddWeeklyTask, onDeleteWeeklyTask,
      }];
    }
    if (isGM) {
      return STORE_KEYS.map((sk) => ({
        storeKey: sk, label: STORE_INFO[sk].label, weekday,
        tasks: storeWeeklyTasks, canEdit: true,
        onAddWeeklyTask, onDeleteWeeklyTask,
      }));
    }
    return [];
  };

  const DAYS = [
    { date: todayStr, title: 'Today', emptyText: '本日のタスクはありません', weekday: todayWeekday },
    { date: tomorrowStr, title: 'Tomorrow', emptyText: '明日のタスクはありません', weekday: tomorrowWeekday },
  ];

  return (
    <>
    <ReminderCard tasks={myImportantTasks} />
    {showReportBanner && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6">
        <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-xs text-center">
          <p className="text-base font-bold text-stone-800 mb-1">日報が更新されています</p>
          <p className="text-sm text-stone-500 mb-4">{STORE_INFO[selectedStore]?.label}</p>
          <a
            href={`${SALES_APP_URL}?store=${selectedStore}&view=daily-view&date=${yesterdayReport.date}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => { setBannerDismissed(true); addToReadBy(yesterdayReport.date, selectedStore, myBannerName).catch(() => {}); }}
            className="block w-full bg-[#1D9E75] text-white rounded-xl py-3 text-sm font-semibold hover:bg-[#178a64] mb-2"
          >
            日報を確認する →
          </a>
        </div>
      </div>
    )}
    <div className="rounded-2xl border border-stone-100 bg-white p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[22px] font-bold leading-tight">{DAYS[dayIndex]?.title ?? 'Today'}</span>
        {canManageStore && (
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            className="px-2 py-1 rounded-md border border-stone-300 bg-white text-[11px] text-stone-600 hover:border-[#1D9E75] hover:text-[#1D9E75] flex-shrink-0"
          >出勤店舗を変更</button>
        )}
      </div>

      {canManageStore && pickerOpen && (
        <div className="mb-3">
          <div className="text-[11px] text-stone-400 mb-1.5">本日の出勤店舗を選択してください</div>
          <div className="flex gap-1.5">
            {STORE_KEYS.map((sk) => (
              <button
                key={sk}
                type="button"
                onClick={() => chooseStore(sk)}
                className={`px-2.5 py-1 rounded-md border text-[12px] ${selectedStore === sk ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-600'}`}
              >{STORE_INFO[sk].label}</button>
            ))}
          </div>
        </div>
      )}

      {!canShowDays && canManageStore && (
        <p className="text-xs text-stone-400">出勤店舗を選択してください</p>
      )}

      {canShowDays && (
        <>
          <div className="overflow-hidden -mx-4">
            <div
              className={`flex ${dragOffset === 0 ? 'transition-transform duration-200 ease-out' : ''}`}
              style={{ transform: `translateX(calc(-${dayIndex * 100}% + ${dragOffset}px))` }}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
              {DAYS.map((day) => (
                <DayPage key={day.date} day={day} items={getItems(day.date)} weeklySections={weeklySectionsFor(day.weekday)} />
              ))}
            </div>
          </div>
          <div className="flex justify-center gap-1.5 mt-3">
            {DAYS.map((day, i) => (
              <span key={day.date} className={`w-1.5 h-1.5 rounded-full ${i === dayIndex ? 'bg-stone-900' : 'bg-stone-200'}`} />
            ))}
          </div>
        </>
      )}

      {meRole?.is_owner && (
        <>
          <div className="h-px bg-stone-100 my-3" />
          <div className="text-[11px] text-stone-400 mb-1.5">確認待ち（期限：今日まで）</div>
          {reviewToday.length === 0 ? (
            <p className="text-xs text-stone-400">該当するタスクはありません</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {reviewToday.map((item) => (
                <div key={item.id} className="flex justify-between items-baseline gap-2 text-[13px]">
                  <span className="min-w-0 truncate">・{item.text}</span>
                  <span className="text-stone-500 flex-shrink-0">
                    {item.overdue && <span className="text-[11px] text-[#A32D2D] mr-1.5">期限切れ {dateLabel(item.deadline)}</span>}
                    {item.staffName}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
    <DailyChecklistCard
      staffKey={loggedInUserKey}
      items={dailyChecklistItems}
      checks={dailyChecklistChecks}
      todayStr={dailyChecklistDateStr}
      onAddItem={onAddDailyChecklistItem}
      onDeleteItem={onDeleteDailyChecklistItem}
      onToggleCheck={onToggleDailyChecklistCheck}
    />
    </>
  );
}
