-- 0102: courier orders go through the normal "Assign driver" flow. The driver collects from the supplier as usual; where a customer drop-off would be,
-- the driver's map shows the courier company's office instead, with the customer's full name and phone to register the shipment. ADDITIVE.

-- 1. The drop-off point of a courier order is the courier's office (customer pin is not used).
create or replace function public.delivery_points(p_delivery uuid)
returns table (supplier_name text, supplier_lat double precision, supplier_lng double precision, customer_lat double precision, customer_lng double precision, promised_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(p.supplier_name, s.name), coalesce(p.supplier_lat, s.lat), coalesce(p.supplier_lng, s.lng),
         case when o.delivery_mode = 'courier' then cr.office_lat else coalesce(p.customer_lat, ol.lat) end,
         case when o.delivery_mode = 'courier' then cr.office_lng else coalesce(p.customer_lng, ol.lng) end, p.promised_at
  from public.deliveries d
  join public.orders o on o.id = d.order_id
  left join public.couriers cr on cr.id = o.courier_id
  left join public.delivery_pins p on p.delivery_id = d.id
  left join public.order_locations ol on ol.order_id = o.id
  left join lateral (
    select su.name, sl.lat, sl.lng
    from public.order_items oi join public.products pr on pr.id = oi.product_id join public.suppliers su on su.id = pr.supplier_id
    left join public.supplier_locations sl on sl.supplier_id = su.id
    where oi.order_id = o.id order by (sl.lat is null), oi.id limit 1
  ) s on true
  where d.id = p_delivery
$$;
revoke all on function public.delivery_points(uuid) from public, anon, authenticated;

-- 2. The driver's job list: for a courier order the address is the courier office, and a "courier" block carries the registration details.
create or replace function public.driver_my_jobs() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_agent public.delivery_agents%rowtype;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  v_agent := (select a from public.delivery_agents a where a.profile_id = auth.uid());
  return jsonb_build_object(
    'online', coalesce(v_agent.status, 'offline') <> 'offline', 'vehicle', coalesce(v_agent.vehicle, 'Motorbike'),
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'ref', o.order_number, 'status', d.status, 'customer', o.customer_name, 'phone', o.phone,
        'address', case when o.delivery_mode = 'courier' then coalesce(nullif(btrim(cr.office_address), ''), 'Office address not added yet. Call the courier.') else coalesce(o.delivery_location, '') end,
        'notes', case when o.delivery_mode = 'courier' then null else o.delivery_notes end, 'accepted', pr.accepted_at is not null, 'pickedUp', pr.picked_up_at is not null,
        'fee', coalesce(pr.driver_fee, public._driver_pay_for(d.id)), 'createdAt', d.created_at,
        'items', coalesce((select string_agg(oi.quantity || ' ' || oi.unit || ' ' || oi.product_name, ', ') from public.order_items oi where oi.order_id = o.id), ''),
        'supplier', case when x.supplier_lat is null then null else jsonb_build_object('name', coalesce(x.supplier_name, 'Pickup'), 'lat', x.supplier_lat, 'lng', x.supplier_lng) end,
        'dropoff', case when x.customer_lat is null then null else jsonb_build_object('lat', x.customer_lat, 'lng', x.customer_lng) end,
        'courier', case when o.delivery_mode = 'courier' then jsonb_build_object('name', coalesce(cr.name, 'Courier company'), 'phone', cr.phone, 'office', cr.office_address, 'tracking', o.courier_tracking, 'city', ci.name) else null end
      ) order by d.created_at)
      from public.deliveries d join public.orders o on o.id = d.order_id
      left join public.delivery_progress pr on pr.delivery_id = d.id
      left join public.couriers cr on cr.id = o.courier_id
      left join public.cities ci on ci.id = o.city_id
      cross join lateral public.delivery_points(d.id) x
      where d.assigned_to = auth.uid() and d.status in ('assigned', 'in_transit')
    ), '[]'::jsonb));
end $$;
revoke all on function public.driver_my_jobs() from public, anon;
grant execute on function public.driver_my_jobs() to authenticated;

-- 3. Starting the trip: no customer code is created for a courier order (nobody receives it from the driver).
create or replace function public.driver_start(p_delivery uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if not exists (select 1 from public.delivery_progress where delivery_id = p_delivery and picked_up_at is not null)
     or not exists (select 1 from public.deliveries where id = p_delivery and assigned_to = auth.uid() and status = 'assigned') then
    raise exception 'Mark the order as picked up first.';
  end if;
  perform public.update_delivery(p_delivery, 'in_transit', null);
  if not exists (select 1 from public.deliveries d join public.orders o on o.id = d.order_id where d.id = p_delivery and o.delivery_mode = 'courier') then
    perform public._ensure_order_code((select order_id from public.deliveries where id = p_delivery));
  end if;
end $$;
revoke all on function public.driver_start(uuid) from public, anon;
grant execute on function public.driver_start(uuid) to authenticated;

-- 4. Picked up from the supplier -> the courier order shows "Ready to hand over" in the office list.
create or replace function public._trg_courier_collected() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    update public.orders o set courier_status = 'collected'
    from public.deliveries d where d.id = new.delivery_id and o.id = d.order_id and o.delivery_mode = 'courier' and coalesce(o.courier_status, 'to_hand_over') = 'to_hand_over';
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists delivery_progress_courier_collected on public.delivery_progress;
create trigger delivery_progress_courier_collected after insert or update of picked_up_at on public.delivery_progress
  for each row when (new.picked_up_at is not null) execute function public._trg_courier_collected();

-- 5. The driver left the goods at the courier office: the delivery is done for the driver (pay counts), and the order is now with the courier, not completed.
create or replace function public.driver_courier_drop(p_delivery uuid, p_tracking text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_o public.orders%rowtype; v_pay numeric;
begin
  if auth.uid() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  perform 1 from public.deliveries where id = p_delivery for update;
  v_d := (select d from public.deliveries d where d.id = p_delivery and d.assigned_to = auth.uid() and d.status = 'in_transit');
  if v_d.id is null then raise exception 'Start the trip first.'; end if;
  v_o := (select o from public.orders o where o.id = v_d.order_id and o.delivery_mode = 'courier');
  if v_o.id is null then raise exception 'This is not a courier order.'; end if;
  if coalesce(v_o.amount_paid, 0) < v_o.total_amount then raise exception 'The order is not fully paid.'; end if;
  update public.deliveries set status = 'delivered', delivered_at = now(), notes = coalesce(notes, 'Left at the courier office') where id = p_delivery;
  update public.order_fulfilments set status = 'delivered', delivered_at = now(), updated_at = now() where delivery_id = p_delivery and status <> 'cancelled';
  update public.delivery_stops set status = 'done', done_at = coalesce(done_at, now()) where delivery_id = p_delivery and status = 'pending';
  update public.orders set courier_status = 'handed_over', courier_handed_at = coalesce(courier_handed_at, now()), status = 'dispatched',
    courier_tracking = coalesce(nullif(btrim(coalesce(p_tracking, '')), ''), courier_tracking) where id = v_o.id;
  if not exists (select 1 from public.delivery_progress where delivery_id = p_delivery and driver_fee is not null) then
    v_pay := public._driver_pay_for(p_delivery);
    if v_pay is not null then
      insert into public.delivery_progress (delivery_id, driver_fee) values (p_delivery, v_pay)
      on conflict (delivery_id) do update set driver_fee = excluded.driver_fee, updated_at = now() where public.delivery_progress.driver_fee is null;
    end if;
  end if;
  perform public.write_activity('courier_handed_over', 'delivery', 'Driver left order ' || v_o.order_number || ' at the courier office', jsonb_build_object('order_id', v_o.id, 'delivery_id', p_delivery));
end $$;
revoke all on function public.driver_courier_drop(uuid, text) from public, anon;
grant execute on function public.driver_courier_drop(uuid, text) to authenticated;

-- 6. Staff list shows the driver given through Assign driver (falls back to the older direct assignment).
create or replace function public.ops_courier_orders() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select o.id, o.order_number, o.customer_name, o.phone, o.delivery_location as address, c.name as city, o.total_amount, o.amount_paid, o.status,
           o.courier_id, cr.name as courier_name, cr.office_address as courier_office, o.courier_tracking as tracking, o.courier_status, o.courier_note as note, o.courier_handed_at, o.created_at,
           coalesce(dd.assigned_to, o.courier_driver) as driver_id, coalesce(nullif(btrim(dp.full_name), ''), dp.email) as driver_name,
           (coalesce(o.amount_paid, 0) >= o.total_amount and o.total_amount > 0) as paid,
           coalesce((select jsonb_agg(jsonb_build_object('supplier', g.supplier, 'location', g.location, 'lat', g.lat, 'lng', g.lng, 'items', g.items) order by g.supplier)
             from (select coalesce(sp.name, 'TradeLink stock') as supplier, sp.location as location, sl.lat as lat, sl.lng as lng,
                          jsonb_agg(jsonb_build_object('name', oi.product_name, 'qty', oi.quantity, 'unit', oi.unit) order by oi.product_name) as items
                   from public.order_items oi left join public.products pr on pr.id = oi.product_id left join public.suppliers sp on sp.id = pr.supplier_id left join public.supplier_locations sl on sl.supplier_id = sp.id
                   where oi.order_id = o.id group by sp.name, sp.location, sl.lat, sl.lng) g), '[]'::jsonb) as pickups
    from public.orders o left join public.cities c on c.id = o.city_id left join public.couriers cr on cr.id = o.courier_id
    left join lateral (select d.assigned_to from public.deliveries d where d.order_id = o.id and d.status <> 'failed' order by d.created_at desc limit 1) dd on true
    left join public.profiles dp on dp.id = coalesce(dd.assigned_to, o.courier_driver)
    where o.delivery_mode = 'courier' and o.status <> 'cancelled'
    order by o.created_at desc limit 300
  ) x), '[]'::jsonb);
end $$;
revoke all on function public.ops_courier_orders() from public, anon;
grant execute on function public.ops_courier_orders() to authenticated;

-- 7. A courier order's driver goes to the courier office, so the customer's city is not a driver rule for it.
create or replace function public.ops_assign_candidates(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_on boolean; v_city uuid; v_zone uuid; v_cname text; v_zname text;
begin
  if auth.uid() is null or not public.has_permission('deliveries.assign') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if not exists (select 1 from public.orders where id = p_order) then raise exception 'Order not found.'; end if;
  v_on := exists (select 1 from public.cities where active) and not exists (select 1 from public.orders where id = p_order and delivery_mode = 'courier');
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
  v_on := exists (select 1 from public.cities where active) and v_o.delivery_mode is distinct from 'courier';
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
