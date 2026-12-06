-- Website Management phase 3: drafts, scheduled publishing and history for website settings.
-- Run after 0066_faq_and_trust.sql. Safe to run more than once. Adds two tables and a few functions.
-- Existing saves keep working exactly as before; they now also leave a history entry.
-- Scheduled changes go live without any extra service: the public site calls site_apply_due() when it loads.

create table if not exists public.site_setting_drafts (
  key text primary key check (key in ('maintenance','seo','pages','homepage','brand','hero','menu','footer','faq','trust')),
  value jsonb not null,
  publish_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
create table if not exists public.site_setting_history (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  value jsonb not null,
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles(id),
  source text not null default 'direct'
);
create index if not exists site_setting_history_at on public.site_setting_history (published_at desc);
alter table public.site_setting_drafts enable row level security;
alter table public.site_setting_history enable row level security;
revoke all on public.site_setting_drafts from anon, authenticated;
revoke all on public.site_setting_history from anon, authenticated;

create or replace function public.site_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (public.is_tl_staff() or public.has_permission('website.manage'));
$$;
revoke execute on function public.site_can_manage() from public, anon;
grant execute on function public.site_can_manage() to authenticated;

create or replace function public.site_check_value(p_key text, p_value jsonb) returns void
language plpgsql immutable as $$
begin
  if p_key not in ('maintenance','seo','pages','homepage','brand','hero','menu','footer','faq','trust') then raise exception 'Unknown setting.'; end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'Invalid value.'; end if;
  if length(p_value::text) > 200000 then raise exception 'That is too much text.'; end if;
end $$;

-- Internal: make a value live, keep it in history and drop its draft.
create or replace function public.site_publish_value(p_key text, p_value jsonb, p_uid uuid, p_source text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.site_settings (key, value, updated_at, updated_by) values (p_key, p_value, now(), p_uid)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = p_uid;
  insert into public.site_setting_history (key, value, published_by, source) values (p_key, p_value, p_uid, p_source);
  delete from public.site_setting_drafts where key = p_key;
end $$;
revoke execute on function public.site_publish_value(text, jsonb, uuid, text) from public, anon, authenticated;

-- The existing direct save now also records history.
create or replace function public.set_site_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  perform public.site_check_value(p_key, p_value);
  perform public.site_publish_value(p_key, p_value, auth.uid(), 'direct');
  perform public.write_activity('site_setting', 'website', 'Updated website: ' || p_key, jsonb_build_object('key', p_key));
end $$;
revoke execute on function public.set_site_setting(text, jsonb) from public, anon;
grant execute on function public.set_site_setting(text, jsonb) to authenticated;

create or replace function public.save_site_draft(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  perform public.site_check_value(p_key, p_value);
  insert into public.site_setting_drafts (key, value, publish_at, updated_at, updated_by) values (p_key, p_value, null, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, publish_at = null, updated_at = now(), updated_by = auth.uid();
end $$;

create or replace function public.list_site_changes() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.site_can_manage() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'drafts', coalesce((select jsonb_agg(jsonb_build_object('key', d.key, 'value', d.value, 'publish_at', d.publish_at, 'updated_at', d.updated_at, 'by', coalesce(p.full_name, '')) order by d.updated_at desc)
                        from public.site_setting_drafts d left join public.profiles p on p.id = d.updated_by), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', h.id, 'key', h.key, 'at', h.published_at, 'by', coalesce(p.full_name, ''), 'source', h.source) as x
                        from public.site_setting_history h left join public.profiles p on p.id = h.published_by order by h.published_at desc limit 40) t), '[]'::jsonb));
end $$;

create or replace function public.publish_site_drafts(p_keys text[]) returns int
language plpgsql security definer set search_path = public as $$
declare d record; n int := 0;
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  for d in select key, value from public.site_setting_drafts where key = any(p_keys) loop
    perform public.site_publish_value(d.key, d.value, auth.uid(), 'draft');
    n := n + 1;
  end loop;
  if n > 0 then perform public.write_activity('site_setting', 'website', 'Published website changes: ' || array_to_string(p_keys, ', '), jsonb_build_object('keys', p_keys)); end if;
  return n;
end $$;

create or replace function public.schedule_site_drafts(p_keys text[], p_at timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  if p_at is null or p_at <= now() + interval '1 minute' or p_at > now() + interval '1 year' then raise exception 'Choose a time in the future (within one year).'; end if;
  update public.site_setting_drafts set publish_at = p_at where key = any(p_keys);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.unschedule_site_drafts(p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  update public.site_setting_drafts set publish_at = null where key = any(p_keys);
end $$;

create or replace function public.discard_site_drafts(p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  delete from public.site_setting_drafts where key = any(p_keys);
end $$;

-- Restoring puts an old version back as a draft, so it can be previewed before it goes live.
create or replace function public.restore_site_history(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h record;
begin
  if not public.site_can_manage() then raise exception 'You do not have permission to change the website.'; end if;
  select key, value into h from public.site_setting_history where id = p_id;
  if not found then raise exception 'That version no longer exists.'; end if;
  insert into public.site_setting_drafts (key, value, publish_at, updated_at, updated_by) values (h.key, h.value, null, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, publish_at = null, updated_at = now(), updated_by = auth.uid();
end $$;

-- Publishes drafts whose time has come. Safe for anyone to call: it only applies changes a staff member already scheduled.
create or replace function public.site_apply_due() returns int
language plpgsql security definer set search_path = public as $$
declare d record; n int := 0;
begin
  for d in select key, value, updated_by from public.site_setting_drafts where publish_at is not null and publish_at <= now() order by publish_at for update skip locked loop
    perform public.site_publish_value(d.key, d.value, d.updated_by, 'scheduled');
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function public.save_site_draft(text, jsonb), public.list_site_changes(), public.publish_site_drafts(text[]), public.schedule_site_drafts(text[], timestamptz),
  public.unschedule_site_drafts(text[]), public.discard_site_drafts(text[]), public.restore_site_history(uuid) from public, anon;
grant execute on function public.save_site_draft(text, jsonb), public.list_site_changes(), public.publish_site_drafts(text[]), public.schedule_site_drafts(text[], timestamptz),
  public.unschedule_site_drafts(text[]), public.discard_site_drafts(text[]), public.restore_site_history(uuid) to authenticated;
revoke execute on function public.site_apply_due() from public;
grant execute on function public.site_apply_due() to anon, authenticated;
