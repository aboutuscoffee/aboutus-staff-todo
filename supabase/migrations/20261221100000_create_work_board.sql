-- 作業ボード：不定期に入る作業（豆のリリースなど）をテンプレートから自動でタスク化する

-- テンプレート。steps は作業の配列：
--   [{ "title": "プライス準備", "offset": 3, "mode": "auto", "staff_keys": ["staff_..."], "note": "" }]
--   offset  : 基準日の何日前が期限か（当日は0、後なら負の数）
--   mode    : fixed（担当者を固定）/ auto（候補の中で手の空いている人）/ request（指名して依頼）/ open（募集する）
create table public.work_templates (
  id bigint generated always as identity primary key,
  name text not null,
  steps jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

-- テンプレートから生成した案件（例：エチオピア ゲシャのリリース）
create table public.work_projects (
  id bigint generated always as identity primary key,
  name text not null,
  template_id bigint references public.work_templates(id) on delete set null,
  template_name text,
  base_date date,
  created_by text,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

-- 生成したタスク・募集タスクを案件にひも付ける
alter table public.tasks add column if not exists work_project_id bigint references public.work_projects(id) on delete set null;
alter table public.tasks add column if not exists work_order integer;
alter table public.pool_tasks add column if not exists work_project_id bigint references public.work_projects(id) on delete set null;
alter table public.pool_tasks add column if not exists work_order integer;
-- 完了したら通知するスタッフ（テンプレートの作業ごとの設定を、生成時にタスクへ写す）
alter table public.tasks add column if not exists work_notify_keys text[];
alter table public.pool_tasks add column if not exists work_notify_keys text[];

alter table public.work_templates enable row level security;
alter table public.work_projects enable row level security;

create policy "allow all (anon)" on public.work_templates
  for all
  using (true)
  with check (true);

create policy "allow all (anon)" on public.work_projects
  for all
  using (true)
  with check (true);
