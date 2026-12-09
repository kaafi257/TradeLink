-- TradeLink: multi-supplier delivery management (phase 1, database).
-- One customer order can have several suppliers. Each supplier has its own fulfilment (with packages and QR labels),
-- a delivery (one driver job) can have several pickup stops, an order can be split across several drivers, and every
-- customer drop has its own OTP when an order is split. ADDITIVE and re-runnable: existing orders, deliveries, codes and
-- permissions keep working, and single-supplier orders behave exactly as before.
-- Supabase SQL Editor: paste the whole file and press Run (after 0069, 0070 and 0071).
-- Decisions: the admin chooses one driver or several per order; extra pickups cost a flat fee per additional supplier
-- (checkout_settings.extra_pickup_fee, 0 = off); one OTP per drop; package labels are shown on screen.

-- ---------------------------------------------------------------------------------------------------------------------
-- 0. Safety guard
-- ---------------------------------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.driver_scan_pickup(text)') is null or to_regprocedure('public._deliver(uuid,text)') is null
     or to_regprocedure('public.driver_complete(uuid,text,text)') is null or to_regprocedure('public.ops_reissue_otp(uuid)') is null
     or to_regprocedure('public._delivery_fee(jsonb,uuid,uuid,double precision,double precision,numeric)') is null then
    raise exception 'Stopped: run migrations up to 0071 first. Nothing was changed.';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Tables. Nobody reads or writes them directly: everything goes through the functions below.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.supplier_warehouses add column if not exists lat double precision check (lat is null or lat between -90 and 90);
alter table public.supplier_warehouses add column if not exists lng double precision check (lng is null or lng between -180 and 180);
alter table public.checkout_settings add column if not exists extra_pickup_fee numeric(14,2) not null default 0 check (extra_pickup_fee >= 0);

-- One row per order and supplier: that supplier's part of the order.
create table if not exists public.order_fulfilments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id),
  pickup_warehouse_id uuid references public.supplier_warehouses(id) on delete set null,
  delivery_id uuid references public.deliveries(id) on delete set null,
  status text not null default 'preparing' check (status in ('preparing', 'ready', 'picked_up', 'delivered', 'cancelled')),
  ready_at timestamptz, ready_note text check (ready_note is null or char_length(ready_note) <= 200),
  picked_up_at timestamptz, delivered_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (order_id, supplier_id)
);
create index if not exists order_fulfilments_order_idx on public.order_fulfilments(order_id);
create index if not exists order_fulfilments_delivery_idx on public.order_fulfilments(delivery_id);
create index if not exists order_fulfilments_supplier_idx on public.order_fulfilments(supplier_id, status);

-- The boxes of one fulfilment. Every package has its own QR label (the 8-character code is what the QR holds).
create table if not exists public.fulfilment_packages (
  id uuid primary key default gen_random_uuid(),
  fulfilment_id uuid not null references public.order_fulfilments(id) on delete cascade,
  idx integer not null check (idx >= 1),
  code text not null unique,
  picked_up_at timestamptz, picked_up_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (fulfilment_id, idx)
);

-- The ordered stops of one driver job: pickups, then the customer drop.
create table if not exists public.delivery_stops (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  seq integer not null check (seq >= 1),
  kind text not null check (kind in ('pickup', 'dropoff')),
  fulfilment_id uuid references public.order_fulfilments(id) on delete set null,
  label text not null default '' check (char_length(label) <= 160),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  status text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  done_at timestamptz,
  unique (delivery_id, seq)
);

-- One OTP per customer drop. Only used when an order is split across several drivers; single deliveries keep order_codes.
create table if not exists public.delivery_codes (
  delivery_id uuid primary key references public.deliveries(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{6}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  attempts integer not null default 0, lockouts integer not null default 0,
  locked_until timestamptz, verified_at timestamptz, reissued_at timestamptz
);

alter table public.order_fulfilments enable row level security;
alter table public.fulfilment_packages enable row level security;
alter table public.delivery_stops enable row level security;
alter table public.delivery_codes enable row level security;
revoke all on public.order_fulfilments, public.fulfilment_packages, public.delivery_stops, public.delivery_codes from anon, authenticated, public;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Internal helpers (not callable from the app)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._ful_point(p_f uuid) returns table (name text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as $$
  select s.name, coalesce(w.lat, sl.lat), coalesce(w.lng, sl.lng)
  from public.order_fulfilments f join public.suppliers s on s.id = f.supplier_id
  left join public.supplier_warehouses w on w.id = f.pickup_warehouse_id
  left join public.supplier_locations sl on sl.supplier_id = s.id
  where f.id = p_f
$$;

-- Every supplier of an order gets its fulfilment the moment the order line exists.
create or replace function public._ensure_fulfilments(p_order uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.order_fulfilments (order_id, supplier_id)
  select distinct oi.order_id, pr.supplier_id from public.order_items oi join public.products pr on pr.id = oi.product_id
  where oi.order_id = p_order and pr.supplier_id is not null
  on conflict (order_id, supplier_id) do nothing
$$;
create or replace function public._order_items_fulfilment_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public._ensure_fulfilments(new.order_id); return new; end $$;
drop trigger if exists order_items_fulfilment on public.order_items;
create trigger order_items_fulfilment after insert on public.order_items for each row execute function public._order_items_fulfilment_trg();

-- Every fulfilment on a delivery has at least one package (one QR label), so the supplier can show a QR as soon as a driver is assigned.
create or replace function public._ensure_package(p_f uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if exists (select 1 from public.fulfilment_packages where fulfilment_id = p_f) then return; end if;
  loop
    v_code := public._pickup_code();
    exit when not exists (select 1 from public.fulfilment_packages where code = v_code) and not exists (select 1 from public.delivery_pickup_codes where code = v_code);
  end loop;
  insert into public.fulfilment_packages (fulfilment_id, idx, code) values (p_f, 1, v_code) on conflict do nothing;
end $$;

-- Builds the stop list of a delivery: pickups in nearest-first order (starting from the driver's last position when known), then the drop.
create or replace function public._make_stops(p_delivery uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_o uuid; v_lat double precision; v_lng double precision; r record; v_best uuid; v_bd numeric; v_bl double precision; v_bg double precision; d numeric; v_seq integer; v_name text;
begin
  v_o := (select order_id from public.deliveries where id = p_delivery);
  if v_o is null then return; end if;
  delete from public.delivery_stops where delivery_id = p_delivery and status = 'pending';
  select l.lat, l.lng into v_lat, v_lng from public.deliveries dd join public.delivery_agents a on a.profile_id = dd.assigned_to
    join public.delivery_live_location l on l.agent_id = a.id where dd.id = p_delivery;
  v_seq := coalesce((select max(seq) from public.delivery_stops where delivery_id = p_delivery), 0);
  loop
    v_best := null; v_bd := null;
    for r in select f.id as fid, p.lat as plat, p.lng as plng from public.order_fulfilments f cross join lateral public._ful_point(f.id) p
             where f.delivery_id = p_delivery and f.status <> 'cancelled'
               and not exists (select 1 from public.delivery_stops st where st.delivery_id = p_delivery and st.fulfilment_id = f.id)
             order by f.created_at, f.id loop
      d := case when r.plat is null then 1000000 when v_lat is null then 0 else public._km(v_lat, v_lng, r.plat, r.plng) end;
      if v_bd is null or d < v_bd then v_bd := d; v_best := r.fid; v_bl := r.plat; v_bg := r.plng; end if;
    end loop;
    exit when v_best is null;
    v_seq := v_seq + 1;
    v_name := (select p.name from public._ful_point(v_best) p);
    insert into public.delivery_stops (delivery_id, seq, kind, fulfilment_id, label, lat, lng, status)
    values (p_delivery, v_seq, 'pickup', v_best, coalesce(v_name, 'Pickup'), v_bl, v_bg,
            case when exists (select 1 from public.order_fulfilments where id = v_best and status in ('picked_up', 'delivered')) then 'done' else 'pending' end);
    if v_bl is not null then v_lat := v_bl; v_lng := v_bg; end if;
  end loop;
  if not exists (select 1 from public.delivery_stops where delivery_id = p_delivery and kind = 'dropoff') then
    insert into public.delivery_stops (delivery_id, seq, kind, label, lat, lng)
    select p_delivery, v_seq + 1, 'dropoff', left(coalesce(o.customer_name, 'Customer'), 160), ol.lat, ol.lng
    from public.orders o left join public.order_locations ol on ol.order_id = o.id where o.id = v_o;
  else
    update public.delivery_stops set seq = seq + 1000 where delivery_id = p_delivery and kind = 'dropoff';
    update public.delivery_stops set seq = v_seq + 1 where delivery_id = p_delivery and kind = 'dropoff';
  end if;
end $$;

-- A delivery is "ready" for the existing screens when all its suppliers' parts are ready.
create or replace function public._sync_delivery_ready(p_delivery uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_all boolean;
begin
  v_all := exists (select 1 from public.order_fulfilments where delivery_id = p_delivery and status <> 'cancelled')
           and not exists (select 1 from public.order_fulfilments where delivery_id = p_delivery and status = 'preparing');
  insert into public.delivery_progress (delivery_id, ready_at) values (p_delivery, case when v_all then now() end)
  on conflict (delivery_id) do update set ready_at = case when v_all then coalesce(public.delivery_progress.ready_at, now()) else null end, updated_at = now()
  where public.delivery_progress.picked_up_at is null;
end $$;

-- A delivery made the usual way (assign one driver) picks up all the order's open fulfilments.
create or replace function public._deliveries_fulfilment_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tl.split', true), '') = '1' then return new; end if;
  perform public._ensure_fulfilments(new.order_id);
  update public.order_fulfilments set delivery_id = new.id, updated_at = now()
   where order_id = new.order_id and status not in ('delivered', 'cancelled')
     and (delivery_id is null or delivery_id in (select id from public.deliveries where order_id = new.order_id and status = 'failed'));
  perform public._ensure_package(f.id) from public.order_fulfilments f where f.delivery_id = new.id and f.status not in ('delivered', 'cancelled');
  perform public._make_stops(new.id);
  perform public._sync_delivery_ready(new.id);
  return new;
end $$;
drop trigger if exists deliveries_fulfilment on public.deliveries;
create trigger deliveries_fulfilment after insert on public.deliveries for each row execute function public._deliveries_fulfilment_trg();

-- A failed delivery sends its goods back to "waiting for a driver", so the order can be assigned again.
create or replace function public._deliveries_failed_fulfilment_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'failed' and old.status is distinct from 'failed' then
    update public.fulfilment_packages set picked_up_at = null, picked_up_by = null
     where fulfilment_id in (select id from public.order_fulfilments where delivery_id = new.id and status in ('picked_up', 'ready', 'preparing'));
    update public.order_fulfilments set delivery_id = null, picked_up_at = null, status = case when ready_at is not null then 'ready' else 'preparing' end, updated_at = now()
     where delivery_id = new.id and status in ('picked_up', 'ready', 'preparing');
    update public.delivery_stops set status = 'skipped' where delivery_id = new.id and status = 'pending';
  end if;
  return new;
end $$;
drop trigger if exists deliveries_failed_fulfilment on public.deliveries;
create trigger deliveries_failed_fulfilment after update of status on public.deliveries for each row execute function public._deliveries_failed_fulfilment_trg();

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Backfill: every existing order gets its fulfilments, packages (reusing the printed QR code) and stops
-- ---------------------------------------------------------------------------------------------------------------------
insert into public.order_fulfilments (order_id, supplier_id)
select distinct oi.order_id, pr.supplier_id from public.order_items oi join public.products pr on pr.id = oi.product_id where pr.supplier_id is not null
on conflict (order_id, supplier_id) do nothing;

update public.order_fulfilments f set
  delivery_id = x.did,
  status = case when x.dstatus = 'delivered' then 'delivered' when x.picked is not null then 'picked_up' when x.ready is not null then 'ready' else f.status end,
  ready_at = coalesce(f.ready_at, x.ready), picked_up_at = coalesce(f.picked_up_at, x.picked),
  delivered_at = case when x.dstatus = 'delivered' then coalesce(f.delivered_at, x.dat) else f.delivered_at end
from (
  select distinct on (d.order_id) d.order_id, d.id as did, d.status as dstatus, d.delivered_at as dat, pr.ready_at as ready, pr.picked_up_at as picked
  from public.deliveries d left join public.delivery_progress pr on pr.delivery_id = d.id
  where d.status <> 'failed' order by d.order_id, d.created_at desc
) x
where f.order_id = x.order_id and f.delivery_id is null;

insert into public.fulfilment_packages (fulfilment_id, idx, code, picked_up_at)
select f.id, 1, c.code, case when f.status in ('picked_up', 'delivered') then coalesce(f.picked_up_at, now()) end
from public.order_fulfilments f join public.delivery_pickup_codes c on c.delivery_id = f.delivery_id
where f.status <> 'cancelled' and not exists (select 1 from public.fulfilment_packages p where p.fulfilment_id = f.id)
  and (select count(*) from public.order_fulfilments f2 where f2.delivery_id = f.delivery_id) = 1
on conflict do nothing;

select public._ensure_package(f.id) from public.order_fulfilments f join public.deliveries d on d.id = f.delivery_id
 where d.status in ('pending', 'assigned', 'in_transit') and f.status in ('preparing', 'ready');

do $$
declare r record;
begin
  for r in select d.id from public.deliveries d where d.status in ('pending', 'assigned', 'in_transit') and not exists (select 1 from public.delivery_stops s where s.delivery_id = d.id) loop
    perform public._make_stops(r.id);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Admin: split an order across drivers (or give it all to one), with the suppliers each driver collects from
--    p_plan = [{"driver": "<profile id>", "suppliers": ["<supplier id>", ...], "scheduled": "<timestamp or null>"}, ...]
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.ops_order_fulfilments(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'order', (select jsonb_build_object('id', o.id, 'ref', o.order_number, 'status', o.status, 'cityId', o.city_id) from public.orders o where o.id = p_order),
    'fulfilments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'supplierId', f.supplier_id, 'supplier', s.name, 'status', f.status, 'readyAt', f.ready_at, 'pickedUpAt', f.picked_up_at,
        'deliveryId', f.delivery_id, 'driver', (select coalesce(nullif(btrim(p.full_name), ''), p.email) from public.deliveries d join public.profiles p on p.id = d.assigned_to where d.id = f.delivery_id),
        'hasPin', exists (select 1 from public._ful_point(f.id) x where x.lat is not null),
        'items', coalesce((select string_agg(oi.quantity || ' ' || oi.unit || ' ' || oi.product_name, ', ' order by oi.id) from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = f.order_id and pr.supplier_id = f.supplier_id), ''),
        'packages', (select count(*) from public.fulfilment_packages x where x.fulfilment_id = f.id),
        'packagesPicked', (select count(*) from public.fulfilment_packages x where x.fulfilment_id = f.id and x.picked_up_at is not null)
      ) order by s.name)
      from public.order_fulfilments f join public.suppliers s on s.id = f.supplier_id where f.order_id = p_order and f.status <> 'cancelled'
    ), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'status', d.status, 'driverId', d.assigned_to) order by d.created_at) from public.deliveries d where d.order_id = p_order and d.status <> 'failed'), '[]'::jsonb)
  );
end $$;

create or replace function public.ops_split_assign(p_order uuid, p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_o public.orders%rowtype; v_item jsonb; v_driver uuid; v_sched timestamptz; v_ids uuid[] := '{}'; v_sup uuid[]; v_seen uuid[] := '{}'; v_id uuid; v_name text; v_role public.app_role; v_on boolean; s uuid; v_multi boolean;
begin
  if auth.uid() is null or not public.has_permission('deliveries.assign') then raise exception 'You do not have permission to assign deliveries.'; end if;
  if jsonb_typeof(coalesce(p_plan, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_plan) not between 1 and 10 then raise exception 'Choose at least one driver.'; end if;
  perform 1 from public.orders where id = p_order for update;
  v_o := (select o from public.orders o where o.id = p_order);
  if v_o.id is null then raise exception 'Order not found.'; end if;
  if v_o.status <> 'ready' then raise exception 'Only a sold order that is ready can be assigned (status is %).', v_o.status; end if;
  if exists (select 1 from public.deliveries where order_id = p_order and status <> 'failed') then raise exception 'This order already has a delivery.'; end if;
  perform public._ensure_fulfilments(p_order);
  if not exists (select 1 from public.order_fulfilments where order_id = p_order and status <> 'cancelled') then raise exception 'This order has no supplier items to split. Assign one driver the usual way.'; end if;
  v_multi := jsonb_array_length(p_plan) > 1;
  v_on := exists (select 1 from public.cities where active);
  perform set_config('tl.split', '1', true);
  for v_item in select value from jsonb_array_elements(p_plan) loop
    v_driver := nullif(v_item->>'driver', '')::uuid;
    v_sched := nullif(v_item->>'scheduled', '')::timestamptz;
    v_name := (select coalesce(nullif(full_name, ''), email) from public.profiles where id = v_driver and active = true and role in ('delivery', 'manager', 'owner', 'super_admin'));
    if v_name is null then raise exception 'Choose an active delivery staff member for every driver.'; end if;
    v_role := (select role from public.profiles where id = v_driver);
    if v_on and v_role = 'delivery' then
      if v_o.city_id is null then raise exception 'Set the city of this order before assigning a driver.'; end if;
      if not exists (select 1 from public.driver_cities where profile_id = v_driver and city_id = v_o.city_id) then
        raise exception '% does not serve the city of this order.', v_name;
      end if;
    end if;
    v_sup := array(select x::uuid from jsonb_array_elements_text(coalesce(v_item->'suppliers', '[]'::jsonb)) x);
    if coalesce(array_length(v_sup, 1), 0) = 0 then raise exception 'Every driver needs at least one supplier to collect from.'; end if;
    foreach s in array v_sup loop
      if s = any(v_seen) then raise exception 'A supplier can only go with one driver.'; end if;
      if not exists (select 1 from public.order_fulfilments where order_id = p_order and supplier_id = s and status <> 'cancelled') then raise exception 'That supplier is not part of this order.'; end if;
      v_seen := v_seen || s;
    end loop;
    insert into public.deliveries (order_id, assigned_to, status, scheduled_at, notes)
    values (p_order, v_driver, 'assigned', v_sched, null) returning id into v_id;
    update public.order_fulfilments set delivery_id = v_id, updated_at = now() where order_id = p_order and supplier_id = any(v_sup) and status <> 'cancelled';
    perform public._ensure_package(f.id) from public.order_fulfilments f where f.delivery_id = v_id and f.status <> 'cancelled';
    perform public._make_stops(v_id);
    perform public._sync_delivery_ready(v_id);
    if v_multi then insert into public.delivery_codes (delivery_id, code) values (v_id, public._new_code()); end if;
    v_ids := v_ids || v_id;
  end loop;
  if exists (select 1 from public.order_fulfilments where order_id = p_order and status <> 'cancelled' and not (supplier_id = any(v_seen))) then
    raise exception 'Give every supplier to a driver.';
  end if;
  perform public.write_activity('delivery_split_assigned', 'delivery', 'Order ' || v_o.order_number || ' assigned to ' || jsonb_array_length(p_plan) || ' driver(s)',
    jsonb_build_object('order_id', p_order, 'delivery_ids', to_jsonb(v_ids)));
  return to_jsonb(v_ids);
end $$;

-- Stops of every open delivery (live map) and of one delivery (driver or office).
create or replace function public.ops_live_stops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('deliveryId', d.id, 'ref', o.order_number,
      'stops', (select jsonb_agg(jsonb_build_object('seq', s.seq, 'kind', s.kind, 'label', s.label, 'lat', s.lat, 'lng', s.lng, 'status', s.status) order by s.seq) from public.delivery_stops s where s.delivery_id = d.id))
      order by d.created_at)
    from public.deliveries d join public.orders o on o.id = d.order_id
    where d.status in ('pending', 'assigned', 'in_transit') and exists (select 1 from public.delivery_stops s where s.delivery_id = d.id)
  ), '[]'::jsonb);
end $$;

create or replace function public.delivery_stop_list(p_delivery uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if not (public.ops_can_manage() or exists (select 1 from public.deliveries where id = p_delivery and assigned_to = auth.uid())) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('seq', s.seq, 'kind', s.kind, 'label', s.label, 'lat', s.lat, 'lng', s.lng, 'status', s.status,
      'packages', case when s.fulfilment_id is null then null else (select count(*) from public.fulfilment_packages x where x.fulfilment_id = s.fulfilment_id) end,
      'packagesPicked', case when s.fulfilment_id is null then null else (select count(*) from public.fulfilment_packages x where x.fulfilment_id = s.fulfilment_id and x.picked_up_at is not null) end,
      'ready', case when s.fulfilment_id is null then null else exists (select 1 from public.order_fulfilments f where f.id = s.fulfilment_id and f.status in ('ready', 'picked_up', 'delivered')) end)
      order by s.seq)
    from public.delivery_stops s where s.delivery_id = p_delivery and s.status <> 'skipped'
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Supplier: my fulfilments, set packages and ready, choose the pickup place
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.supplier_fulfilments() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_sup uuid := public.my_supplier_id();
begin
  if auth.uid() is null or v_sup is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id, 'ref', o.order_number, 'status', f.status, 'createdAt', f.created_at, 'readyAt', f.ready_at, 'readyNote', f.ready_note,
      'driver', (select coalesce(nullif(btrim(p.full_name), ''), 'A driver') from public.profiles p where p.id = d.assigned_to),
      'assigned', d.id is not null,
      'shop', (select s.name from public.suppliers s where s.id = v_sup),
      'pickupId', f.pickup_warehouse_id,
      'packages', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'n', x.idx, 'code', x.code, 'pickedUp', x.picked_up_at is not null) order by x.idx) from public.fulfilment_packages x where x.fulfilment_id = f.id), '[]'::jsonb),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('name', pr.name, 'size', pr.package_size, 'qty', oi.quantity, 'unit', oi.unit, 'price', oi.unit_price, 'total', oi.line_total) order by oi.id)
                         from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = f.order_id and pr.supplier_id = v_sup), '[]'::jsonb),
      'total', coalesce((select sum(oi.line_total) from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = f.order_id and pr.supplier_id = v_sup), 0))
      order by (f.status = 'ready'), f.created_at)
    from public.order_fulfilments f join public.orders o on o.id = f.order_id
    left join public.deliveries d on d.id = f.delivery_id and d.status <> 'failed'
    where f.supplier_id = v_sup and f.status in ('preparing', 'ready') and d.id is not null and d.status in ('assigned', 'in_transit')
  ), '[]'::jsonb);
end $$;

create or replace function public.supplier_set_fulfilment_ready(p_fulfilment uuid, p_ready boolean, p_packages integer default 1, p_note text default null, p_pickup uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_sup uuid := public.my_supplier_id(); v_f public.order_fulfilments%rowtype; v_n integer := least(greatest(coalesce(p_packages, 1), 1), 50); v_no text; v_name text; v_drv uuid; i integer; v_code text;
begin
  if auth.uid() is null or v_sup is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  perform 1 from public.order_fulfilments where id = p_fulfilment for update;
  v_f := (select f from public.order_fulfilments f where f.id = p_fulfilment);
  if v_f.id is null or v_f.supplier_id <> v_sup then raise exception 'This order is not yours.' using errcode = '42501'; end if;
  if v_f.status in ('picked_up', 'delivered', 'cancelled') then raise exception 'The driver has already picked this up.'; end if;
  if p_pickup is not null and not exists (select 1 from public.supplier_warehouses where id = p_pickup and supplier_id = v_sup and active) then raise exception 'Choose one of your own pickup places.'; end if;
  v_drv := (select d.assigned_to from public.deliveries d where d.id = v_f.delivery_id);
  v_no := (select order_number from public.orders where id = v_f.order_id);
  v_name := (select name from public.suppliers where id = v_sup);
  if coalesce(p_ready, true) then
    -- packages: one QR label each. Re-saving with another count replaces the labels that nobody has scanned.
    if (select count(*) from public.fulfilment_packages where fulfilment_id = v_f.id) <> v_n then
      delete from public.fulfilment_packages where fulfilment_id = v_f.id and picked_up_at is null;
      for i in 1..v_n loop
        if not exists (select 1 from public.fulfilment_packages where fulfilment_id = v_f.id and idx = i) then
          loop
            v_code := public._pickup_code();
            exit when not exists (select 1 from public.fulfilment_packages where code = v_code) and not exists (select 1 from public.delivery_pickup_codes where code = v_code);
          end loop;
          insert into public.fulfilment_packages (fulfilment_id, idx, code) values (v_f.id, i, v_code);
        end if;
      end loop;
    end if;
    update public.order_fulfilments set status = 'ready', ready_at = coalesce(ready_at, now()), ready_note = left(nullif(btrim(coalesce(p_note, '')), ''), 200),
      pickup_warehouse_id = coalesce(p_pickup, pickup_warehouse_id), updated_at = now() where id = v_f.id;
    if v_f.status <> 'ready' then
      perform public.write_activity('delivery_ready', 'delivery', 'Order ' || v_no || ' is ready for pickup at ' || coalesce(v_name, 'the supplier'), jsonb_build_object('delivery_id', v_f.delivery_id, 'supplier_id', v_sup, 'fulfilment_id', v_f.id));
      if v_drv is not null then perform public.notify(v_drv, 'delivery_ready', 'Ready for pickup', 'Order ' || v_no || ' is ready at ' || coalesce(v_name, 'the supplier') || '.', '/admin/deliveries'); end if;
    end if;
  else
    update public.order_fulfilments set status = 'preparing', ready_at = null, ready_note = null, updated_at = now() where id = v_f.id;
  end if;
  if v_f.delivery_id is not null then
    perform public._make_stops(v_f.delivery_id);
    perform public._sync_delivery_ready(v_f.delivery_id);
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. Driver: scan a package label. Each package is scanned; a supplier is "picked up" when all its packages are; the whole
--    job is "picked up" when every supplier is. The old per-delivery QR still works for deliveries with one supplier.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.driver_scan_pickup(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_code text := regexp_replace(upper(btrim(coalesce(p_code, ''))), '^TL:', ''); v_pk public.fulfilment_packages%rowtype; v_f public.order_fulfilments%rowtype;
  v_d public.deliveries%rowtype; v_no text; v_acc timestamptz; v_left integer; v_all boolean; v_sup text; r record; v_n integer;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  v_pk := (select x from public.fulfilment_packages x where x.code = v_code);
  if v_pk.id is not null then
    v_f := (select f from public.order_fulfilments f where f.id = v_pk.fulfilment_id);
    v_d := (select d from public.deliveries d where d.id = v_f.delivery_id and d.status <> 'failed');
  else
    v_d := (select d from public.deliveries d join public.delivery_pickup_codes c on c.delivery_id = d.id where c.code = v_code);
    if v_d.id is null then return jsonb_build_object('ok', false, 'message', 'This code is not recognised.'); end if;
    v_n := (select count(*) from public.order_fulfilments where delivery_id = v_d.id and status <> 'cancelled');
    if v_n > 1 then return jsonb_build_object('ok', false, 'message', 'This job has several suppliers. Scan the label on each package.'); end if;
    v_f := (select f from public.order_fulfilments f where f.delivery_id = v_d.id and f.status <> 'cancelled' limit 1);
  end if;
  if v_d.id is null then return jsonb_build_object('ok', false, 'message', 'This package is not on a delivery yet.'); end if;
  if v_d.assigned_to is distinct from auth.uid() then return jsonb_build_object('ok', false, 'message', 'This order is assigned to another driver.'); end if;
  if v_d.status <> 'assigned' then return jsonb_build_object('ok', false, 'message', 'This order is not waiting for pickup.'); end if;
  v_acc := (select accepted_at from public.delivery_progress where delivery_id = v_d.id);
  if v_acc is null then return jsonb_build_object('ok', false, 'message', 'Accept the delivery first, then scan.'); end if;
  v_no := (select order_number from public.orders where id = v_d.order_id);
  v_sup := (select s.name from public.suppliers s where s.id = v_f.supplier_id);
  if v_pk.id is not null then
    if v_pk.picked_up_at is not null then return jsonb_build_object('ok', true, 'again', true, 'ref', v_no, 'delivery', v_d.id, 'supplier', v_sup, 'message', 'This package was already scanned.'); end if;
    update public.fulfilment_packages set picked_up_at = now(), picked_up_by = auth.uid() where id = v_pk.id;
  else
    update public.fulfilment_packages set picked_up_at = coalesce(picked_up_at, now()), picked_up_by = coalesce(picked_up_by, auth.uid()) where fulfilment_id = v_f.id;
  end if;
  v_left := case when v_f.id is null then 0 else (select count(*) from public.fulfilment_packages where fulfilment_id = v_f.id and picked_up_at is null) end;
  if v_f.id is not null and v_left = 0 then
    update public.order_fulfilments set status = 'picked_up', picked_up_at = now(), updated_at = now() where id = v_f.id;
    update public.delivery_stops set status = 'done', done_at = now() where delivery_id = v_d.id and fulfilment_id = v_f.id;
    for r in select profile_id from public.suppliers where id = v_f.supplier_id and profile_id is not null loop
      perform public.notify(r.profile_id, 'delivery_picked_up', 'Driver picked up order ' || coalesce(v_no, ''), null, '/supplier');
    end loop;
  end if;
  v_all := not exists (select 1 from public.order_fulfilments where delivery_id = v_d.id and status not in ('picked_up', 'delivered', 'cancelled'));
  if v_all or v_f.id is null then
    insert into public.delivery_progress (delivery_id, picked_up_at) values (v_d.id, now())
    on conflict (delivery_id) do update set picked_up_at = coalesce(public.delivery_progress.picked_up_at, now()), updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'ref', v_no, 'delivery', v_d.id, 'supplier', v_sup, 'packagesLeft', v_left, 'allPicked', v_all);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 7. Finishing: the order is completed only when every supplier's part has been delivered
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._deliver(p_delivery uuid, p_notes text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_no text; v_pay numeric; v_done boolean;
begin
  perform 1 from public.deliveries where id = p_delivery for update;
  v_d := (select d from public.deliveries d where d.id = p_delivery);
  if v_d.id is null then raise exception 'Delivery not found.'; end if;
  if v_d.status not in ('assigned', 'in_transit') then raise exception 'A delivery that is % cannot be completed.', v_d.status; end if;
  perform 1 from public.orders where id = v_d.order_id for update;
  v_no := (select order_number from public.orders where id = v_d.order_id);
  update public.deliveries set status = 'delivered', delivered_at = now(), notes = coalesce(left(nullif(btrim(coalesce(p_notes, '')), ''), 500), notes) where id = p_delivery;
  update public.order_fulfilments set status = 'delivered', delivered_at = now(), updated_at = now() where delivery_id = p_delivery and status <> 'cancelled';
  update public.delivery_stops set status = 'done', done_at = coalesce(done_at, now()) where delivery_id = p_delivery and status = 'pending';
  v_done := not exists (select 1 from public.deliveries where order_id = v_d.order_id and id <> p_delivery and status in ('pending', 'assigned', 'in_transit'))
            and not exists (select 1 from public.order_fulfilments where order_id = v_d.order_id and status not in ('delivered', 'cancelled'));
  if v_done then update public.orders set status = 'completed' where id = v_d.order_id; end if;
  if not exists (select 1 from public.delivery_progress where delivery_id = p_delivery and driver_fee is not null) then
    v_pay := public._driver_pay_for(p_delivery);
    if v_pay is not null then
      insert into public.delivery_progress (delivery_id, driver_fee) values (p_delivery, v_pay)
      on conflict (delivery_id) do update set driver_fee = excluded.driver_fee, updated_at = now() where public.delivery_progress.driver_fee is null;
    end if;
  end if;
  perform public.write_activity('delivery_delivered', 'delivery', 'Delivery for order ' || v_no || ' is now delivered', jsonb_build_object('order_id', v_d.order_id, 'delivery_id', p_delivery));
end $$;

-- One OTP per drop when the order is split. The single-delivery path is the existing function, kept under a new internal name.
do $$
begin
  if to_regprocedure('public._driver_complete_single(uuid,text,text)') is null then
    alter function public.driver_complete(uuid, text, text) rename to _driver_complete_single;
  end if;
  if to_regprocedure('public._ops_reissue_otp_single(uuid)') is null then
    alter function public.ops_reissue_otp(uuid) rename to _ops_reissue_otp_single;
  end if;
  if to_regprocedure('public._delivery_fee_base(jsonb,uuid,uuid,double precision,double precision,numeric)') is null then
    alter function public._delivery_fee(jsonb, uuid, uuid, double precision, double precision, numeric) rename to _delivery_fee_base;
  end if;
end $$;
revoke all on function public._driver_complete_single(uuid, text, text), public._ops_reissue_otp_single(uuid), public._delivery_fee_base(jsonb, uuid, uuid, double precision, double precision, numeric) from public, anon, authenticated;

create or replace function public.driver_complete(p_delivery uuid, p_photo text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_c public.delivery_codes%rowtype; v_no text; v_att integer; v_locks integer; v_until timestamptz; v_code text := btrim(coalesce(p_code, ''));
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if not exists (select 1 from public.delivery_codes where delivery_id = p_delivery) then return public._driver_complete_single(p_delivery, p_photo, p_code); end if;
  v_d := (select d from public.deliveries d where d.id = p_delivery and d.assigned_to = auth.uid() and d.status = 'in_transit');
  if v_d.id is null then raise exception 'This delivery is not on the way.'; end if;
  if exists (select 1 from public.order_fulfilments where delivery_id = p_delivery and status in ('preparing', 'ready')) then raise exception 'Scan every package first.'; end if;
  if p_photo is null or p_photo !~ '^data:image/(jpeg|png|webp);base64,' or char_length(p_photo) < 1000 or char_length(p_photo) > 900000 then raise exception 'Take a clear photo of the delivered order first.'; end if;
  if v_code !~ '^[0-9]{6}$' then return jsonb_build_object('ok', false, 'error', 'format', 'message', 'Enter the 6-digit code from the customer.'); end if;
  perform 1 from public.delivery_codes where delivery_id = p_delivery for update;
  v_c := (select c from public.delivery_codes c where c.delivery_id = p_delivery);
  v_no := (select order_number from public.orders where id = v_d.order_id);
  if v_c.expires_at < now() then return jsonb_build_object('ok', false, 'error', 'expired', 'message', 'This code has expired. Ask the office to issue a new one.'); end if;
  if v_c.locked_until is not null and v_c.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'locked', 'message', case when v_c.locked_until = 'infinity' then 'Too many wrong codes. Ask the office to issue a new code.'
      else 'Too many wrong codes. Try again in ' || greatest(1, ceil(extract(epoch from (v_c.locked_until - now())) / 60)::int) || ' minutes.' end);
  end if;
  if v_c.code <> v_code then
    v_att := v_c.attempts + 1;
    if v_att >= 5 then
      v_locks := v_c.lockouts + 1;
      v_until := case when v_locks >= 3 then 'infinity'::timestamptz else now() + interval '15 minutes' end;
      update public.delivery_codes set attempts = 0, lockouts = v_locks, locked_until = v_until where delivery_id = p_delivery;
      perform public.notify_managers('otp_locked', 'Delivery code locked', 'Order ' || coalesce(v_no, '') || ': 5 wrong codes entered' || case when v_locks >= 3 then '. Needs a new code from the office.' else '.' end, '/admin/deliveries');
      return jsonb_build_object('ok', false, 'error', 'locked', 'message', case when v_locks >= 3 then 'Too many wrong codes. Ask the office to issue a new code.' else 'Too many wrong codes. Try again in 15 minutes.' end);
    end if;
    update public.delivery_codes set attempts = v_att where delivery_id = p_delivery;
    return jsonb_build_object('ok', false, 'error', 'wrong', 'triesLeft', 5 - v_att, 'message', 'That code is not correct. ' || (5 - v_att) || ' tries left.');
  end if;
  update public.delivery_codes set attempts = 0, verified_at = now() where delivery_id = p_delivery;
  insert into public.delivery_progress (delivery_id, proof_photo) values (p_delivery, p_photo)
  on conflict (delivery_id) do update set proof_photo = excluded.proof_photo, updated_at = now();
  perform public._deliver(p_delivery, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ops_reissue_otp(p_delivery uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text := public._new_code(); v_no text; v_name text; v_o uuid;
begin
  if auth.uid() is null or not public.has_permission('deliveries.override') then raise exception 'You are not allowed to issue a new code.' using errcode = '42501'; end if;
  if not exists (select 1 from public.delivery_codes where delivery_id = p_delivery) then return public._ops_reissue_otp_single(p_delivery); end if;
  v_o := (select order_id from public.deliveries where id = p_delivery and status in ('assigned', 'in_transit'));
  if v_o is null then raise exception 'This delivery does not need a code.'; end if;
  v_no := (select order_number from public.orders where id = v_o);
  v_name := (select coalesce(nullif(btrim(full_name), ''), email) from public.profiles where id = auth.uid());
  update public.delivery_codes set code = v_code, attempts = 0, lockouts = 0, locked_until = null, verified_at = null, expires_at = now() + interval '14 days', reissued_at = now() where delivery_id = p_delivery;
  insert into public.delivery_overrides (kind, delivery_id, order_number, actor, actor_name, reason) values ('code_reissued', p_delivery, v_no, auth.uid(), v_name, 'New delivery code issued by the office.');
  perform public.write_activity('delivery_code_reissued', 'delivery', 'New delivery code issued for order ' || coalesce(v_no, ''), jsonb_build_object('delivery_id', p_delivery));
  return v_code;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 8. Customer: tracking by order number + phone (same check as the other tracking calls). Never exposes other customers' data.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.track_order_split(p_number text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid; v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  v_id := (select o.id from public.orders o where o.order_number = upper(btrim(coalesce(p_number, ''))) and o.channel = 'checkout'
           and char_length(v_phone) >= 6 and right(o.phone, 9) = right(v_phone, 9));
  if v_id is null then raise exception 'We could not find an order with those details.'; end if;
  return jsonb_build_object(
    'suppliers', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'status', f.status,
        'packages', (select count(*) from public.fulfilment_packages x where x.fulfilment_id = f.id),
        'packagesPicked', (select count(*) from public.fulfilment_packages x where x.fulfilment_id = f.id and x.picked_up_at is not null),
        'deliveryId', f.delivery_id) order by s.name)
      from public.order_fulfilments f join public.suppliers s on s.id = f.supplier_id where f.order_id = v_id and f.status <> 'cancelled'), '[]'::jsonb),
    'drops', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'status', d.status,
        'stage', case when d.status = 'delivered' then 'delivered' when d.status = 'in_transit' then 'on_the_way' when pr.picked_up_at is not null then 'picked_up' when pr.accepted_at is not null then 'accepted' else 'assigned' end,
        'driverName', (select coalesce(nullif(btrim(p.full_name), ''), 'Your driver') from public.profiles p where p.id = d.assigned_to),
        'vehicle', a.vehicle, 'verified', coalesce(a.verified, false),
        'lat', case when d.status = 'in_transit' then l.lat end, 'lng', case when d.status = 'in_transit' then l.lng end,
        'updatedAt', case when d.status = 'in_transit' then l.updated_at end,
        'code', case when d.status = 'in_transit' then (select c.code from public.delivery_codes c where c.delivery_id = d.id and c.expires_at > now() and (c.locked_until is null or c.locked_until <= now())) end,
        'suppliers', coalesce((select jsonb_agg(s.name order by s.name) from public.order_fulfilments f join public.suppliers s on s.id = f.supplier_id where f.delivery_id = d.id), '[]'::jsonb))
        order by d.created_at)
      from public.deliveries d left join public.delivery_progress pr on pr.delivery_id = d.id
      left join public.delivery_agents a on a.profile_id = d.assigned_to left join public.delivery_live_location l on l.agent_id = a.id
      where d.order_id = v_id and d.status <> 'failed'), '[]'::jsonb),
    'drop', (select jsonb_build_object('lat', ol.lat, 'lng', ol.lng) from public.order_locations ol where ol.order_id = v_id)
  );
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 9. Delivery fee: a flat extra for every additional supplier in the cart (0 = off). Free delivery stays free.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._delivery_fee(p_items jsonb, p_city uuid, p_zone uuid, p_lat double precision, p_lng double precision, p_sub numeric) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_q jsonb := public._delivery_fee_base(p_items, p_city, p_zone, p_lat, p_lng, p_sub); v_extra numeric; v_n integer;
begin
  if v_q->>'source' = 'free' then return v_q; end if;
  v_extra := coalesce((select s.extra_pickup_fee from public.checkout_settings s where s.id), 0);
  if v_extra > 0 then
    v_n := (select count(distinct pr.supplier_id)
            from jsonb_array_elements(case when jsonb_typeof(coalesce(p_items, 'null'::jsonb)) = 'array' then p_items else '[]'::jsonb end) as it(v)
            join public.products pr on pr.id = (case when (it.v->>'product_id') ~ '^[0-9a-fA-F-]{36}$' then (it.v->>'product_id')::uuid end)
            where pr.supplier_id is not null);
    if v_n > 1 then v_q := jsonb_set(v_q, '{fee}', to_jsonb(round((v_q->>'fee')::numeric + v_extra * (v_n - 1), 2))); end if;
  end if;
  return v_q;
end $$;
revoke all on function public._delivery_fee(jsonb, uuid, uuid, double precision, double precision, numeric) from public, anon, authenticated;

create or replace function public.ops_set_extra_pickup_fee(p_fee numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission('pricing.manage') then raise exception 'Only the owner can change delivery prices.' using errcode = '42501'; end if;
  if p_fee is null or p_fee < 0 or p_fee > 100000 then raise exception 'Enter the extra fee per additional supplier (0 or more).'; end if;
  update public.checkout_settings set extra_pickup_fee = round(p_fee, 2) where id;
  perform public.write_activity('extra_pickup_fee_saved', 'pricing', 'Extra fee per additional supplier saved', jsonb_build_object('fee', p_fee));
end $$;

-- The pricing screen also reads the setting.
create or replace function public.ops_extra_pickup_fee() returns numeric
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select extra_pickup_fee from public.checkout_settings where id), 0);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 10. Who may call what
-- ---------------------------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_ful_point(uuid)', '_ensure_fulfilments(uuid)', '_order_items_fulfilment_trg()', '_make_stops(uuid)', '_ensure_package(uuid)', '_sync_delivery_ready(uuid)', '_deliveries_fulfilment_trg()', '_deliveries_failed_fulfilment_trg()', '_deliver(uuid, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['ops_order_fulfilments(uuid)', 'ops_split_assign(uuid, jsonb)', 'ops_live_stops()', 'delivery_stop_list(uuid)', 'supplier_fulfilments()',
                           'supplier_set_fulfilment_ready(uuid, boolean, integer, text, uuid)', 'driver_scan_pickup(text)', 'driver_complete(uuid, text, text)', 'ops_reissue_otp(uuid)',
                           'ops_set_extra_pickup_fee(numeric)', 'ops_extra_pickup_fee()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  execute 'revoke all on function public.track_order_split(text, text) from public';
  execute 'grant execute on function public.track_order_split(text, text) to anon, authenticated';
end $$;
