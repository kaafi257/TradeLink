-- 0072: Staff reports. Employees send daily reports, problem reports, requests and complaints to the right person.
-- ADDITIVE and re-runnable. Nothing existing is changed. Run once in the Supabase SQL editor (after 0064 and 0065).
--
-- Who sees a report:
--   daily / problem / request  -> the employee's manager (set in Staff & HR). If there is no manager with a login, the owner.
--   complaint                  -> the owner only (never the manager).
--   The owner (and super admin) can read every report. The sender can read their own reports and the replies.
-- Nobody reads or writes these tables from the browser. Everything goes through the functions below, which check who is asking.

create sequence if not exists public.hr_report_seq;

create table if not exists public.hr_reports (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('RPT-' || lpad(nextval('public.hr_report_seq')::text, 4, '0')),
  author_id uuid not null references public.profiles(id),
  employee_id uuid references public.hr_employees(id),
  kind text not null check (kind in ('daily', 'problem', 'request', 'complaint')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  body text not null check (char_length(btrim(body)) between 3 and 2000),
  status text not null default 'new' check (status in ('new', 'seen', 'answered', 'done')),
  recipient_id uuid references public.profiles(id),     -- empty means the owner
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hr_reports_author_idx on public.hr_reports (author_id, created_at desc);
create index if not exists hr_reports_recipient_idx on public.hr_reports (recipient_id, status, created_at desc);

create table if not exists public.hr_report_messages (
  id bigint generated always as identity primary key,
  report_id uuid not null references public.hr_reports(id),
  author_id uuid not null references public.profiles(id),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists hr_report_messages_idx on public.hr_report_messages (report_id, created_at);

alter table public.hr_reports enable row level security;
alter table public.hr_report_messages enable row level security;
revoke all on public.hr_reports, public.hr_report_messages from anon, authenticated;

-- Internal helpers (not callable from the browser).
create or replace function public._report_name(p_uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(full_name), ''), email) from public.profiles where id = p_uid $$;

create or replace function public._report_target(p_uid uuid, p_kind text) returns uuid
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'complaint' then null else (
    select m.profile_id from public.hr_employees e
      join public.hr_employees m on m.id = e.manager_id
      join public.profiles pm on pm.id = m.profile_id and pm.active = true
     where e.profile_id = p_uid and m.status in ('active', 'on_leave', 'invited')
  ) end $$;

create or replace function public._report_can_see(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.hr_reports r
     where r.id = p_id and (r.author_id = auth.uid() or r.recipient_id = auth.uid() or public.current_user_role() = 'owner')) $$;

create or replace function public._report_notify_other_side(p_id uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hr_reports; o record;
begin
  select * into r from public.hr_reports where id = p_id;
  if not found then return; end if;
  if auth.uid() = r.author_id then
    if r.recipient_id is not null then perform public.notify(r.recipient_id, 'report_new', p_title, p_body, '/admin/my-reports');
    else for o in select id from public.profiles where active = true and role::text in ('owner', 'super_admin') and id <> r.author_id loop perform public.notify(o.id, 'report_new', p_title, p_body, '/admin/my-reports'); end loop;
    end if;
  else
    perform public.notify(r.author_id, 'report_new', p_title, p_body, '/admin/my-reports');
  end if;
end $$;
revoke all on function public._report_name(uuid), public._report_target(uuid, text), public._report_can_see(uuid), public._report_notify_other_side(uuid, text, text) from public, anon, authenticated;

-- Who a report of this kind would go to (shown before sending).
create or replace function public.report_target_preview(p_kind text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_to uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  v_to := public._report_target(auth.uid(), lower(btrim(coalesce(p_kind, ''))));
  return jsonb_build_object('to', coalesce(public._report_name(v_to), 'The owner'), 'manager', v_to is not null);
end $$;

create or replace function public.report_send(p_kind text, p_title text, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_kind text := lower(btrim(coalesce(p_kind, ''))); v_to uuid; v_id uuid; v_ref text; v_label text;
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid and active = true) then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if v_kind not in ('daily', 'problem', 'request', 'complaint') then raise exception 'Choose what kind of report this is.'; end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 or char_length(p_title) > 120 then raise exception 'Write a short title (3 to 120 letters).'; end if;
  if char_length(btrim(coalesce(p_body, ''))) < 3 or char_length(p_body) > 2000 then raise exception 'Write the details (up to 2000 letters).'; end if;
  if (select count(*) from public.hr_reports where author_id = v_uid and created_at > now() - interval '1 day') >= 30 then raise exception 'You have sent many reports today. Please try again tomorrow.'; end if;
  v_to := public._report_target(v_uid, v_kind);
  insert into public.hr_reports (author_id, employee_id, kind, title, body, recipient_id)
  values (v_uid, (select id from public.hr_employees where profile_id = v_uid), v_kind, btrim(p_title), btrim(p_body), v_to)
  returning id, ref into v_id, v_ref;
  v_label := case v_kind when 'daily' then 'Daily report' when 'problem' then 'Problem' when 'request' then 'Request' else 'Complaint' end;
  perform public._report_notify_other_side(v_id, v_label || ': ' || btrim(p_title), 'From ' || coalesce(public._report_name(v_uid), 'a team member'));
  return jsonb_build_object('id', v_id, 'ref', v_ref, 'to', coalesce(public._report_name(v_to), 'The owner'));
end $$;

create or replace function public.report_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'ref', r.ref, 'kind', r.kind, 'title', r.title, 'status', r.status, 'created_at', r.created_at, 'updated_at', r.updated_at,
            'person', coalesce(public._report_name(r.recipient_id), 'The owner'), 'replies', (select count(*) from public.hr_report_messages m where m.report_id = r.id)) order by r.created_at desc)
          from (select * from public.hr_reports where author_id = auth.uid() order by created_at desc limit 100) r), '[]'::jsonb);
end $$;

create or replace function public.report_inbox() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'ref', r.ref, 'kind', r.kind, 'title', r.title, 'status', r.status, 'created_at', r.created_at, 'updated_at', r.updated_at,
            'person', coalesce(public._report_name(r.author_id), 'Team member'), 'replies', (select count(*) from public.hr_report_messages m where m.report_id = r.id)) order by (r.status = 'new') desc, r.created_at desc)
          from (select * from public.hr_reports
                 where author_id <> auth.uid() and (recipient_id = auth.uid() or public.current_user_role() = 'owner')
                 order by created_at desc limit 200) r), '[]'::jsonb);
end $$;

create or replace function public.report_thread(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.hr_reports;
begin
  if not public._report_can_see(p_id) then raise exception 'Report not found.'; end if;
  select * into r from public.hr_reports where id = p_id;
  if r.author_id <> auth.uid() and r.status = 'new' then
    update public.hr_reports set status = 'seen', updated_at = now() where id = p_id;
    r.status := 'seen';
  end if;
  return jsonb_build_object('id', r.id, 'ref', r.ref, 'kind', r.kind, 'title', r.title, 'body', r.body, 'status', r.status, 'created_at', r.created_at,
    'from', coalesce(public._report_name(r.author_id), 'Team member'), 'to', coalesce(public._report_name(r.recipient_id), 'The owner'),
    'mine', r.author_id = auth.uid(), 'can_manage', r.author_id <> auth.uid(),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'created_at', m.created_at, 'name', coalesce(public._report_name(m.author_id), 'Team member'), 'mine', m.author_id = auth.uid()) order by m.created_at)
                            from public.hr_report_messages m where m.report_id = r.id), '[]'::jsonb));
end $$;

create or replace function public.report_reply(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hr_reports; v_title text;
begin
  if not public._report_can_see(p_id) then raise exception 'Report not found.'; end if;
  if char_length(btrim(coalesce(p_body, ''))) < 1 or char_length(p_body) > 2000 then raise exception 'Write your message (up to 2000 letters).'; end if;
  select * into r from public.hr_reports where id = p_id for update;
  insert into public.hr_report_messages (report_id, author_id, body) values (p_id, auth.uid(), btrim(p_body));
  update public.hr_reports set updated_at = now(),
         status = case when auth.uid() = author_id then 'new' when status <> 'done' then 'answered' else status end
   where id = p_id;
  v_title := 'New reply: ' || left(r.title, 80);
  perform public._report_notify_other_side(p_id, v_title, left(btrim(p_body), 200));
end $$;

create or replace function public.report_set_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hr_reports;
begin
  if not public._report_can_see(p_id) then raise exception 'Report not found.'; end if;
  if p_status not in ('seen', 'done') then raise exception 'Choose Seen or Done.'; end if;
  select * into r from public.hr_reports where id = p_id for update;
  if r.author_id = auth.uid() then raise exception 'Only the person who receives a report can change its status.'; end if;
  update public.hr_reports set status = p_status, updated_at = now() where id = p_id;
  if p_status = 'done' then perform public._report_notify_other_side(p_id, 'Report done: ' || left(r.title, 80), 'Your report was marked done.'); end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['report_target_preview(text)', 'report_send(text, text, text)', 'report_mine()', 'report_inbox()', 'report_thread(uuid)', 'report_reply(uuid, text)', 'report_set_status(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
