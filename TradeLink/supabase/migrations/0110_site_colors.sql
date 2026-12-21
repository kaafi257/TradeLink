-- Colour Management, phase 1: lets Website Management store the owner's website colours.
-- Run after 0109. Safe to run more than once. Only widens the list of allowed settings and adds a check for colours.
-- Drafts, publishing, scheduling, history and restore already work for every setting, so colours reuse them.
-- Only the owner can save or publish colours. Nothing existing is removed or renamed.

alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings add constraint site_settings_key_check
  check (key in ('maintenance','seo','pages','homepage','brand','hero','menu','footer','faq','trust','colors'));

alter table public.site_setting_drafts drop constraint if exists site_setting_drafts_key_check;
alter table public.site_setting_drafts add constraint site_setting_drafts_key_check
  check (key in ('maintenance','seo','pages','homepage','brand','hero','menu','footer','faq','trust','colors'));

create or replace function public.site_check_value(p_key text, p_value jsonb) returns void
language plpgsql stable as $$
declare k text; v jsonb;
begin
  if p_key not in ('maintenance','seo','pages','homepage','brand','hero','menu','footer','faq','trust','colors') then raise exception 'Unknown setting.'; end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'Invalid value.'; end if;
  if length(p_value::text) > 200000 then raise exception 'That is too much text.'; end if;
  if p_key = 'colors' then
    if not public.has_any_role(array['owner']::public.app_role[]) then raise exception 'Only the owner can change website colours.'; end if;
    for k, v in select * from jsonb_each(p_value) loop
      if k !~ '^[a-z][a-zA-Z]{1,30}$' or jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Colours must be 6-digit hex codes like #F7F8FA.';
      end if;
    end loop;
  end if;
end $$;
