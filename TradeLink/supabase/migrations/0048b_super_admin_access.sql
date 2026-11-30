-- 0048b: what a super admin can do. ADDITIVE and re-runnable. Run AFTER 0048a has finished.
-- A super admin passes every check an owner passes (policies, permissions, delivery and driver functions) and, on top of that,
-- is the only role that can create, change or deactivate a super admin. Owners can no longer touch a super admin account.

-- 1. Real-role helper: true only for an active super admin.
create or replace function public.is_super_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.role::text = 'super_admin' from public.profiles p where p.id = auth.uid() and p.active = true), false)
$$;
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

-- 2. Every existing "owner" check (has_any_role, has_permission, owner-only policies) now also passes for a super admin.
create or replace function public.current_user_role()
returns public.app_role language sql stable security definer set search_path = public
as $$ select case when role::text = 'super_admin' then 'owner'::public.app_role else role end from public.profiles where id = auth.uid() and active = true $$;

-- 3. Only a super admin can touch a super admin account or grant the role. (auth.uid() is null in the SQL editor, so you can always create the first one there.)
create or replace function public.protect_profile_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (old.role::text = 'super_admin' or new.role::text = 'super_admin') and not public.is_super_admin() then
    raise exception 'Only a super admin can change a super admin account.';
  end if;
  if auth.uid() is null or public.current_user_role() = 'owner' then
    return new;
  end if;
  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'Profile id and email cannot be changed here.';
  end if;
  if old.role in ('owner', 'manager') then
    raise exception 'Only an owner can change an owner or manager account.';
  end if;
  if new.role is distinct from old.role and new.role in ('owner', 'manager') then
    raise exception 'Only an owner can grant the owner or manager role.';
  end if;
  return new;
end;
$$;

-- 4. Delivery and driver functions that list roles directly now include super_admin.
-- assign_delivery (from 0042_cities_zones.sql): the role list now also includes super_admin
create or replace function public.assign_delivery(p_order uuid, p_assignee uuid, p_scheduled timestamptz, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_id uuid; v_name text; v_role public.app_role; v_on boolean;
begin
  if not public.has_permission('deliveries.assign') then raise exception 'You do not have permission to assign deliveries.'; end if;
  perform 1 from public.orders where id = p_order for update;
  v_o := (select o from public.orders o where o.id = p_order);
  if v_o.id is null then raise exception 'Order not found.'; end if;
  if v_o.status <> 'ready' then raise exception 'Only a sold order that is ready can be assigned (status is %).', v_o.status; end if;
  if exists (select 1 from public.deliveries where order_id = p_order and status <> 'failed') then raise exception 'This order already has a delivery.'; end if;
  v_name := (select coalesce(nullif(full_name,''), email) from public.profiles where id = p_assignee and active = true and role in ('delivery','manager','owner', 'super_admin'));
  if v_name is null then raise exception 'Choose an active delivery staff member.'; end if;
  v_role := (select role from public.profiles where id = p_assignee);
  v_on := exists (select 1 from public.cities where active);
  if v_on then
    if v_o.city_id is null then raise exception 'Set the city of this order before assigning a driver.'; end if;
    if v_role = 'delivery' and not exists (select 1 from public.driver_cities where profile_id = p_assignee and city_id = v_o.city_id) then
      raise exception 'This driver does not serve the city of this order (%).', coalesce((select name from public.cities where id = v_o.city_id), 'unknown');
    end if;
  end if;
  insert into public.deliveries (order_id, assigned_to, status, scheduled_at, notes)
  values (p_order, p_assignee, 'assigned', p_scheduled, left(nullif(btrim(coalesce(p_notes,'')), ''), 500)) returning id into v_id;
  perform public.write_activity('delivery_assigned', 'delivery', 'Order ' || v_o.order_number || ' assigned to ' || v_name
    || case when v_on and v_role <> 'delivery' then ' (office staff, city rule not applied)' else '' end,
    jsonb_build_object('order_id', p_order, 'delivery_id', v_id, 'city_id', v_o.city_id));
  return v_id;
end;
$$;

-- driver_set_online (from 0035_delivery_live_map.sql): the role list now also includes super_admin
create or replace function public.driver_set_online(p_online boolean, p_vehicle text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.profiles%rowtype; v_status text := case when p_online then 'free' else 'offline' end;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  v_p := (select p from public.profiles p where p.id = auth.uid() and p.active = true and p.role in ('delivery', 'owner', 'manager', 'super_admin'));
  if v_p.id is null then raise exception 'This account cannot be a delivery driver.'; end if;
  insert into public.delivery_agents (profile_id, name, vehicle, status)
  values (v_p.id, coalesce(nullif(btrim(v_p.full_name), ''), v_p.email, 'Driver'), coalesce(nullif(btrim(p_vehicle), ''), 'Motorbike'), v_status)
  on conflict (profile_id) do update set status = v_status, vehicle = coalesce(nullif(btrim(p_vehicle), ''), public.delivery_agents.vehicle);
end $$;

-- notify_managers (from 0038_driver_app.sql): the role list now also includes super_admin
create or replace function public.notify_managers(p_kind text, p_title text, p_body text default null, p_link text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from public.profiles where active = true and role in ('owner', 'manager', 'super_admin') loop
    perform public.notify(r.id, p_kind, p_title, p_body, p_link);
  end loop;
end $$;

-- driver_report_issue (from 0038_driver_app.sql): the role list now also includes super_admin
create or replace function public.driver_report_issue(p_delivery uuid, p_kind text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_no text; v_name text;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and active = true and role in ('delivery', 'owner', 'manager', 'super_admin')) then raise exception 'Not allowed.'; end if;
  if p_kind not in ('customer_unreachable', 'wrong_address', 'vehicle_problem', 'safety', 'other') then raise exception 'Choose a problem type.'; end if;
  insert into public.delivery_issues (delivery_id, driver_id, kind, note) values (p_delivery, auth.uid(), p_kind, left(nullif(btrim(coalesce(p_note, '')), ''), 500));
  v_no := (select o.order_number from public.deliveries d join public.orders o on o.id = d.order_id where d.id = p_delivery);
  v_name := (select coalesce(nullif(full_name, ''), email) from public.profiles where id = auth.uid());
  perform public.notify_managers('delivery_issue', 'Driver reported a problem', coalesce(v_name, 'A driver') || ': ' || replace(p_kind, '_', ' ') || coalesce(' (order ' || v_no || ')', '') || coalesce('. ' || nullif(btrim(coalesce(p_note, '')), ''), ''), '/admin/deliveries');
end $$;

-- driver_update_profile (from 0038_driver_app.sql): the role list now also includes super_admin
create or replace function public.driver_update_profile(p_phone text, p_vehicle text, p_plate text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  v_p := (select p from public.profiles p where p.id = auth.uid() and p.active = true and p.role in ('delivery', 'owner', 'manager', 'super_admin'));
  if v_p.id is null then raise exception 'This account cannot be a delivery driver.'; end if;
  if p_photo is not null and (p_photo !~ '^data:image/(jpeg|png|webp);base64,' or char_length(p_photo) > 400000) then raise exception 'That photo is too large.'; end if;
  insert into public.delivery_agents (profile_id, name, phone, vehicle, plate, photo, status)
  values (v_p.id, coalesce(nullif(btrim(v_p.full_name), ''), v_p.email, 'Driver'), left(nullif(btrim(coalesce(p_phone, '')), ''), 40), coalesce(left(nullif(btrim(p_vehicle), ''), 30), 'Motorbike'),
          left(nullif(btrim(coalesce(p_plate, '')), ''), 20), p_photo, 'offline')
  on conflict (profile_id) do update set phone = left(nullif(btrim(coalesce(p_phone, '')), ''), 40), vehicle = coalesce(left(nullif(btrim(p_vehicle), ''), 30), public.delivery_agents.vehicle),
    plate = left(nullif(btrim(coalesce(p_plate, '')), ''), 20), photo = coalesce(p_photo, public.delivery_agents.photo);
end $$;

-- ops_assign_candidates (from 0042_cities_zones.sql): the role list now also includes super_admin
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
      where p.active = true and p.role in ('delivery', 'manager', 'owner', 'super_admin')
        and (not v_on or p.role <> 'delivery' or exists (select 1 from public.driver_cities dc where dc.profile_id = p.id and dc.city_id = v_city))
    ), '[]'::jsonb) end);
end $$;
