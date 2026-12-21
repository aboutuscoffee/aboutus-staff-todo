import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import DateBadge from '../common/DateBadge';
import { dlClass, today } from '../../utils';
import { addDays } from '../../lib/recurrence';
import {
  WORK_MODES, workModeLabel, selectableStaff, planWork, projectItems, projectProgress, itemAssign,
} from '../../lib/workBoard';

const btn = 'px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs';
const btnDark = 'px-2.5 py-1 rounded-md bg-stone-900 text-white text-xs';
const input = 'px-[7px] py-1 rounded-md border border-stone-300 text-xs bg-white';

const STATE_CHIP = {
  done: { l: '完了', c: 'bg-[#E1F5EE] text-[#085041]' },
  review: { l: '確認待ち', c: 'bg-[#EEEDFE] text-[#3C3489]' },
  doing: { l: '担当', c: 'bg-stone-100 text-stone-700' },
  pending: { l: '依頼中', c: 'bg-[#FAEEDA] text-[#854F0B]' },
  open: { l: '募集中', c: 'bg-[#FCEBEB] text-[#A32D2D]' },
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

// 担当の選び方：担当者を決める／指名して依頼／募集する（候補を絞れる）
function AssignPicker({ value, onChange, staff }) {
  const people = selectableStaff(staff);
  const sel = value.type === 'open' ? 'open' : `${value.type === 'request' ? 'r' : 'a'}:${value.key}`;
  const change = (v) => {
    if (v === 'open') onChange({ type: 'open', key: '', targets: value.type === 'open' ? value.targets : [] });
    else onChange({ type: v.startsWith('r:') ? 'request' : 'assign', key: v.slice(2), targets: [] });
  };
  const toggleTarget = (k) => {
    const t = value.targets || [];
    onChange({ ...value, targets: t.includes(k) ? t.filter((x) => x !== k) : [...t, k] });
  };
  return (
    <div className="flex flex-col gap-1.5">
      <select value={sel} onChange={(e) => change(e.target.value)} className={input}>
        <optgroup label="担当者にする">
          {people.map((s) => <option key={`a${s.key}`} value={`a:${s.key}`}>{s.name}</option>)}
        </optgroup>
        <optgroup label="指名して依頼（受け取り承認あり）">
          {people.map((s) => <option key={`r${s.key}`} value={`r:${s.key}`}>{s.name}に依頼</option>)}
        </optgroup>
        <option value="open">担当者を募集する</option>
      </select>
      {value.type === 'open' && (
        <div className="flex flex-wrap gap-1">
          <span className="text-[11px] text-stone-500 w-full">候補（選ばなければ全員）</span>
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

// ---------------- 作業を生成 ----------------
function GenerateModal({ staff, roles, tasks, templates, initialTemplateId, onGenerate, onClose }) {
  const [templateId, setTemplateId] = useState(initialTemplateId || templates[0]?.id);
  const [name, setName] = useState('');
  const [baseDate, setBaseDate] = useState(addDays(today, 7));
  const template = templates.find((t) => t.id === Number(templateId)) || templates[0];
  const initialRows = useMemo(() => planWork(template, baseDate, staff, roles, tasks, today), [template, baseDate, staff, roles, tasks]);
  const [overrides, setOverrides] = useState({});
  const rows = initialRows.map((r, i) => ({ ...r, ...(overrides[`${template?.id}-${i}`] || {}) }));
  const setRow = (i, patch) => setOverrides((o) => ({ ...o, [`${template?.id}-${i}`]: { ...(o[`${template?.id}-${i}`] || {}), ...patch } }));

  const submit = () => {
    const n = name.trim();
    if (!n || !template || !rows.length) return;
    onGenerate({ template, name: n, baseDate, rows });
    onClose();
  };

  return (
    <Modal title="作業を生成" onClose={onClose}
      footer={<><button type="button" className={btn} onClick={onClose}>キャンセル</button><button type="button" className={btnDark} onClick={submit} disabled={!name.trim()}>生成してタスクを配る</button></>}>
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
      <div>
        <div className="text-[11px] font-medium text-stone-500 mb-1">作られるタスク（担当と期限は変えられます。あとからも変更できます）</div>
        <div className="rounded-lg border border-stone-200 divide-y divide-stone-100">
          {rows.map((r, i) => (
            <div key={i} className="p-2 grid grid-cols-1 sm:grid-cols-[1fr_120px_200px] gap-1.5 items-start">
              <div className="text-[13px] pt-1">{r.title}</div>
              <input type="date" value={r.deadline || ''} onChange={(e) => setRow(i, { deadline: e.target.value })} className={input} aria-label={`${r.title}の期限`} />
              <AssignPicker value={r.assign} onChange={(a) => setRow(i, { assign: a })} staff={staff} />
            </div>
          ))}
          {!rows.length && <div className="p-3 text-stone-400">このテンプレートには作業がありません</div>}
        </div>
      </div>
    </Modal>
  );
}

// ---------------- 案件カード ----------------
function ItemRow({ item, staff, onToggleDone, onReassign, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => itemAssign(item));
  const chip = STATE_CHIP[item.state];
  const who = item.kind === 'pool'
    ? (item.targets.length ? `候補：${item.targets.map((k) => nameOf(staff, k)).join('・')}` : '候補：全員')
    : nameOf(staff, item.staffKey);
  const canCheck = item.kind === 'task' && item.state !== 'pending';

  return (
    <div className={`px-3 py-2 border-t border-stone-100 ${item.state === 'done' ? 'bg-stone-50' : ''}`}>
      <div className="flex items-center gap-2.5">
        <button type="button" disabled={!canCheck} onClick={() => onToggleDone(item)}
          className={`w-6 h-6 flex-shrink-0 rounded-full border-2 flex items-center justify-center text-[12px] ${
            item.state === 'done' ? 'bg-[#1D9E75] border-[#1D9E75] text-white' : 'border-stone-300 bg-white'} disabled:opacity-40`}
          aria-label={item.state === 'done' ? '未完了に戻す' : '完了にする'}>
          {item.state === 'done' ? '✓' : ''}
        </button>
        <div className="flex-1 min-w-0">
          <div className={`text-[13px] ${item.state === 'done' ? 'line-through text-stone-400' : ''}`}>{item.title}</div>
          <div className="flex flex-wrap gap-1 mt-1 items-center">
            <span className={`text-[11px] px-[7px] py-[2px] rounded-full font-medium ${chip.c}`}>{chip.l}</span>
            <span className="text-[11px] text-stone-600">{who}</span>
            <DateBadge date={item.deadline} prefix="期限" cls={dlClass(item.deadline, item.state === 'done')} />
          </div>
        </div>
        <div className="flex gap-1 flex-shrink-0">
          {item.state !== 'done' && (
            <button type="button" onClick={() => { setDraft(itemAssign(item)); setEditing((v) => !v); }} className="text-[11px] text-stone-500 hover:text-stone-900 px-1.5 py-1">担当変更</button>
          )}
          <button type="button" onClick={() => window.confirm(`「${item.title}」を削除しますか？`) && onDelete(item)}
            className="text-stone-400 hover:bg-[#FCEBEB] hover:text-[#A32D2D] px-1 py-0.5 rounded text-xs" aria-label="削除">✕</button>
        </div>
      </div>
      {editing && (
        <div className="mt-2 ml-8 p-2 rounded-md bg-stone-100 flex flex-col gap-1.5">
          <AssignPicker value={draft} onChange={setDraft} staff={staff} />
          <div className="flex gap-1.5">
            <button type="button" className={btn} onClick={() => setEditing(false)}>キャンセル</button>
            <button type="button" className={btnDark} onClick={() => { onReassign(item, draft); setEditing(false); }}>変更して通知</button>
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
  const [assign, setAssign] = useState({ type: 'open', key: '', targets: [] });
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
  const save = () => {
    const n = name.trim();
    if (!n) return;
    const days = shift && project.base_date && baseDate && baseDate !== project.base_date
      ? Math.round((Date.parse(baseDate) - Date.parse(project.base_date)) / 864e5) : 0;
    onSave(project, { name: n, base_date: baseDate || null }, days);
    onCancel();
  };
  return (
    <div className="mt-2 p-2 rounded-md bg-white border border-stone-200 flex flex-col gap-1.5 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-1.5">
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={input} aria-label="案件名" />
        <input type="date" value={baseDate} onChange={(e) => setBaseDate(e.target.value)} className={input} aria-label="基準日" />
      </div>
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

function ProjectCard({ project, items, staff, onToggleDone, onReassign, onDeleteItem, onAddItem, onSaveProject, onDeleteProject }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const p = projectProgress(items);
  const doing = items.filter((i) => i.state === 'review').length;
  const open = items.filter((i) => i.state === 'open' || i.state === 'pending').length;
  return (
    <div className="rounded-2xl border border-stone-100 bg-white mb-3 overflow-hidden">
      <div className="p-4">
        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold">{project.name}</div>
            <div className="text-[11px] text-stone-500 mt-0.5">
              {project.template_name ? `${project.template_name} · ` : ''}
              {project.base_date ? `基準日 ${fmtDate(project.base_date)}` : '基準日なし'}
              {` · ${p.done}/${p.total} 完了`}
              {open ? ` · 依頼・募集中 ${open}` : ''}
              {doing ? ` · 確認待ち ${doing}` : ''}
            </div>
          </div>
          <div className="text-right flex-shrink-0">
            <div className="text-2xl font-semibold leading-none">{p.pct}<span className="text-xs text-stone-500">%</span></div>
          </div>
        </div>
        <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden mt-2.5">
          <div className="h-full rounded-full bg-[#1D9E75] transition-all" style={{ width: `${p.pct}%` }} />
        </div>
        <div className="flex gap-3 mt-2.5">
          <button type="button" onClick={() => setAdding((v) => !v)} className="text-[11px] text-stone-500 hover:text-stone-900">＋ タスクを追加</button>
          <button type="button" onClick={() => setEditing((v) => !v)} className="text-[11px] text-stone-500 hover:text-stone-900">✎ 案件を編集</button>
        </div>
        {editing && <ProjectEditForm project={project} onSave={onSaveProject} onDelete={onDeleteProject} onCancel={() => setEditing(false)} />}
      </div>
      {items.map((it) => (
        <ItemRow key={`${it.kind}-${it.id}`} item={it} staff={staff} onToggleDone={onToggleDone} onReassign={onReassign} onDelete={onDeleteItem} />
      ))}
      {!items.length && <div className="px-4 py-3 border-t border-stone-100 text-xs text-stone-400">タスクがありません</div>}
      {adding && (
        <AddItemForm staff={staff} onCancel={() => setAdding(false)}
          onAdd={(row) => onAddItem(project, { ...row, order: Math.max(-1, ...items.map((i) => (i.order === 999 ? -1 : i.order))) + 1 })} />
      )}
    </div>
  );
}

// ---------------- テンプレート ----------------
const emptyStep = () => ({ title: '', offset: 0, mode: 'auto', staff_keys: [] });

function TemplateEditor({ template, staff, onSave, onDelete, onCancel }) {
  const [name, setName] = useState(template?.name || '');
  const [steps, setSteps] = useState(() => (template?.steps?.length ? template.steps.map((s) => ({ ...emptyStep(), ...s })) : [emptyStep()]));
  const people = selectableStaff(staff);
  const setStep = (i, patch) => setSteps((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i, d) => setSteps((ss) => { const n = [...ss]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  const toggleStaff = (i, k) => setSteps((ss) => ss.map((s, j) => (j !== i ? s : {
    ...s, staff_keys: s.staff_keys.includes(k) ? s.staff_keys.filter((x) => x !== k) : [...s.staff_keys, k],
  })));
  const save = () => {
    const n = name.trim();
    const clean = steps.filter((s) => s.title.trim()).map((s) => ({ ...s, title: s.title.trim(), offset: Number(s.offset) || 0 }));
    if (!n || !clean.length) return;
    onSave({ ...(template || {}), name: n, steps: clean });
    onCancel();
  };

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
        「日前」は基準日の何日前が期限か（当日は0、後なら-1など）。「自動」は担当・候補の中で、いま担当している未完了タスクが一番少ない人に振り分けます（候補を選ばなければオーナー以外の全員）。「固定」「依頼」は最初に選んだ人です。
      </p>
      {steps.map((s, i) => (
        <div key={i} className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 flex flex-col gap-1.5">
          <div className="flex gap-1.5 items-center">
            <input type="text" value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} placeholder="作業名" className={`${input} flex-1`} />
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="text-stone-400 hover:text-stone-900 px-1 disabled:opacity-30" aria-label="上へ">↑</button>
            <button type="button" disabled={i === steps.length - 1} onClick={() => move(i, 1)} className="text-stone-400 hover:text-stone-900 px-1 disabled:opacity-30" aria-label="下へ">↓</button>
            <button type="button" onClick={() => setSteps((ss) => ss.filter((_, j) => j !== i))} className="text-stone-400 hover:text-[#A32D2D] px-1" aria-label="この作業を外す">✕</button>
          </div>
          <div className="flex gap-1.5 flex-wrap items-center">
            <span className="text-[11px] text-stone-500">期限：基準日の</span>
            <input type="number" value={s.offset} onChange={(e) => setStep(i, { offset: e.target.value })} className={`${input} w-16`} aria-label="何日前" />
            <span className="text-[11px] text-stone-500">日前</span>
            <select value={s.mode} onChange={(e) => setStep(i, { mode: e.target.value })} className={`${input} ml-auto`} aria-label="振り分け方">
              {WORK_MODES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-1">
            <span className="text-[11px] text-stone-500 w-full">{s.mode === 'fixed' || s.mode === 'request' ? '担当者' : '候補'}</span>
            {people.map((p) => {
              const on = s.staff_keys.includes(p.key);
              return (
                <button key={p.key} type="button" onClick={() => toggleStaff(i, p.key)}
                  className={`px-2 py-0.5 rounded-full border text-[11px] ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-600'}`}>
                  {p.name}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <button type="button" onClick={() => setSteps((ss) => [...ss, emptyStep()])} className={`${btn} self-start`}>＋ 作業を追加</button>
    </Modal>
  );
}

function TemplateCard({ template, staff, onEdit, onGenerate }) {
  return (
    <div className="rounded-2xl border border-stone-100 bg-white p-4 mb-3">
      <div className="flex justify-between items-center gap-2 mb-2">
        <span className="text-[14px] font-semibold">{template.name}</span>
        <div className="flex gap-1.5 flex-shrink-0">
          <button type="button" className={btn} onClick={onEdit}>編集</button>
          <button type="button" className={btnDark} onClick={onGenerate}>このテンプレートで生成</button>
        </div>
      </div>
      <div className="divide-y divide-stone-100">
        {(template.steps || []).map((s, i) => (
          <div key={i} className="py-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
            <span className="flex-1 min-w-[140px]">{s.title}</span>
            <span className="text-stone-500">{Number(s.offset) > 0 ? `${s.offset}日前` : Number(s.offset) < 0 ? `${-s.offset}日後` : '当日'}</span>
            <span className="text-stone-500">
              {workModeLabel(s.mode)}
              {s.staff_keys?.length ? `：${s.staff_keys.map((k) => nameOf(staff, k)).join('・')}` : ''}
            </span>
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
  onToggleDone, onReassign, onAddItem, onDeleteItem, onSaveProject, onDeleteProject,
}) {
  const [showDone, setShowDone] = useState(false);
  const [generating, setGenerating] = useState(null);
  const [editingTemplate, setEditingTemplate] = useState(null);

  const projects = useMemo(() => workProjects.map((p) => {
    const items = projectItems(p.id, tasks, poolTasks);
    return { project: p, items, prog: projectProgress(items) };
  }).sort((a, b) => String(a.project.base_date || '9').localeCompare(String(b.project.base_date || '9'))), [workProjects, tasks, poolTasks]);

  const active = projects.filter((x) => !x.prog.finished);
  const list = showDone ? projects : active;
  const allItems = active.flatMap((x) => x.items).filter((i) => i.state !== 'done');
  const unassigned = allItems.filter((i) => i.state === 'open' || i.state === 'pending').length;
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
      className={`px-3 py-1.5 rounded-md border border-stone-300 text-xs ${tab === k ? 'bg-white font-medium text-stone-900' : 'bg-transparent text-stone-500'}`}>{l}</button>
  );
  const openGenerate = (templateId) => {
    if (!templates.length) { onTab('templates'); setEditingTemplate('new'); return; }
    setGenerating({ templateId });
  };

  return (
    <div className="max-w-[900px] mx-auto">
      <div className="flex justify-between items-center gap-2 mb-3.5 flex-wrap">
        <div className="flex gap-1.5">
          {tabBtn('progress', '📊 進捗一覧')}
          {tabBtn('templates', '🧩 テンプレート')}
        </div>
        <button type="button" className={btnDark} onClick={() => openGenerate(templates[0]?.id)}>＋ 作業を生成</button>
      </div>

      {tab === 'progress' && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
            {[
              ['進行中の案件', active.length, false],
              ['残りのタスク', allItems.length, false],
              ['依頼・募集中', unassigned, unassigned > 0],
              ['期限切れ', overdue, overdue > 0],
            ].map(([l, n, hot]) => (
              <div key={l} className="rounded-xl bg-white border border-stone-100 px-3 py-2.5">
                <div className={`text-2xl font-semibold leading-tight ${hot ? 'text-[#A32D2D]' : ''}`}>{n}</div>
                <div className="text-[11px] text-stone-500">{l}</div>
              </div>
            ))}
          </div>
          <div className="flex justify-between items-center mb-2">
            <div className="text-[13px] font-semibold">進行中の作業</div>
            <label className="flex items-center gap-1.5 text-[11px] text-stone-600">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
              完了した案件も表示
            </label>
          </div>
          {list.map(({ project, items }) => (
            <ProjectCard key={project.id} project={project} items={items} staff={staff}
              onToggleDone={onToggleDone} onReassign={onReassign} onDeleteItem={onDeleteItem}
              onAddItem={onAddItem} onSaveProject={onSaveProject} onDeleteProject={onDeleteProject} />
          ))}
          {!list.length && (
            <div className="rounded-2xl border-2 border-dashed border-stone-200 p-8 text-center text-xs text-stone-500">
              {projects.length ? '進行中の案件はありません。' : 'まだ案件がありません。'}
              <br />テンプレートを選んで作業を生成すると、担当者のタスク・依頼・募集として届きます。
              <div className="mt-3"><button type="button" className={btnDark} onClick={() => openGenerate(templates[0]?.id)}>＋ 作業を生成</button></div>
            </div>
          )}
        </>
      )}

      {tab === 'templates' && (
        <>
          <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
            <p className="text-[11px] text-stone-500 m-0">テンプレートを直しても、生成済みのタスクは変わりません。次に生成する分から反映されます。</p>
            <button type="button" className={btn} onClick={() => setEditingTemplate('new')}>＋ テンプレートを作る</button>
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

