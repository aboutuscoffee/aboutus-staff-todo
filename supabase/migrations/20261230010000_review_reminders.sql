-- 確認待ちのままのタスクを、期限の4日前と期限日の朝9時（日本時間）にオーナーへ自動で知らせる
-- 4日前はアプリ内の通知のみ、期限日はスマホのプッシュ通知も送る
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.staff_todo_send_review_reminders()
returns void
language plpgsql
set search_path = ''
as $$
declare
  jst_today date := (now() at time zone 'Asia/Tokyo')::date;
  r record;
  msg text;
begin
  for r in
    select o.key as owner_key, s.name as staff_name, t.text as task_text,
           t.deadline::text = jst_today::text as due_today,
           to_char(jst_today + 4, 'FMMM/FMDD') as due_label
    from public.tasks t
    join public.staff s on s.key = t.staff_key
    join public.staff o on o.is_active and o.key <> t.staff_key
    join public.roles ro on ro.key = o.role and ro.is_owner
    where t.status = 'review'
      and not coalesce(t.done, false)
      and t.deadline::text in (jst_today::text, (jst_today + 4)::text)
    order by t.id
  loop
    msg := case when r.due_today
      then format('【本日期限】%sさんの「%s」がまだ確認待ちです', r.staff_name, r.task_text)
      else format('【期限4日前】%sさんの「%s」がまだ確認待ちです（期限 %s）', r.staff_name, r.task_text, r.due_label)
    end;

    -- 同じ日に2回実行されても、同じお知らせは重ねて送らない
    continue when exists (
      select 1 from public.notifications n
      where n.staff_key = r.owner_key and n.type = 'review_reminder' and n.message = msg
        and (n.created_at at time zone 'Asia/Tokyo')::date = jst_today
    );

    insert into public.notifications (staff_key, type, message, read)
    values (r.owner_key, 'review_reminder', msg, false);

    if r.due_today then
      perform net.http_post(
        url := 'https://wejzwflqswvqepvhruic.supabase.co/functions/v1/staff-todo-send-push',
        headers := '{"Content-Type": "application/json"}'::jsonb,
        body := jsonb_build_object('staff_key', r.owner_key, 'title', 'ABOUT US STAFF TODO', 'body', msg),
        timeout_milliseconds := 10000
      );
    end if;
  end loop;
end;
$$;

-- アプリ（外部）からは呼び出せないようにする
revoke execute on function public.staff_todo_send_review_reminders() from public, anon, authenticated;

-- 0:00 UTC = 9:00 JST
select cron.schedule('staff-todo-review-reminders', '0 0 * * *', 'select public.staff_todo_send_review_reminders()');
