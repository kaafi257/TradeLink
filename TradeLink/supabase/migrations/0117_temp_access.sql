-- 0117: temporary access. ADDITIVE and safe to run twice. Run it yourself in the SQL editor.
-- A super admin gives a staff member extra PERMISSIONS (not a new role) for a set number of hours. When the time is up the access stops by itself, with no cleanup.
-- It is added to the one function every permission check already uses (has_permission), so it applies everywhere the database checks permissions.
-- Menu pages that are shown by ROLE only (not by permission) do not change.

create table if not exists public.temp_access (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null,
  expires_at timestamptz not null,
  reason text check (char_length(reason) <= 300),
  granted_by uuid references public.profiles(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists temp_access_profile_idx on public.temp_access(profile_id, expires_at desc);
alter table public.temp_access enable row level security;
drop policy if exists "Super admin reads temp access" on public.temp_access;
create policy "Super admin reads temp access" on public.temp_access for select to authenticated using (public.is_super_admin() or profile_id = auth.uid());

-- Same rule as before (owner, or a permission the role holds) plus: or an unexpired, unrevoked temporary grant for the signed-in person.
create or replace function public.has_permission(p_permission text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    public.current_user_role() = 'owner'
    or exists (select 1 from public.role_permissions rp where rp.role = public.current_user_role() and rp.permission = p_permission)
    or (public.current_user_role() is not null and exists (select 1 from public.temp_access t
          where t.profile_id = auth.uid() and t.permission = p_permission and t.revoked_at is null and t.expires_at > now())),
    false)
$$;

create or replace function public.my_temp_permissions() returns setof text
language sql stable security definer set search_path = public as $$
  select distinct t.permission from public.temp_access t
  where t.profile_id = auth.uid() and t.revoked_at is null and t.expires_at > now() and public.current_user_role() is not null
$$;
revoke all on function public.my_temp_permissions() from public, anon;
grant execute on function public.my_temp_permissions() to authenticated;

create or replace function public.grant_temp_access(p_profile uuid, p_permissions text[], p_hours integer, p_reason text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare v_name text; v_role text; v_perm text; v_n integer := 0; v_until timestamptz;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can give temporary access.' using errcode = '42501'; end if;
  if p_hours is null or p_hours < 1 or p_hours > 720 then raise exception 'Choose between 1 hour and 30 days.'; end if;
  if coalesce(array_length(p_permissions, 1), 0) = 0 then raise exception 'Choose at least one permission.'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Write a reason.'; end if;
  select coalesce(nullif(full_name, ''), email), role::text into v_name, v_role from public.profiles where id = p_profile and active = true;
  if v_name is null then raise exception 'Account not found or locked.'; end if;
  if v_role in ('owner', 'super_admin') then raise exception 'That account already has full access.'; end if;
  v_until := now() + make_interval(hours => p_hours);
  foreach v_perm in array p_permissions loop
    insert into public.temp_access(profile_id, permission, expires_at, reason, granted_by) values (p_profile, v_perm, v_until, btrim(p_reason), auth.uid());
    v_n := v_n + 1;
  end loop;
  perform public.notify(p_profile, 'temp_access', 'You were given temporary access', v_n || ' extra permission(s) until ' || to_char(v_until at time zone 'Africa/Addis_Ababa', 'Mon DD HH24:MI') || '. ' || btrim(p_reason), null);
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'temp_access_grant', 'profile',
          'Gave ' || v_name || ' ' || v_n || ' temporary permission(s) for ' || p_hours || 'h: ' || btrim(p_reason), jsonb_build_object('profile_id', p_profile, 'permissions', p_permissions, 'hours', p_hours));
  return v_n;
end $$;
revoke all on function public.grant_temp_access(uuid, text[], integer, text) from public, anon;
grant execute on function public.grant_temp_access(uuid, text[], integer, text) to authenticated;

create or replace function public.revoke_temp_access(p_profile uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can end temporary access.' using errcode = '42501'; end if;
  update public.temp_access set revoked_at = now() where profile_id = p_profile and revoked_at is null and expires_at > now();
  get diagnostics v_n = row_count;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'temp_access_revoke', 'profile',
          'Ended temporary access for ' || coalesce((select coalesce(nullif(full_name, ''), email) from public.profiles where id = p_profile), 'an account'), jsonb_build_object('profile_id', p_profile, 'count', v_n));
  return v_n;
end $$;
revoke all on function public.revoke_temp_access(uuid) from public, anon;
grant execute on function public.revoke_temp_access(uuid) to authenticated;
