-- 0073: Hidden super admin. Only a super admin can see or change a super admin account.
-- Re-runnable. Owners, managers and everyone else behave exactly as before, they just no longer see super admin rows.
-- (auth.uid() is null in the SQL editor, so you can always fix things there.)

drop policy if exists "Users view own profile and admins view all" on public.profiles;
create policy "Users view own profile and admins view all" on public.profiles for select to authenticated
using (id = auth.uid() or (public.has_any_role(array['owner','manager']::public.app_role[]) and (role::text <> 'super_admin' or public.is_super_admin())));

drop policy if exists "Admins manage profiles" on public.profiles;
create policy "Admins manage profiles" on public.profiles for update to authenticated
using (public.has_any_role(array['owner','manager']::public.app_role[]) and (role::text <> 'super_admin' or public.is_super_admin()))
with check (public.has_any_role(array['owner','manager']::public.app_role[]) and (role::text <> 'super_admin' or public.is_super_admin()));

-- Staff & HR lists (from 0064): the super admin is left out for everyone else.
create or replace function public.hr_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._hr_need_owner();
  return jsonb_build_object(
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'description', d.description, 'active', d.active,
        'positions', (select count(*) from public.hr_job_positions p where p.department_id = d.id),
        'people', (select count(*) from public.hr_employees e where e.department_id = d.id and e.status in ('active', 'suspended', 'on_leave'))) order by d.name) from public.hr_departments d), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'department_id', p.department_id, 'department', d.name, 'title', p.title, 'description', p.description, 'active', p.active,
        'people', (select count(*) from public.hr_employees e where e.position_id = p.id and e.status in ('active', 'suspended', 'on_leave'))) order by d.name, p.title)
        from public.hr_job_positions p join public.hr_departments d on d.id = p.department_id), '[]'::jsonb),
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'number', e.employee_number, 'name', e.full_name, 'phone', e.phone, 'email', e.email,
        'department_id', e.department_id, 'department', d.name, 'position_id', e.position_id, 'position', p.title, 'manager_id', e.manager_id, 'manager', m.full_name,
        'joining_date', e.joining_date, 'status', e.status, 'profile_id', e.profile_id, 'account_role', pr.role, 'account_active', pr.active) order by e.employee_number)
        from public.hr_employees e left join public.hr_departments d on d.id = e.department_id left join public.hr_job_positions p on p.id = e.position_id
        left join public.hr_employees m on m.id = e.manager_id left join public.profiles pr on pr.id = e.profile_id and (pr.role::text <> 'super_admin' or public.is_super_admin())), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', coalesce(nullif(btrim(pr.full_name), ''), pr.email), 'email', pr.email, 'role', pr.role) order by pr.full_name)
        from public.profiles pr where pr.role::text <> 'supplier' and (pr.role::text <> 'super_admin' or public.is_super_admin()) and not exists (select 1 from public.hr_employees e where e.profile_id = pr.id)), '[]'::jsonb));
end $$;

-- Delivery assignment list (from 0048b): the super admin is left out for everyone else.
create or replace function public.ops_assign_candidates(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_on boolean; v_city uuid; v_zone uuid; v_cname text; v_zname text;
begin
  if auth.uid() is null or not public.has_permission('deliveries.assign') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if not exists (select 1 from public.orders where id = p_order) then raise exception 'Order not found.'; end if;
  v_on := exists (select 1 from public.cities where active);
  v_city := (select city_id from public.orders where id = p_order);
  v_zone := (select zone_id from public.orders where id = p_order);
  v_cname := (select name from public.cities where id = v_city);
  v_zname := (select name from public.city_zones where id = v_zone);
  return jsonb_build_object(
    'citiesOn', v_on, 'cityId', v_city, 'cityName', v_cname, 'zoneId', v_zone, 'zoneName', v_zname,
    'needsCity', v_on and v_city is null,
    'drivers', case when v_on and v_city is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'profileId', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.email), 'role', p.role,
        'verified', coalesce(a.verified, false), 'online', coalesce(a.status <> 'offline', false), 'lastSeen', l.updated_at,
        'openJobs', (select count(*) from public.deliveries d where d.assigned_to = p.id and d.status in ('assigned', 'in_transit')))
        order by (p.role <> 'delivery'), coalesce(a.status, 'offline') = 'offline', coalesce(nullif(btrim(p.full_name), ''), p.email))
      from public.profiles p
      left join public.delivery_agents a on a.profile_id = p.id
      left join public.delivery_live_location l on l.agent_id = a.id
      where p.active = true and p.role in ('delivery', 'manager', 'owner', 'super_admin') and (p.role::text <> 'super_admin' or public.is_super_admin())
        and (not v_on or p.role <> 'delivery' or exists (select 1 from public.driver_cities dc where dc.profile_id = p.id and dc.city_id = v_city))
    ), '[]'::jsonb) end);
end $$;
