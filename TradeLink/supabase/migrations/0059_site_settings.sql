-- Website Management: editable site settings (maintenance mode, search and sharing details, content pages).
-- Run once in the Supabase SQL editor. Safe to run more than once. Adds one table and one function; nothing existing changes.
--
--  * Anyone can read the settings (they are the public text of the website).
--  * Only staff with the website.manage permission can change them, through set_site_setting(), which also writes the activity log.

create table if not exists public.site_settings (
  key text primary key check (key in ('maintenance', 'seo', 'pages')),
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
alter table public.site_settings enable row level security;
drop policy if exists "Anyone reads site settings" on public.site_settings;
create policy "Anyone reads site settings" on public.site_settings for select to anon, authenticated using (true);
revoke insert, update, delete on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;

create or replace function public.set_site_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.is_tl_staff() or public.has_permission('website.manage')) then
    raise exception 'You do not have permission to change the website.';
  end if;
  if p_key not in ('maintenance', 'seo', 'pages') then raise exception 'Unknown setting.'; end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'Invalid value.'; end if;
  if length(p_value::text) > 200000 then raise exception 'That is too much text.'; end if;
  insert into public.site_settings (key, value, updated_at, updated_by) values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.write_activity('site_setting', 'website', 'Updated website: ' || p_key, jsonb_build_object('key', p_key));
end $$;
revoke execute on function public.set_site_setting(text, jsonb) from public, anon;
grant execute on function public.set_site_setting(text, jsonb) to authenticated;
