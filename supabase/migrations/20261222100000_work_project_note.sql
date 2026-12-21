-- 作業ボード：案件にメモを付ける（生成時に入れ、担当者のタスクのメモにも写す）
alter table public.work_projects add column if not exists note text;
