-- 0118: scheduled changes for the super admin. ADDITIVE and safe to run twice. Run it yourself in the SQL editor.
-- Plan a change for a future date and time: switch a site on/off, freeze or unfreeze orders or payouts, or set the default commission.
-- A job checks every minute and applies what is due. It uses pg_cron (the same as the daily report messages). If pg_cron is not available, the
-- Control Center applies due changes when a super admin opens it (and has a "Run due changes now" button), so nothing is lost.
-- Each change is written to the Activity Log when it runs. Needs 0049 (site controls), 0114/0115 (default commission) and 0116 (freezes) if you use those kinds.

create table if not exists public.scheduled_changes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('site_switch','freeze','default_commission')),
  payload jsonb not null default '{}'::jsonb,
  run_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','done','failed','cancelled')),
  note text check (char_length(note) <= 300),
  error text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  ran_at timestamptz
);
create index if not exists scheduled_changes_due_idx on public.scheduled_changes(status, run_at);
alter table public.scheduled_changes enable row level security;
drop policy if exists "Super admin reads scheduled changes" on public.scheduled_changes;
create policy "Super admin reads scheduled changes" on public.scheduled_changes for select to authenticated using (public.is_super_admin());

create or replace function public.schedule_change(p_kind text, p_payload jsonb, p_run_at timestamptz, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can schedule changes.' using errcode = '42501'; end if;
  if p_run_at is null or p_run_at < now() + interval '1 minute' then raise exception 'Choose a time in the future.'; end if;
  if p_kind = 'site_switch' then
    if coalesce(p_payload->>'site', '') not in ('marketplace','clothing','supplier','driver') or p_payload->'enabled' is null then raise exception 'Choose a site and on or off.'; end if;
  elsif p_kind = 'freeze' then
    if coalesce(p_payload->>'key', '') not in ('orders','payouts') or p_payload->'active' is null then raise exception 'Choose orders or payouts and on or off.'; end if;
  elsif p_kind = 'default_commission' then
    if coalesce((p_payload->>'rate')::numeric, -1) < 0 or (p_payload->>'rate')::numeric > 100 then raise exception 'The rate must be between 0 and 100.'; end if;
  else raise exception 'Unknown kind.'; end if;
  insert into public.scheduled_changes(kind, payload, run_at, note, created_by) values (p_kind, p_payload, p_run_at, nullif(btrim(coalesce(p_note, '')), ''), auth.uid()) returning id into v_id;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'schedule_add', 'settings', 'Scheduled a change (' || p_kind || ') for ' || to_char(p_run_at at time zone 'Africa/Addis_Ababa', 'Mon DD HH24:MI'), jsonb_build_object('kind', p_kind, 'payload', p_payload));
  return v_id;
end $$;
revoke all on function public.schedule_change(text, jsonb, timestamptz, text) from public, anon;
grant execute on function public.schedule_change(text, jsonb, timestamptz, text) to authenticated;

create or replace function public.cancel_scheduled_change(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can cancel a scheduled change.' using errcode = '42501'; end if;
  update public.scheduled_changes set status = 'cancelled' where id = p_id and status = 'pending';
end $$;
revoke all on function public.cancel_scheduled_change(uuid) from public, anon;
grant execute on function public.cancel_scheduled_change(uuid) to authenticated;

-- Applies every due change. Called by the job (no signed-in user) and by the super admin's button.
create or replace function public.run_scheduled_changes() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; v_n integer := 0;
begin
  for r in select * from public.scheduled_changes where status = 'pending' and run_at <= now() order by run_at for update skip locked loop
    begin
      if r.kind = 'site_switch' then
        update public.site_controls set enabled = (r.payload->>'enabled')::boolean, message = left(nullif(btrim(coalesce(r.payload->>'message', '')), ''), 200), updated_by = r.created_by, updated_at = now() where site_key = r.payload->>'site';
      elsif r.kind = 'freeze' then
        update public.platform_freezes set active = (r.payload->>'active')::boolean, reason = case when (r.payload->>'active')::boolean then coalesce(nullif(btrim(coalesce(r.note, '')), ''), 'Scheduled freeze') else null end, updated_by = r.created_by, updated_at = now() where key = r.payload->>'key';
      elsif r.kind = 'default_commission' then
        update public.platform_commission set rate = round((r.payload->>'rate')::numeric, 2), updated_by = r.created_by, updated_at = now() where id;
      end if;
      update public.scheduled_changes set status = 'done', ran_at = now() where id = r.id;
      insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
      values (r.created_by, 'Scheduler', 'schedule_run', 'settings', 'Applied a scheduled change (' || r.kind || ')', jsonb_build_object('id', r.id, 'payload', r.payload));
      v_n := v_n + 1;
    exception when others then
      update public.scheduled_changes set status = 'failed', ran_at = now(), error = left(sqlerrm, 300) where id = r.id;
    end;
  end loop;
  return v_n;
end $$;
revoke all on function public.run_scheduled_changes() from public, anon, authenticated;

create or replace function public.run_due_changes_now() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can do this.' using errcode = '42501'; end if;
  return public.run_scheduled_changes();
end $$;
revoke all on function public.run_due_changes_now() from public, anon;
grant execute on function public.run_due_changes_now() to authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'scheduled-changes';
  perform cron.schedule('scheduled-changes', '* * * * *', 'select public.run_scheduled_changes()');
exception when others then
  raise notice 'pg_cron is not available, so due changes are applied when a super admin opens the Control Center: %', sqlerrm;
end $$;
