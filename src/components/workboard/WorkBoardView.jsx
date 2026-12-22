import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { today } from '../../utils';
import { STORE_INFO, STORE_KEYS } from '../../constants';
import { addDays } from '../../lib/recurrence';
import {
  WORK_MODES, workModeLabel, selectableStaff, planWork, projectItems, projectProgress, itemAssign,
  hasStoreSteps, commonSteps, finishedDate,
} from '../../lib/workBoard';

const btn = 'px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs';
const btnDark = 'px-2.5 py-1 rounded-md bg-stone-900 text-white text-xs disabled:opacity-40';
const input = 'px-[7px] py-1 rounded-md border border-stone-300 text-xs bg-white';

// 1つのタスクに出す状態は、募集中・受け取り待ち・確認待ち・未完了・完了のいずれか
const STATE_CHIP = {
  open: { l: '募集中', c: 'bg-stone-100 text-stone-500' },
  pending: { l: '受け取り待ち', c: 'bg-stone-100 text-stone-500' },
  review: { l: '確認待ち', c: 'bg-[#EEEDFE] text-[#3C3489]' },
  doing: { l: '未完了', c: 'bg-stone-100 text-stone-500' },
  done: { l: '完了', c: 'bg-[#E1F5EE] text-[#085041]' },
};

const nameOf = (staff, key) => staff.find((s) => s.key === key)?.name || '（不明）';

function fmtDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  const w = '日月火水木金土'[new Date(y, m - 1, day).getDay()];
  return `${m}/${day}(${w})`;
}

function Modal({ title, onClose, children, footer }) {
  return createPortal(
    <div className="fixed inset-0 bg-black/35 flex items-center justify-center z-50 p-3" onClick={onClose}>
      <div className="w-full max-w-[560px] max-h-[88vh] flex flex-col bg-white rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-4 pb-2 text-sm font-semibold flex justify-between items-center">
          <span>{title}</span>
          <button type="button" onClick={onClose} className="text-stone-400 hover:text-stone-900 text-base px-1" aria-label="閉じる">✕</button>
        </div>
        <div className="px-5 pb-3 overflow-y-auto flex-1 flex flex-col gap-3 text-xs">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-stone-100 flex justify-end gap-1.5">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

// 担当の選び方：1人に依頼（受け取り承認あり）／複数人に依頼（選んだ中で早い者勝ち。選ばなければ全員の募集）
function AssignPicker({ value, onChange, staff }) {
  const people = selectableStaff(staff);
  const sel = value.type === 'open' ? 'open' : `r:${value.key}`;
  const change = (v) => {
    if (v === 'open') onChange({ type: 'open', key: '', targets: value.type === 'open' ? value.targets : [] });
    else onChange({ type: 'request', key: v.slice(2), targets: [] });
  };
  const toggleTarget = (k) => {
    const t = value.targets || [];
    onChange({ ...value, targets: t.includes(k) ? t.filter((x) => x !== k) : [...t, k] });
  };
  return (
    <div className="flex flex-col gap-1.5">
      <select value={sel} onChange={(e) => change(e.target.value)} className={`${input} ${sel === 'r:' ? 'text-stone-400' : ''}`} aria-label="担当者">
        <option value="r:" disabled>担当者を選択</option>
        <optgroup label="1人に依頼（受け取り承認あり）">
          {people.map((s) => <option key={`r${s.key}`} value={`r:${s.key}`}>{s.name}</option>)}
        </optgroup>
        <option value="open">複数人に依頼（早い者勝ち）</option>
      </select>
      {value.type === 'open' && (
        <div className="flex flex-wrap gap-1">
          <span className="text-[11px] text-stone-500 w-full">依頼する人（選んだ中で早い者勝ち。選ばなければ全員）</span>
          {people.map((s) => {
            const on = (value.targets || []).includes(s.key);
            return (
              <button key={s.key} type="button" onClick={() => toggleTarget(s.key)}
                className={`px-2 py-0.5 rounded-full border text-[11px] ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-600'}`}>
                {s.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// 生成画面の担当：テンプレートで決まった担当をそのまま表示する。例外のときだけ「変更」で選び直せる
function GenAssign({ value, onChange, staff }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <AssignPicker value={value} onChange={onChange} staff={staff} />;
  const label = value.type === 'open'
    ? `複数人に依頼（${value.targets?.length ? value.targets.map((k) => nameOf(staff, k)).join('・') : '全員'}）`
    : `${nameOf(staff, value.key)}に依頼`;
  return (
    <div className="flex items-center gap-2 pt-1 text-[12px]">
      <span className="text-stone-700 truncate">{label}</span>
      <button type="button" onClick={() => setEditing(true)} className="text-[11px] text-stone-400 hover:text-stone-900 ml-auto flex-shrink-0">変更</button>
    </div>
  );
}

// ---------------- 作業を生成 ----------------
function GenerateModal({ staff, roles, tasks, templates, initialTemplateId, onGenerate, onClose }) {
  const [templateId, setTemplateId] = useState(initialTemplateId || templates[0]?.id);
  const [name, setName] = useState('');
  const [baseDate, setBaseDate] = useState(addDays(today, 7));
  const [stores, setStores] = useState([]);
  const [note, setNote] = useState('');
  const template = templates.find((t) => t.id === Number(templateId)) || templates[0];
  const storeStep = hasStoreSteps(template);
  const initialRows = useMemo(() => planWork(template, baseDate, staff, roles, tasks, today, stores), [template, baseDate, staff, roles, tasks, stores]);
  const [overrides, setOverrides] = useState({});
  const rowKey = (r) => `${template?.id}-${r.key}`;
  const rows = initialRows.map((r) => ({ ...r, ...(overrides[rowKey(r)] || {}) }));
  const setRow = (i, patch) => { const k = rowKey(rows[i]); setOverrides((o) => ({ ...o, [k]: { ...(o[k] || {}), ...patch } })); };
  const toggleStore = (k) => setStores((ss) => (ss.includes(k) ? ss.filter((x) => x !== k) : STORE_KEYS.filter((x) => x === k || ss.includes(x))));

  const missing = rows.some((r) => r.assign.type === 'request' && !r.assign.key);
  const submit = () => {
    const n = name.trim();
    if (!n || !template || !rows.length || missing) return;
    onGenerate({ template, name: n, baseDate, rows, note: note.trim() });
    onClose();
  };

  return (
    <Modal title="作業を生成" onClose={onClose}
      footer={<><button type="button" className={btn} onClick={onClose}>キャンセル</button><button type="button" className={btnDark} onClick={submit} disabled={!name.trim() || !rows.length || missing}>生成してタスクを配る</button></>}>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-stone-500">テンプレート</span>
        <select value={template?.id} onChange={(e) => setTemplateId(Number(e.target.value))} className={input}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-stone-500">案件名</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="例：エチオピア ゲシャ" className={input} autoFocus />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-stone-500">基準日（リリース日など）</span>
          <input type="date" value={baseDate} onChange={(e) => {
            setBaseDate(e.target.value);
            // 基準日を変えたら、手で直した期限は捨てて基準日から計算し直す
            setOverrides((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => { const { deadline, ...rest } = v; return [k, rest]; })));
          }} className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-stone-500">メモ（作業ボードと、担当者のタスクに表示されます）</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="例：入荷日、焙煎度、注意点、資料のURLなど" className={`${input} resize-y`} />
      </label>
      {storeStep && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-stone-500">店舗別作業（選んだ店舗の分だけ、重複作業と店舗の作業を作ります）</span>
          <div className="flex flex-wrap gap-1">
            {STORE_KEYS.map((k) => {
              const on = stores.includes(k);
              return (
                <button key={k} type="button" onClick={() => toggleStore(k)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-600'}`}>
                  {STORE_INFO[k].label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div>
        <div className="text-[11px] font-medium text-stone-500 mb-1">作られるタスク（担当はテンプレートの設定のまま依頼します。期限は変えられます）</div>
        <div className="rounded-lg border border-stone-200 divide-y divide-stone-100">
          {rows.map((r, i) => (
            <div key={r.key} className="p-2 grid grid-cols-1 sm:grid-cols-[1fr_120px_200px] gap-1.5 items-start">
              <div className="text-[13px] pt-1">{r.title}</div>
              <input type="date" value={r.deadline || ''} onChange={(e) => setRow(i, { deadline: e.target.value })} className={input} aria-label={`${r.title}の期限`} />
              {r.fixed
                ? <AssignPicker value={r.assign} onChange={(a) => setRow(i, { assign: a })} staff={staff} />
                : <GenAssign value={r.assign} onChange={(a) => setRow(i, { assign: a })} staff={staff} />}
            </div>
          ))}
          {!rows.length && <div className="p-3 text-stone-400">このテンプレートには作業がありません</div>}
        </div>
        {missing && <div className="text-[11px] text-[#A32D2D] mt-1">担当者が選ばれていない作業があります</div>}
      </div>
    </Modal>
  );
}

// メモの文章のうち、URLの部分だけをそのままリンクにする
function LinkedText({ text }) {
  const parts = String(text).split(/(https?:\/\/[^\s　]+)/g);
  return parts.map((part, i) => (/^https?:\/\//.test(part)
    ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-[#185FA5] underline break-all">{part}</a>
    : <span key={i}>{part}</span>));
}

// ---------------- 案件カード ----------------
function shortDate(d) {
  if (!d) return '';
  const [, m, day] = d.split('-').map(Number);
  return `${m}/${day}`;
}

// 1タスク＝1行。行をタップすると、完了・担当変更・削除の操作が下に開く
function ItemRow({ item, staff, onToggleDone, onProxyDone, canProxyDone, onReassign, onDelete }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => itemAssign(item));
  const chip = STATE_CHIP[item.state];
  const who = item.kind === 'pool'
    ? (item.targets.length ? item.targets.map((k) => nameOf(staff, k)).join('・') : '全員')
    : nameOf(staff, item.staffKey);
  const done = item.state === 'done';
  const late = !done && item.deadline && item.deadline < today;
  // GM・オーナーだけ：受け取り待ち・募集中も含めて強制的に完了にできる（完了済みは未完了に戻せる）
  const canCheck = !!onToggleDone && (item.kind === 'task' || !done);
  // スタッフ：オーナーのタスクだけ、確認のうえ代理で完了にできる
  const canProxy = item.kind === 'task' && !!canProxyDone?.(item.row);

  return (
    <div className={`border-t border-stone-100 ${open ? 'bg-stone-50' : ''}`}>
      <button type="button" onClick={() => { setDraft(itemAssign(item)); setOpen((v) => !v); }}
        className="w-full grid grid-cols-[minmax(0,1fr)_4.5em_38px_68px] sm:grid-cols-[minmax(0,1fr)_minmax(0,9em)_48px_72px] gap-2 items-center px-3 py-[7px] text-left hover:bg-stone-50"
        aria-expanded={open}>
        <span className={`text-[13px] truncate ${done ? 'text-stone-400 line-through' : ''}`}>{item.title}</span>
        <span className={`text-[12px] truncate ${item.kind === 'pool' || done ? 'text-stone-400' : 'text-stone-600'}`}>{who}</span>
        <span className={`text-[12px] text-right tabular-nums ${late ? 'text-[#A32D2D] font-semibold' : done ? 'text-stone-400' : 'text-stone-500'}`}>{shortDate(item.deadline)}</span>
        <span className={`text-[10px] leading-[16px] px-[5px] rounded-full text-center whitespace-nowrap justify-self-start ${chip.c}`}>{chip.l}</span>
      </button>
      {open && (
        <div className="px-3 pb-2.5 pt-1 flex flex-col gap-2 text-xs">
          <div className="text-[11px] text-stone-500">
            {item.title}{item.deadline ? ` · 期限 ${fmtDate(item.deadline)}` : ''}{late ? '（期限切れ）' : ''}
          </div>
          {!done && (
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start">
              <div className="flex-1"><AssignPicker value={draft} onChange={setDraft} staff={staff} /></div>
              <button type="button" className={`${btn} self-start`} onClick={() => { onReassign(item, draft); setOpen(false); }}>担当を変更して依頼</button>
            </div>
          )}
          <div className="flex gap-1.5 flex-wrap">
            {canCheck && (
              <button type="button" className={btn}
                onClick={() => { if (!done && item.state !== 'doing' && item.state !== 'review' && !window.confirm(`「${item.title}」はまだ${item.state === 'open' ? '担当者が決まっていません' : '受け取られていません'}。完了にしますか？`)) return; onToggleDone(item); setOpen(false); }}>
                {done ? '未完了に戻す' : '完了にする'}
              </button>
            )}
            {canProxy && (
              <button type="button" className={btn}
                onClick={() => { if (!window.confirm(`オーナーのタスクを代理で完了しますか？\n「${item.title}」`)) return; onProxyDone(item); setOpen(false); }}>
                代理で完了にする
              </button>
            )}
            <button type="button" onClick={() => window.confirm(`「${item.title}」を削除しますか？`) && onDelete(item)}
              className="px-2.5 py-1 rounded-md text-[#A32D2D] text-xs ml-auto hover:bg-[#FCEBEB]">削除</button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddItemForm({ staff, onAdd, onCancel }) {
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState(today);
  const people = selectableStaff(staff);
  const [assign, setAssign] = useState({ type: 'open', key: '', targets: [] }); // 追加する作業は、最初は募集にしておく
  const submit = () => {
    if (!title.trim()) return;
    onAdd({ title: title.trim(), deadline, assign });
    onCancel();
  };
  return (
    <div className="px-3 py-2 border-t border-stone-100 bg-stone-50 flex flex-col gap-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-1.5">
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="作業名" className={input} autoFocus />
        <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={input} />
      </div>
      {people.length > 0 && <AssignPicker value={assign} onChange={setAssign} staff={staff} />}
      <div className="flex gap-1.5">
        <button type="button" className={btn} onClick={onCancel}>キャンセル</button>
        <button type="button" className={btnDark} onClick={submit}>追加</button>
      </div>
    </div>
  );
}

function ProjectEditForm({ project, onSave, onDelete, onCancel }) {
  const [name, setName] = useState(project.name);
  const [baseDate, setBaseDate] = useState(project.base_date || '');
  const [shift, setShift] = useState(true);
  const [note, setNote] = useState(project.note || '');
  const save = () => {
    const n = name.trim();
    if (!n) return;
    const days = shift && project.base_date && baseDate && baseDate !== project.base_date
      ? Math.round((Date.parse(baseDate) - Date.parse(project.base_date)) / 864e5) : 0;
    const nt = note.trim();
    onSave(project, { name: n, base_date: baseDate || null, ...(nt || project.note ? { note: nt || null } : {}) }, days);
    onCancel();
  };
  return (
    <div className="mt-2 p-2 rounded-md bg-white border border-stone-200 flex flex-col gap-1.5 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-1.5">
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={input} aria-label="案件名" />
        <input type="date" value={baseDate} onChange={(e) => setBaseDate(e.target.value)} className={input} aria-label="基準日" />
      </div>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="メモ" className={`${input} resize-y`} aria-label="メモ" />
      <label className="flex items-center gap-1.5 text-[11px] text-stone-600">
        <input type="checkbox" checked={shift} onChange={(e) => setShift(e.target.checked)} />
        基準日を変えたら、タスクの期限も同じ日数ずらす
      </label>
      <div className="flex gap-1.5 flex-wrap">
        <button type="button" className={btn} onClick={onCancel}>キャンセル</button>
        <button type="button" className={btnDark} onClick={save}>保存</button>
        <button type="button" onClick={() => window.confirm(`「${project.name}」を削除しますか？ひも付くタスク・募集もすべて削除されます。`) && onDelete(project)}
          className="px-2.5 py-1 rounded-md border border-[#E24B4A] text-[#E24B4A] text-xs ml-auto">案件ごと削除</button>
      </div>
    </div>
  );
}

function ProjectCard({ project, items, staff, onToggleDone, onProxyDone, canProxyDone, onReassign, onDeleteItem, onAddItem, onSaveProject, onDeleteProject }) {
  const [menu, setMenu] = useState(null); // null | 'add' | 'edit'
  const p = projectProgress(items);
  return (
    <div className="rounded-xl border border-stone-200 bg-white mb-3 overflow-hidden">
      {/* 案件の見出し：左の太線と薄い背景で、案件の区切りが一目で分かるようにする */}
      <div className="flex items-center gap-2 pl-2.5 pr-3 py-2.5 bg-stone-50 border-l-[4px] border-stone-800">
        <span className="text-[17px] font-bold truncate text-[#7D2804]">{project.name}</span>
        {project.base_date && <span className="text-[11px] text-stone-500 whitespace-nowrap">{fmtDate(project.base_date)}</span>}
        <span className={`text-[10px] leading-[16px] px-[6px] rounded-full whitespace-nowrap ${p.done === p.total && p.total ? 'bg-[#E1F5EE] text-[#085041]' : 'bg-white border border-stone-200 text-stone-600'}`}>完了 {p.done}/{p.total}</span>
        <span className="ml-auto flex gap-2 flex-shrink-0">
          <button type="button" onClick={() => setMenu((m) => (m === 'add' ? null : 'add'))} className="text-[11px] text-stone-400 hover:text-stone-900">＋追加</button>
          <button type="button" onClick={() => setMenu((m) => (m === 'edit' ? null : 'edit'))} className="text-[11px] text-stone-400 hover:text-stone-900">編集</button>
        </span>
      </div>
      {project.note && (
        <div className="px-3 py-1.5 bg-stone-50 border-t border-stone-100 text-[12px] text-stone-600 whitespace-pre-line break-words">
          <LinkedText text={project.note} />
        </div>
      )}
      {menu === 'edit' && <div className="px-3 pb-2"><ProjectEditForm project={project} onSave={onSaveProject} onDelete={onDeleteProject} onCancel={() => setMenu(null)} /></div>}
      {items.map((it) => (
        <ItemRow key={`${it.kind}-${it.id}`} item={it} staff={staff} onToggleDone={onToggleDone} onProxyDone={onProxyDone} canProxyDone={canProxyDone} onReassign={onReassign} onDelete={onDeleteItem} />
      ))}
      {!items.length && <div className="px-3 py-2 border-t border-stone-100 text-xs text-stone-400">タスクがありません</div>}
      {menu === 'add' && (
        <AddItemForm staff={staff} onCancel={() => setMenu(null)}
          onAdd={(row) => onAddItem(project, { ...row, order: Math.max(-1, ...items.map((i) => (i.order === 999 ? -1 : i.order))) + 1 })} />
      )}
    </div>
  );
}

// 完了した案件は1行に畳んでおき、タップで中のタスクを開く
function RecentProject({ project, items, finishedOn, ...rest }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className="opacity-80">
        <button type="button" onClick={() => setOpen(false)} className="text-[11px] text-stone-400 hover:text-stone-900 mb-1 px-1">閉じる</button>
        <ProjectCard project={project} items={items} {...rest} />
      </div>
    );
  }
  return (
    <button type="button" onClick={() => setOpen(true)}
      className="w-full flex items-baseline gap-2 px-3 py-2 mb-1.5 rounded-xl border border-stone-100 bg-white/60 text-left hover:bg-white">
      <span className="text-[13px] text-stone-600 truncate">{project.name}</span>
      <span className="text-[11px] text-stone-400 whitespace-nowrap">{items.length}件</span>
      <span className="ml-auto text-[11px] text-stone-400 whitespace-nowrap">{finishedOn ? `${fmtDate(finishedOn)} 完了` : '完了'}</span>
    </button>
  );
}

// ---------------- テンプレート ----------------
const emptyStep = (store = null) => ({ title: '', offset: 0, mode: 'auto', staff_keys: [], notify_keys: [], ...(store ? { store } : {}) });

function TemplateEditor({ template, staff, onSave, onDelete, onCancel }) {
  const [name, setName] = useState(template?.name || '');
  const [storeWork, setStoreWork] = useState(hasStoreSteps(template));
  const [steps, setSteps] = useState(() => (template?.steps?.length ? template.steps.map((s) => ({ ...emptyStep(), ...s })) : [emptyStep()]));
  const people = selectableStaff(staff);
  const setStep = (i, patch) => setSteps((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  // 並べ替えは同じグループ（共通の作業／同じ店舗の作業）の中で行う
  const neighbor = (i, d) => {
    for (let j = i + d; j >= 0 && j < steps.length; j += d) if ((steps[j].store || null) === (steps[i].store || null)) return j;
    return -1;
  };
  const move = (i, d) => { const j = neighbor(i, d); if (j < 0) return; setSteps((ss) => { const n = [...ss]; [n[i], n[j]] = [n[j], n[i]]; return n; }); };
  const toggleStaff = (i, k, field = 'staff_keys') => setSteps((ss) => ss.map((s, j) => (j !== i ? s : {
    ...s, [field]: (s[field] || []).includes(k) ? s[field].filter((x) => x !== k) : [...(s[field] || []), k],
  })));
  const save = () => {
    const n = name.trim();
    // 店舗別作業をオフにしたら、重複作業の印と店舗だけの作業は保存しない
    const clean = steps.filter((s) => s.title.trim() && (storeWork || !s.store)).map((s) => {
      const { dup, store_notify, ...rest } = s;
      const isDup = storeWork && dup && !s.store;
      return { ...rest, title: s.title.trim(), offset: Number(s.offset) || 0, ...(isDup ? { dup: true, ...(store_notify ? { store_notify } : {}) } : {}) };
    });
    if (!n || !clean.length) return;
    const { store_work, ...base } = template || {};
    onSave({ ...base, name: n, steps: clean });
    onCancel();
  };

  // 店舗ごとに作られる作業（重複作業・店舗別の作業）は、担当者を所属店舗ごとに分けて選ぶ。
  // 生成時は、店舗ごとにその店舗に所属する人の中から振り分ける
  const storeScoped = (s) => !!s.store || (storeWork && !!s.dup);
  const isDupStep = (s) => storeWork && !!s.dup && !s.store;
  const inStoreOrNone = (p, k) => !(p.stores || []).length || (p.stores || []).includes(k);
  // 重複作業の担当者は店舗ごとに別々に持つ（両方の店舗に所属する人も、片方の店舗だけ選べる）。
  // 以前の形（店舗の区別なしの staff_keys）しかないときは、所属店舗で分けて読み込む
  const storeStaffOf = (s, k) => s.store_staff?.[k] ?? (s.staff_keys || []).filter((key) => {
    const p = people.find((x) => x.key === key);
    return p && inStoreOrNone(p, k);
  });
  const toggleStoreStaff = (i, k, key) => setSteps((ss) => ss.map((s, j) => {
    if (j !== i) return s;
    const base = Object.fromEntries(STORE_KEYS.map((x) => [x, storeStaffOf(s, x)]));
    const cur = base[k];
    const store_staff = { ...base, [k]: cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key] };
    // 店舗を選ばずに生成したとき（重複せず1つだけ作るとき）用に、全店舗分をまとめたものも持っておく
    const staff_keys = [...new Set(STORE_KEYS.flatMap((x) => store_staff[x]))];
    return { ...s, store_staff, staff_keys };
  }));
  // 重複作業の完了通知先も店舗ごとに持つ。まだ分けていないときは、共通の通知先を両方の店舗の初期値にする
  const storeNotifyOf = (s, k) => s.store_notify?.[k] ?? (s.notify_keys || []);
  const toggleStoreNotify = (i, k, key) => setSteps((ss) => ss.map((s, j) => {
    if (j !== i) return s;
    const store_notify = Object.fromEntries(STORE_KEYS.map((x) => [x, storeNotifyOf(s, x)]));
    const cur = store_notify[k];
    store_notify[k] = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key];
    // 店舗を選ばずに生成したとき用に、全店舗分をまとめたものも持っておく
    return { ...s, store_notify, notify_keys: [...new Set(STORE_KEYS.flatMap((x) => store_notify[x]))] };
  }));
  const staffGroups = (s) => {
    const keys = s.store ? [s.store] : STORE_KEYS;
    const groups = keys.map((k) => [STORE_INFO[k].label, people.filter((p) => (p.stores || []).includes(k))]);
    const rest = people.filter((p) => !keys.some((k) => (p.stores || []).includes(k)));
    if (rest.length) groups.push([s.store ? 'ほかの人' : '店舗なし', rest]);
    return groups.filter(([, list]) => list.length);
  };
  const chip = (on, onClick, p) => (
    <button key={p.key} type="button" onClick={onClick}
      className={`px-2 py-0.5 rounded-full border text-[11px] ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-600'}`}>
      {p.name}
    </button>
  );
  const stepCard = (s, i) => (
    <div key={i} className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 flex flex-col gap-1.5">
      <div className="flex gap-1.5 items-center">
        <input type="text" value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} placeholder="作業名" className={`${input} flex-1`} />
        <button type="button" disabled={neighbor(i, -1) < 0} onClick={() => move(i, -1)} className="text-stone-400 hover:text-stone-900 px-1 disabled:opacity-30" aria-label="上へ">↑</button>
        <button type="button" disabled={neighbor(i, 1) < 0} onClick={() => move(i, 1)} className="text-stone-400 hover:text-stone-900 px-1 disabled:opacity-30" aria-label="下へ">↓</button>
        <button type="button" onClick={() => setSteps((ss) => ss.filter((_, j) => j !== i))} className="text-stone-400 hover:text-[#A32D2D] px-1" aria-label="この作業を外す">✕</button>
      </div>
      <div className="flex gap-1.5 flex-wrap items-center">
        <span className="text-[11px] text-stone-500">期限：基準日の</span>
        <input type="number" value={s.offset} onChange={(e) => setStep(i, { offset: e.target.value })} className={`${input} w-16`} aria-label="何日前" />
        <span className="text-[11px] text-stone-500">日前</span>
        <select value={s.mode === 'request' ? 'fixed' : s.mode} onChange={(e) => setStep(i, { mode: e.target.value })} className={`${input} ml-auto`} aria-label="振り分け方">
          {WORK_MODES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap gap-1">
        <span className="text-[11px] text-stone-500 w-full">
          {isDupStep(s)
            ? (s.mode === 'fixed' || s.mode === 'request' ? '依頼する人（店舗ごとに、最初に選んだ人）'
              : s.mode === 'open' ? '依頼する人（店舗ごとに、選んだ中で早い者勝ち）'
                : '候補（店舗ごとに、選んだ中で手の空いている人）')
            : storeScoped(s)
            ? (s.mode === 'fixed' || s.mode === 'request' ? '依頼する人（店舗ごとに、その店舗に所属する人の中で最初に選んだ人）'
              : s.mode === 'open' ? '依頼する人（店舗ごとに、その店舗に所属する人の中で早い者勝ち）'
                : '候補（店舗ごとに、その店舗に所属する人の中で手の空いている人）')
            : (s.mode === 'fixed' || s.mode === 'request' ? '依頼する人（最初に選んだ人）' : s.mode === 'open' ? '依頼する人（選んだ中で早い者勝ち。選ばなければ全員）' : '候補')}
        </span>
        {isDupStep(s) ? STORE_KEYS.map((k) => (
          <div key={k} className="flex flex-wrap items-center gap-1 w-full">
            <span className="text-[10px] text-stone-400 w-[4.5em] flex-shrink-0">{STORE_INFO[k].label}</span>
            {people.filter((p) => inStoreOrNone(p, k)).map((p) => chip(storeStaffOf(s, k).includes(p.key), () => toggleStoreStaff(i, k, p.key), p))}
          </div>
        )) : storeScoped(s) ? staffGroups(s).map(([label, list]) => (
          <div key={label} className="flex flex-wrap items-center gap-1 w-full">
            <span className="text-[10px] text-stone-400 w-[4.5em] flex-shrink-0">{label}</span>
            {list.map((p) => chip(s.staff_keys.includes(p.key), () => toggleStaff(i, p.key), p))}
          </div>
        )) : people.map((p) => chip(s.staff_keys.includes(p.key), () => toggleStaff(i, p.key), p))}
      </div>
      <div className="flex flex-wrap gap-1">
        <span className="text-[11px] text-stone-500 w-full">完了したら通知する人{isDupStep(s) ? '（店舗ごと）' : ''}</span>
        {isDupStep(s) ? STORE_KEYS.map((k) => (
          <div key={k} className="flex flex-wrap items-center gap-1 w-full">
            <span className="text-[10px] text-stone-400 w-[4.5em] flex-shrink-0">{STORE_INFO[k].label}</span>
            {people.map((p) => chip(storeNotifyOf(s, k).includes(p.key), () => toggleStoreNotify(i, k, p.key), p))}
          </div>
        )) : people.map((p) => chip((s.notify_keys || []).includes(p.key), () => { toggleStaff(i, p.key, 'notify_keys'); setStep(i, { store_notify: undefined }); }, p))}
      </div>
    </div>
  );
  const common = steps.map((s, i) => ({ s, i })).filter(({ s }) => !s.store);

  return (
    <Modal title={template ? 'テンプレートを編集' : 'テンプレートを作る'} onClose={onCancel}
      footer={<>
        {template && <button type="button" onClick={() => window.confirm(`テンプレート「${template.name}」を削除しますか？（生成済みのタスクは残ります）`) && (onDelete(template), onCancel())}
          className="px-2.5 py-1 rounded-md border border-[#E24B4A] text-[#E24B4A] text-xs mr-auto">削除</button>}
        <button type="button" className={btn} onClick={onCancel}>キャンセル</button>
        <button type="button" className={btnDark} onClick={save}>保存</button>
      </>}>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-stone-500">テンプレート名</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="例：豆のリリース" className={input} />
      </label>
      <p className="text-[11px] text-stone-500 leading-relaxed m-0">
        「日前」は基準日の何日前が期限か（当日は0、後なら-1など）。「自動で依頼」は候補の中で、いま担当している未完了タスクが一番少ない人に依頼します（候補を選ばなければオーナー以外の全員）。「担当者を決めて依頼」は最初に選んだ人に依頼します。依頼は通常の依頼タスクと同じく、相手が受け取ると担当になります。
      </p>
      <div className="text-[12px] font-semibold">作業</div>
      {common.map(({ s, i }) => stepCard(s, i))}
      <button type="button" onClick={() => setSteps((ss) => [...ss, emptyStep()])} className={`${btn} self-start`}>＋ 作業を追加</button>

      <label className="flex items-center gap-2 mt-2 text-[12px] font-semibold">
        <input type="checkbox" checked={storeWork} onChange={(e) => setStoreWork(e.target.checked)} />
        店舗別作業
      </label>
      {storeWork && (
        <div className="flex flex-col gap-3 pl-1 border-l-2 border-stone-200 ml-1.5 pl-3">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-stone-600">重複作業を選択する</span>
            <span className="text-[11px] text-stone-500">チェックした作業は、生成するときに選んだ店舗ごとに「作業名（店舗名）」で作られます。</span>
            {common.filter(({ s }) => s.title.trim()).map(({ s, i }) => (
              <label key={i} className="flex items-center gap-2 text-xs py-0.5">
                <input type="checkbox" checked={!!s.dup} onChange={(e) => setStep(i, { dup: e.target.checked })} />
                {s.title}
              </label>
            ))}
            {!common.some(({ s }) => s.title.trim()) && <span className="text-[11px] text-stone-400">先に作業を入れてください</span>}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-stone-600">店舗別作業を作成する</span>
            <span className="text-[11px] text-stone-500">その店舗を選んで生成したときだけ作られる作業です。</span>
            {STORE_KEYS.map((k) => (
              <div key={k} className="flex flex-col gap-1.5">
                <div className="text-[11px] font-semibold text-stone-600 mt-1">{STORE_INFO[k].label}</div>
                {steps.map((s, i) => (s.store === k ? stepCard(s, i) : null))}
                <button type="button" onClick={() => setSteps((ss) => [...ss, emptyStep(k)])} className={`${btn} self-start`}>＋ {STORE_INFO[k].label}の作業を追加</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

function TemplateCard({ template, staff, onEdit, onGenerate }) {
  return (
    <div className="rounded-xl border border-stone-100 bg-white px-3 py-2.5 mb-2.5">
      <div className="flex justify-between items-center gap-2 mb-1">
        <span className="text-[16px] font-bold">
          {template.name}
          {hasStoreSteps(template) && <span className="ml-2 text-[11px] font-normal text-stone-400">店舗別作業あり</span>}
        </span>
        <div className="flex gap-3 flex-shrink-0">
          <button type="button" className="text-[11px] text-stone-400 hover:text-stone-900" onClick={onGenerate}>＋ 生成</button>
          <button type="button" className="text-[11px] text-stone-400 hover:text-stone-900" onClick={onEdit}>編集</button>
        </div>
      </div>
      <div className="divide-y divide-stone-100">
        {[...commonSteps(template), ...(hasStoreSteps(template) ? STORE_KEYS.flatMap((k) => (template.steps || []).filter((s) => s.store === k)) : [])].map((s, i) => (
          <div key={i} className="py-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[11px] text-stone-400">
            <span className="flex-1 min-w-[140px] text-[13.5px] text-stone-900">{s.title}</span>
            {hasStoreSteps(template) && s.dup && !s.store && <span>店舗ごとに重複</span>}
            {s.store && <span>{STORE_INFO[s.store]?.label || ''}のみ</span>}
            <span>{Number(s.offset) > 0 ? `${s.offset}日前` : Number(s.offset) < 0 ? `${-s.offset}日後` : '当日'}</span>
            <span>
              {workModeLabel(s.mode)}
              {hasStoreSteps(template) && s.dup && !s.store && s.store_staff
                ? `：${STORE_KEYS.filter((k) => s.store_staff[k]?.length).map((k) => `${STORE_INFO[k].label} ${s.store_staff[k].map((x) => nameOf(staff, x)).join('・')}`).join(' / ')}`
                : s.staff_keys?.length ? `：${s.staff_keys.map((k) => nameOf(staff, k)).join('・')}` : ''}
            </span>
            {s.notify_keys?.length > 0 && (
              <span>
                完了通知：{hasStoreSteps(template) && s.dup && !s.store && s.store_notify
                  ? STORE_KEYS.filter((k) => s.store_notify[k]?.length).map((k) => `${STORE_INFO[k].label} ${s.store_notify[k].map((x) => nameOf(staff, x)).join('・')}`).join(' / ')
                  : s.notify_keys.map((k) => nameOf(staff, k)).join('・')}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- ページ本体 ----------------
export default function WorkBoardView({
  tab, onTab, staff, roles, tasks, poolTasks, workTemplates, workProjects, workBoardReady,
  onGenerate, onSaveTemplate, onDeleteTemplate,
  onToggleDone, onProxyDone, canProxyDone, onReassign, onAddItem, onDeleteItem, onSaveProject, onDeleteProject, canForceDone = false,
}) {
  // 作業ボード上で完了・未完了を切り替えられるのは GM・オーナーだけ
  const toggleDone = canForceDone ? onToggleDone : null;
  const [generating, setGenerating] = useState(null);
  const [editingTemplate, setEditingTemplate] = useState(null);

  const projects = useMemo(() => workProjects.map((p) => {
    const items = projectItems(p.id, tasks, poolTasks);
    return { project: p, items, prog: projectProgress(items) };
  }).sort((a, b) => String(a.project.base_date || '9').localeCompare(String(b.project.base_date || '9'))), [workProjects, tasks, poolTasks]);

  // タスクが1件もない案件は、作ってから3週間までだけ表示する
  // （完了から4か月たったタスクはアプリが自動で消すため、古い案件が空のまま戻ってこないようにする）
  const createdRecently = (p) => !p.created_at || String(p.created_at).slice(0, 10) >= addDays(today, -21);
  const active = projects.filter((x) => (x.items.length ? !x.prog.finished : createdRecently(x.project)));
  // すべて完了した案件は、最後の完了日から3週間「最近完了した作業」に残す
  const recentFrom = addDays(today, -21);
  const recent = projects
    .filter((x) => x.prog.finished)
    .map((x) => ({ ...x, finishedOn: finishedDate(x.items) }))
    .filter((x) => !x.finishedOn || x.finishedOn >= recentFrom)
    .sort((a, b) => String(b.finishedOn || '').localeCompare(String(a.finishedOn || '')));
  const list = active;
  const allItems = active.flatMap((x) => x.items).filter((i) => i.state !== 'done');
  const overdue = allItems.filter((i) => i.deadline && i.deadline < today).length;
  const templates = [...workTemplates].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id);

  if (!workBoardReady) {
    return (
      <div className="rounded-2xl border border-stone-100 bg-white p-5 text-xs text-stone-600 leading-relaxed">
        作業ボード用のデータベースの表がまだありません。Supabase で <code>supabase/migrations/20261221100000_create_work_board.sql</code> を実行してください。
      </div>
    );
  }

  const tabBtn = (k, l) => (
    <button type="button" onClick={() => onTab(k)}
      className={`px-2.5 py-1 text-xs rounded-md ${tab === k ? 'bg-white font-semibold text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-900'}`}>{l}</button>
  );
  const openGenerate = (templateId) => {
    if (!templates.length) { onTab('templates'); setEditingTemplate('new'); return; }
    setGenerating({ templateId });
  };
  const count = (st) => allItems.filter((i) => i.state === st).length;
  const summary = [
    ['残り', allItems.length, false],
    ['募集中', count('open'), false],
    ['受け取り待ち', count('pending'), false],
    ['確認待ち', count('review'), false],
    ['期限切れ', overdue, overdue > 0],
  ];

  return (
    <div className="max-w-[900px] mx-auto">
      <div className="flex justify-between items-center gap-2 mb-3">
        <div className="flex gap-1 bg-stone-200/60 rounded-lg p-0.5">
          {tabBtn('progress', '進捗一覧')}
          {tabBtn('templates', 'テンプレート')}
        </div>
        <button type="button" className="text-[11px] text-stone-400 hover:text-stone-900" onClick={() => openGenerate(templates[0]?.id)}>＋ 作業を生成</button>
      </div>

      {tab === 'progress' && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 items-baseline mb-3 px-1">
            {summary.map(([l, n, hot]) => (
              <span key={l} className="text-[11px] text-stone-500 whitespace-nowrap">
                {l} <b className={`text-[15px] ${hot ? 'text-[#A32D2D]' : 'text-stone-900'}`}>{n}</b>
              </span>
            ))}
          </div>
          {list.map(({ project, items }) => (
            <ProjectCard key={project.id} project={project} items={items} staff={staff}
              onToggleDone={toggleDone} onProxyDone={onProxyDone} canProxyDone={canProxyDone} onReassign={onReassign} onDeleteItem={onDeleteItem}
              onAddItem={onAddItem} onSaveProject={onSaveProject} onDeleteProject={onDeleteProject} />
          ))}
          {!list.length && (
            <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500">
              {projects.length ? '進行中の作業はありません。' : 'まだ作業がありません。'}
              <br />右上の「＋ 作業を生成」から、テンプレートを選んで作業を作れます。
            </div>
          )}
          {recent.length > 0 && (
            <>
              <div className="text-[11px] font-semibold text-stone-500 mt-5 mb-1.5 px-1">最近完了した作業（3週間）</div>
              {recent.map(({ project, items, finishedOn }) => (
                <RecentProject key={project.id} project={project} items={items} finishedOn={finishedOn} staff={staff}
                  onToggleDone={toggleDone} onProxyDone={onProxyDone} canProxyDone={canProxyDone} onReassign={onReassign} onDeleteItem={onDeleteItem}
                  onAddItem={onAddItem} onSaveProject={onSaveProject} onDeleteProject={onDeleteProject} />
              ))}
            </>
          )}
        </>
      )}

      {tab === 'templates' && (
        <>
          <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
            <p className="text-[11px] text-stone-500 m-0">テンプレートを直しても、生成済みのタスクは変わりません。次に生成する分から反映されます。</p>
            <button type="button" className="text-[11px] text-stone-400 hover:text-stone-900 whitespace-nowrap" onClick={() => setEditingTemplate('new')}>＋ テンプレートを作る</button>
          </div>
          {templates.map((t) => (
            <TemplateCard key={t.id} template={t} staff={staff} onEdit={() => setEditingTemplate(t)} onGenerate={() => openGenerate(t.id)} />
          ))}
          {!templates.length && <div className="rounded-2xl border-2 border-dashed border-stone-200 p-8 text-center text-xs text-stone-500">テンプレートがまだありません。</div>}
        </>
      )}

      {generating && (
        <GenerateModal staff={staff} roles={roles} tasks={tasks} templates={templates}
          initialTemplateId={generating.templateId} onGenerate={onGenerate} onClose={() => setGenerating(null)} />
      )}
      {editingTemplate && (
        <TemplateEditor template={editingTemplate === 'new' ? null : editingTemplate} staff={staff}
          onSave={(t) => onSaveTemplate({ ...t, sort_order: t.sort_order ?? templates.length })}
          onDelete={(t) => onDeleteTemplate(t.id)} onCancel={() => setEditingTemplate(null)} />
      )}
    </div>
  );
}

