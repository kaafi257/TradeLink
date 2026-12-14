-- 0101: our own driver carries courier orders. Staff assign a driver once the goods and payment are confirmed; the driver sees the supplier to
-- collect from, then the courier company's office to drop at, plus the customer's full name and phone to register the shipment. ADDITIVE.

alter table public.couriers add column if not exists office_address text check (office_address is null or char_length(office_address) <= 300);
alter table public.couriers add column if not exists office_lat double precision;
alter table public.couriers add column if not exists office_lng double precision;
alter table public.orders add column if not exists courier_driver uuid references public.profiles(id);
alter table public.orders add column if not exists courier_driver_at timestamptz;
create index if not exists orders_courier_driver_idx on public.orders (courier_driver) where courier_driver is not null;

create or replace function public.ops_couriers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'note', c.note, 'active', c.active, 'cityIds', to_jsonb(c.city_ids),
    'office', c.office_address, 'officeLat', c.office_lat, 'officeLng', c.office_lng) order by c.active desc, c.name) from public.couriers c), '[]'::jsonb);
end $$;

drop function if exists public.ops_courier_save(uuid, text, text, text, boolean, uuid[]);
create or replace function public.ops_courier_save(p_id uuid, p_name text, p_phone text, p_note text, p_active boolean default true, p_cities uuid[] default null,
  p_office text default null, p_office_lat double precision default null, p_office_lng double precision default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_cities uuid[] := coalesce(p_cities, '{}');
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Only the owner or a manager can change this.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the courier company name.'; end if;
  if (p_office_lat is not null and (p_office_lat < -90 or p_office_lat > 90)) or (p_office_lng is not null and (p_office_lng < -180 or p_office_lng > 180)) then raise exception 'That map position is not valid.'; end if;
  if v_id is null then
    insert into public.couriers (name, phone, note, active, city_ids, office_address, office_lat, office_lng)
    values (btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_active, true), v_cities, nullif(btrim(coalesce(p_office, '')), ''), p_office_lat, p_office_lng) returning id into v_id;
  else
    update public.couriers set name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''), active = coalesce(p_active, true),
      city_ids = case when p_cities is null then city_ids else v_cities end,
      office_address = case when p_office is null then office_address else nullif(btrim(p_office), '') end,
      office_lat = case when p_office is null then office_lat else p_office_lat end,
      office_lng = case when p_office is null then office_lng else p_office_lng end
    where id = v_id;
  end if;
  return v_id;
end $$;

-- Staff list: now with the assigned driver and the courier's office.
create or replace function public.ops_courier_orders() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select o.id, o.order_number, o.customer_name, o.phone, o.delivery_location as address, c.name as city, o.total_amount, o.amount_paid, o.status,
           o.courier_id, cr.name as courier_name, cr.office_address as courier_office, o.courier_tracking as tracking, o.courier_status, o.courier_note as note, o.courier_handed_at, o.created_at,
           o.courier_driver as driver_id, coalesce(nullif(btrim(dp.full_name), ''), dp.email) as driver_name,
           (coalesce(o.amount_paid, 0) >= o.total_amount and o.total_amount > 0) as paid,
           coalesce((select jsonb_agg(jsonb_build_object('supplier', g.supplier, 'location', g.location, 'lat', g.lat, 'lng', g.lng, 'items', g.items) order by g.supplier)
             from (select coalesce(sp.name, 'TradeLink stock') as supplier, sp.location as location, sl.lat as lat, sl.lng as lng,
                          jsonb_agg(jsonb_build_object('name', oi.product_name, 'qty', oi.quantity, 'unit', oi.unit) order by oi.product_name) as items
                   from public.order_items oi left join public.products pr on pr.id = oi.product_id left join public.suppliers sp on sp.id = pr.supplier_id left join public.supplier_locations sl on sl.supplier_id = sp.id
                   where oi.order_id = o.id group by sp.name, sp.location, sl.lat, sl.lng) g), '[]'::jsonb) as pickups
    from public.orders o left join public.cities c on c.id = o.city_id left join public.couriers cr on cr.id = o.courier_id left join public.profiles dp on dp.id = o.courier_driver
    where o.delivery_mode = 'courier' and o.status <> 'cancelled'
    order by o.created_at desc limit 300
  ) x), '[]'::jsonb);
end $$;

-- Who can carry it: active drivers (and the owner or managers), with how many courier runs each already has.
create or replace function public.ops_courier_drivers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.email), 'role', p.role,
      'runs', (select count(*) from public.orders o where o.courier_driver = p.id and o.delivery_mode = 'courier' and o.courier_status in ('to_hand_over', 'collected') and o.status <> 'cancelled'))
    order by (p.role::text <> 'delivery'), coalesce(nullif(btrim(p.full_name), ''), p.email))
    from public.profiles p where p.active = true and p.role::text in ('delivery', 'manager', 'owner')), '[]'::jsonb);
end $$;

-- Assign (or change, or clear with null) the driver. Only after payment is confirmed, and once a courier company is chosen so the driver has an office to go to.
create or replace function public.ops_courier_assign(p_order uuid, p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype;
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  v_o := (select o from public.orders o where o.id = p_order and o.delivery_mode = 'courier');
  if v_o.id is null then raise exception 'This is not a courier order.'; end if;
  if p_driver is not null then
    if coalesce(v_o.amount_paid, 0) < v_o.total_amount or v_o.total_amount <= 0 then raise exception 'Verify the full payment before assigning a driver.'; end if;
    if v_o.courier_id is null then raise exception 'Choose the courier company first, so the driver knows which office to go to.'; end if;
    if v_o.courier_status in ('handed_over', 'in_transit', 'delivered') then raise exception 'This order is already with the courier.'; end if;
    if not exists (select 1 from public.profiles p where p.id = p_driver and p.active = true and p.role::text in ('delivery', 'manager', 'owner')) then raise exception 'Choose an active driver.'; end if;
  end if;
  update public.orders set courier_driver = p_driver, courier_driver_at = case when p_driver is null then null else now() end where id = p_order;
  perform public.write_activity('courier_driver', 'deliveries', case when p_driver is null then 'Courier run unassigned for ' else 'Driver assigned to courier order ' end || v_o.order_number, jsonb_build_object('order', v_o.order_number, 'driver', p_driver));
end $$;

-- The driver's side: only their own courier runs, with the supplier, the courier office, and the customer's full name and phone.
create or replace function public.driver_courier_jobs() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.assigned_at) from (
    select o.id, o.order_number as ref, o.customer_name as customer, o.phone, ci.name as city, coalesce(o.courier_status, 'to_hand_over') as step, o.courier_tracking as tracking,
           o.courier_driver_at as assigned_at, o.total_amount,
           jsonb_build_object('name', cr.name, 'phone', cr.phone, 'office', cr.office_address, 'lat', cr.office_lat, 'lng', cr.office_lng) as courier,
           coalesce((select jsonb_agg(jsonb_build_object('supplier', g.supplier, 'location', g.location, 'lat', g.lat, 'lng', g.lng, 'items', g.items) order by g.supplier)
             from (select coalesce(sp.name, 'TradeLink stock') as supplier, sp.location as location, sl.lat as lat, sl.lng as lng,
                          jsonb_agg(jsonb_build_object('name', oi.product_name, 'qty', oi.quantity, 'unit', oi.unit) order by oi.product_name) as items
                   from public.order_items oi left join public.products pr on pr.id = oi.product_id left join public.suppliers sp on sp.id = pr.supplier_id left join public.supplier_locations sl on sl.supplier_id = sp.id
                   where oi.order_id = o.id group by sp.name, sp.location, sl.lat, sl.lng) g), '[]'::jsonb) as pickups
    from public.orders o left join public.couriers cr on cr.id = o.courier_id left join public.cities ci on ci.id = o.city_id
    where o.courier_driver = auth.uid() and o.delivery_mode = 'courier' and o.status <> 'cancelled' and coalesce(o.courier_status, 'to_hand_over') in ('to_hand_over', 'collected')
  ) x), '[]'::jsonb);
end $$;

-- step 'collected' = picked up from the supplier; step 'dropped' = left at the courier office (the order is then with the courier).
create or replace function public.driver_courier_step(p_order uuid, p_step text, p_tracking text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype;
begin
  if auth.uid() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  v_o := (select o from public.orders o where o.id = p_order and o.courier_driver = auth.uid() and o.delivery_mode = 'courier');
  if v_o.id is null then raise exception 'This courier run is not assigned to you.'; end if;
  if p_step = 'collected' then
    if coalesce(v_o.courier_status, 'to_hand_over') <> 'to_hand_over' then raise exception 'Already collected.'; end if;
    update public.orders set courier_status = 'collected' where id = p_order;
  elsif p_step = 'dropped' then
    if v_o.courier_status <> 'collected' then raise exception 'Collect the goods from the supplier first.'; end if;
    if coalesce(v_o.amount_paid, 0) < v_o.total_amount then raise exception 'The order is not fully paid.'; end if;
    update public.orders set courier_status = 'handed_over', courier_handed_at = coalesce(courier_handed_at, now()), status = 'dispatched',
      courier_tracking = coalesce(nullif(btrim(coalesce(p_tracking, '')), ''), courier_tracking) where id = p_order;
  else raise exception 'Unknown step.'; end if;
  perform public.write_activity('courier_run', 'deliveries', 'Driver ' || p_step || ' courier order ' || v_o.order_number, jsonb_build_object('order', v_o.order_number, 'step', p_step));
end $$;

revoke all on function public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean, uuid[], text, double precision, double precision), public.ops_courier_orders(),
  public.ops_courier_drivers(), public.ops_courier_assign(uuid, uuid), public.driver_courier_jobs(), public.driver_courier_step(uuid, text, text) from public, anon;
grant execute on function public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean, uuid[], text, double precision, double precision), public.ops_courier_orders(),
  public.ops_courier_drivers(), public.ops_courier_assign(uuid, uuid), public.driver_courier_jobs(), public.driver_courier_step(uuid, text, text) to authenticated;
