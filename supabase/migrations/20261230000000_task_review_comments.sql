-- 確認依頼：スタッフがオーナーに送るコメントと、オーナーが差し戻すときのコメント
alter table public.tasks add column if not exists review_comment text;
alter table public.tasks add column if not exists review_feedback text;
