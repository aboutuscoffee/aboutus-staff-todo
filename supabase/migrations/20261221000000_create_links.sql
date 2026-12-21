-- リンク一覧（マニュアル一覧と同じ仕様）
create table public.link_categories (
  id bigint generated always as identity primary key,
  name text not null,
  sort_order integer not null default 0,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.links (
  id bigint generated always as identity primary key,
  category_id bigint not null references public.link_categories(id) on delete cascade,
  title text not null,
  type text not null default 'link' check (type in ('link', 'pdf')),
  url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.link_categories enable row level security;
alter table public.links enable row level security;

create policy "allow all (anon)" on public.link_categories
  for all
  using (true)
  with check (true);

create policy "allow all (anon)" on public.links
  for all
  using (true)
  with check (true);

-- PDF は既存の manuals ストレージバケットの links/ フォルダに保存する
