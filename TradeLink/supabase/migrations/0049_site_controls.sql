-- 0049: per-site on/off switches for the super admin. ADDITIVE and re-runnable. Everything stays ON by default.
create table if not exists public.site_controls (
  site_key text primary key check (site_key in ('marketplace','clothing','supplier','driver')),
  enabled boolean not null default true,
  message text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.site_controls (site_key) values ('marketplace'),('clothing'),('supplier'),('driver') on conflict do nothing;

alter table public.site_controls enable row level security;
drop policy if exists site_controls_read on public.site_controls;
create policy site_controls_read on public.site_controls for select to anon, authenticated using (true);
-- No insert/update/delete policy: the only way to change a switch is the function below.
revoke all on public.site_controls from anon, authenticated;
grant select on public.site_controls to anon, authenticated;

create or replace function public.set_site_enabled(p_site text, p_enabled boolean, p_message text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can switch a site on or off.' using errcode = '42501'; end if;
  update public.site_controls
     set enabled = p_enabled, message = left(nullif(btrim(coalesce(p_message, '')), ''), 200), updated_by = auth.uid(), updated_at = now()
   where site_key = p_site;
  if not found then raise exception 'Unknown site.'; end if;
  perform public.write_activity('site_switched', 'site', p_site || ' site switched ' || case when p_enabled then 'on' else 'off' end,
    jsonb_build_object('site', p_site, 'enabled', p_enabled));
end $$;
revoke all on function public.set_site_enabled(text, boolean, text) from public, anon;
grant execute on function public.set_site_enabled(text, boolean, text) to authenticated;
