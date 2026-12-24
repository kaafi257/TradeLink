-- 0114: super admin controls. ADDITIVE and safe to run twice. Run it yourself in the Supabase SQL editor.
--  1. Broadcast: one notice to every supplier, every driver or all staff, with a history.
--  2. Lock / unlock an account (sets profiles.active) with a reason, written to the Activity Log.
-- Customers have no profile row, so a broadcast cannot reach them through the notification centre; that needs a separate channel.

create table if not exists public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('suppliers','drivers','staff')),
  title text not null check (char_length(title) between 1 and 120),
  body text check (char_length(body) <= 600),
  link text check (char_length(link) <= 200),
  sent_by uuid references public.profiles(id),
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.broadcasts enable row level security;
drop policy if exists "Super admin reads broadcasts" on public.broadcasts;
create policy "Super admin reads broadcasts" on public.broadcasts for select to authenticated using (public.is_super_admin());

create or replace function public.send_broadcast(p_audience text, p_title text, p_body text default null, p_link text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer := 0; r record;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can send a broadcast.' using errcode = '42501'; end if;
  if p_audience not in ('suppliers','drivers','staff') then raise exception 'Choose suppliers, drivers or staff.'; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'Write a title.'; end if;
  for r in
    select distinct pr.id from public.profiles pr
    where pr.active = true and (
      (p_audience = 'suppliers' and exists (select 1 from public.suppliers s where s.profile_id = pr.id and s.status in ('approved','pending')))
      or (p_audience = 'drivers' and exists (select 1 from public.delivery_agents d where d.profile_id = pr.id))
      or (p_audience = 'staff' and pr.role::text <> 'super_admin' and not exists (select 1 from public.suppliers s where s.profile_id = pr.id) and not exists (select 1 from public.delivery_agents d where d.profile_id = pr.id)))
  loop
    perform public.notify(r.id, 'broadcast', btrim(p_title), nullif(btrim(coalesce(p_body, '')), ''), nullif(btrim(coalesce(p_link, '')), ''));
    v_n := v_n + 1;
  end loop;
  insert into public.broadcasts(audience, title, body, link, sent_by, sent_count) values (p_audience, btrim(p_title), nullif(btrim(coalesce(p_body, '')), ''), nullif(btrim(coalesce(p_link, '')), ''), auth.uid(), v_n);
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'broadcast', 'broadcast', 'Sent a notice to ' || p_audience || ' (' || v_n || '): ' || btrim(p_title), jsonb_build_object('audience', p_audience, 'count', v_n));
  return v_n;
end $$;
revoke all on function public.send_broadcast(text, text, text, text) from public, anon;
grant execute on function public.send_broadcast(text, text, text, text) to authenticated;

create or replace function public.set_account_active(p_profile uuid, p_active boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text; v_role text;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can lock or unlock an account.' using errcode = '42501'; end if;
  if p_profile = auth.uid() then raise exception 'You cannot lock your own account.'; end if;
  select coalesce(nullif(full_name, ''), email), role::text into v_name, v_role from public.profiles where id = p_profile;
  if v_name is null then raise exception 'Account not found.'; end if;
  if v_role = 'super_admin' then raise exception 'A super admin account cannot be locked here.'; end if;
  if not p_active and coalesce(btrim(p_reason), '') = '' then raise exception 'Write a reason for locking this account.'; end if;
  update public.profiles set active = p_active where id = p_profile;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), case when p_active then 'account_unlock' else 'account_lock' end, 'profile',
          (case when p_active then 'Unlocked ' else 'Locked ' end) || v_name || ' (' || v_role || ')' || case when p_reason is null or btrim(p_reason) = '' then '' else ': ' || btrim(p_reason) end,
          jsonb_build_object('profile_id', p_profile, 'active', p_active));
end $$;
revoke all on function public.set_account_active(uuid, boolean, text) from public, anon;
grant execute on function public.set_account_active(uuid, boolean, text) to authenticated;
