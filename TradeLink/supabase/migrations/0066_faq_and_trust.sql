-- Website Management phase 2: FAQ (questions and answers) and trust badges.
-- Run after 0063_website_design.sql. Safe to run more than once. Only widens the list of allowed settings; nothing is removed.

alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings add constraint site_settings_key_check
  check (key in ('maintenance', 'seo', 'pages', 'homepage', 'brand', 'hero', 'menu', 'footer', 'faq', 'trust'));

create or replace function public.set_site_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.is_tl_staff() or public.has_permission('website.manage')) then
    raise exception 'You do not have permission to change the website.';
  end if;
  if p_key not in ('maintenance', 'seo', 'pages', 'homepage', 'brand', 'hero', 'menu', 'footer', 'faq', 'trust') then raise exception 'Unknown setting.'; end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'Invalid value.'; end if;
  if length(p_value::text) > 200000 then raise exception 'That is too much text.'; end if;
  insert into public.site_settings (key, value, updated_at, updated_by) values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.write_activity('site_setting', 'website', 'Updated website: ' || p_key, jsonb_build_object('key', p_key));
end $$;
revoke execute on function public.set_site_setting(text, jsonb) from public, anon;
grant execute on function public.set_site_setting(text, jsonb) to authenticated;
