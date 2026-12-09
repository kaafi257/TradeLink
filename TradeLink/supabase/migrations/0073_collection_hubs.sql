-- TradeLink: collection hubs for multi-supplier delivery (phase 2). Run AFTER 0072. Additive and safe to re-run.
-- A hub is a TradeLink place where the suppliers' goods are gathered.
--   Leg 1 (to hub): drivers collect from suppliers and drop at the hub. No customer code.
--   Leg 2 (from hub): one driver collects everything at the hub and delivers to the customer with the usual delivery code.
do $$
begin
  if to_regclass('public.order_fulfilments') is null or to_regprocedure('public.ops_split_assign(uuid,jsonb)') is null and to_regprocedure('public.ops_split_assign(uuid,jsonb,uuid)') is null then
    raise exception 'Stopped: run migration 0072 first. Nothing was changed.';
  end if;
end $$;

create table if not exists public.collection_hubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  address text check (address is null or char_length(address) <= 200),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.collection_hubs enable row level security;
revoke all on public.collection_hubs from anon, authenticated, public;

alter table public.order_fulfilments add column if not exists via_hub uuid references public.collection_hubs(id);
alter table public.deliveries add column if not exists leg text not null default 'direct';
alter table public.deliveries drop constraint if exists deliveries_leg_check;
alter table public.deliveries add constraint deliveries_leg_check check (leg in ('direct', 'to_hub', 'from_hub'));
alter table public.order_fulfilments drop constraint if exists order_fulfilments_status_check;
alter table public.order_fulfilments add constraint order_fulfilments_status_check check (status in ('preparing', 'ready', 'picked_up', 'at_hub', 'delivered', 'cancelled'));
alter table public.delivery_stops drop constraint if exists delivery_stops_kind_check;
alter table public.delivery_stops add constraint delivery_stops_kind_check check (kind in ('pickup', 'dropoff', 'hub'));

-- Dropping goods at a hub is not a customer delivery: it must not trip the balance gate or tell the managers "Delivered".
create or replace function public.deliveries_payment_gate() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_open numeric; v_bal numeric; v_paid numeric;
begin
  if tg_op = 'INSERT' then
    select coalesce(sum(amount), 0) into v_open from public.payments
     where order_id = new.order_id and method in ('bank_transfer', 'telebirr', 'ebirr') and status in ('pending', 'submitted', 'processing');
    if v_open > 0 then
      raise exception 'This order is waiting for a payment of % ETB. Verify the transfer, accept it as a deposit, or cancel the payment before assigning a driver.', v_open;
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'delivered' and old.status is distinct from 'delivered' and new.leg <> 'to_hub' then
    select amount_paid into v_paid from public.orders where id = new.order_id;
    select coalesce(sum(amount), 0) into v_bal from public.payments
     where order_id = new.order_id and method = 'cod' and status in ('pending', 'processing');
    if v_bal > 0 and coalesce(v_paid, 0) > 0 then
      raise exception 'Collect the balance of % ETB from the customer first, then finish the delivery.', v_bal;
    end if;
  end if;
  return new;
end $$;

create or replace function public.deliveries_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_no text;
begin
  v_no := (select order_number from public.orders where id = new.order_id);
  if (tg_op = 'INSERT' or old.assigned_to is distinct from new.assigned_to) and new.assigned_to is not null and new.status = 'assigned' then
    perform public.notify(new.assigned_to, 'delivery_new', 'New delivery request', 'Order ' || coalesce(v_no, '') || '. Open Deliveries to accept or reject it.', '/admin/deliveries');
  end if;
  if tg_op = 'UPDATE' and new.status = 'delivered' and old.status <> 'delivered' and new.leg <> 'to_hub' then
    perform public.notify_managers('delivery_done', 'Delivered', 'Order ' || coalesce(v_no, '') || ' was delivered.', '/admin/deliveries');
  end if;
  return new;
end $$;

-- Where a fulfilment is collected from: the supplier, or the hub once the goods are there.
create or replace function public._ful_point(p_f uuid) returns table (name text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as $$
  select case when f.status = 'at_hub' and h.id is not null then h.name || ' · ' || s.name else s.name end,
         case when f.status = 'at_hub' and h.id is not null then h.lat else coalesce(w.lat, sl.lat) end,
         case when f.status = 'at_hub' and h.id is not null then h.lng else coalesce(w.lng, sl.lng) end
  from public.order_fulfilments f join public.suppliers s on s.id = f.supplier_id
  left join public.collection_hubs h on h.id = f.via_hub
  left join public.supplier_warehouses w on w.id = f.pickup_warehouse_id
  left join public.supplier_locations sl on sl.supplier_id = s.id
  where f.id = p_f
$$;

create or replace function public._make_stops(p_delivery uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_leg text; v_o uuid; v_lat double precision; v_lng double precision; r record; v_best uuid; v_bd numeric; v_bl double precision; v_bg double precision; d numeric; v_seq integer; v_name text;
begin
  v_o := (select order_id from public.deliveries where id = p_delivery);
  if v_o is null then return; end if;
  v_leg := (select leg from public.deliveries where id = p_delivery);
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
  if not exists (select 1 from public.delivery_stops where delivery_id = p_delivery and kind in ('dropoff', 'hub')) then
    if v_leg = 'to_hub' then
      insert into public.delivery_stops (delivery_id, seq, kind, label, lat, lng)
      select p_delivery, v_seq + 1, 'hub', h.name, h.lat, h.lng from public.collection_hubs h
       where h.id = (select via_hub from public.order_fulfilments where delivery_id = p_delivery and via_hub is not null limit 1);
    else
      insert into public.delivery_stops (delivery_id, seq, kind, label, lat, lng)
      select p_delivery, v_seq + 1, 'dropoff', left(coalesce(o.customer_name, 'Customer'), 160), ol.lat, ol.lng
      from public.orders o left join public.order_locations ol on ol.order_id = o.id where o.id = v_o;
    end if;
  else
    update public.delivery_stops set seq = seq + 1000 where delivery_id = p_delivery and kind in ('dropoff', 'hub');
    update public.delivery_stops set seq = v_seq + 1 where delivery_id = p_delivery and kind in ('dropoff', 'hub');
  end if;
end $$;

create or replace function public._deliveries_failed_fulfilment_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'failed' and old.status is distinct from 'failed' then
    update public.fulfilment_packages set picked_up_at = null, picked_up_by = null
     where fulfilment_id in (select id from public.order_fulfilments where delivery_id = new.id and status in ('picked_up', 'ready', 'preparing', 'at_hub'));
    update public.order_fulfilments set delivery_id = null, picked_up_at = null,
      via_hub = case when new.leg = 'to_hub' then null else via_hub end,
      status = case when new.leg = 'from_hub' then 'at_hub' when ready_at is not null then 'ready' else 'preparing' end, updated_at = now()
     where delivery_id = new.id and status in ('picked_up', 'ready', 'preparing', 'at_hub');
    update public.delivery_stops set status = 'skipped' where delivery_id = new.id and status = 'pending';
  end if;
  return new;
end $$;

create or replace function public.driver_scan_pickup(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_code text := regexp_replace(upper(btrim(coalesce(p_code, ''))), '^TL:', ''); v_pk public.fulfilment_packages%rowtype; v_f public.order_fulfilments%rowtype;
  v_d public.deliveries%rowtype; v_no text; v_acc timestamptz; v_left integer; v_all boolean; v_sup text; r record; v_n integer; v_hub boolean;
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
  v_hub := coalesce(v_f.status = 'at_hub', false);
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
    for r in select profile_id from public.suppliers where id = v_f.supplier_id and profile_id is not null and not v_hub loop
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

create or replace function public.driver_complete(p_delivery uuid, p_photo text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_c public.delivery_codes%rowtype; v_no text; v_att integer; v_locks integer; v_until timestamptz; v_code text := btrim(coalesce(p_code, ''));
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if exists (select 1 from public.deliveries where id = p_delivery and leg = 'to_hub') then raise exception 'This job ends at the hub. Use the button for dropping at the hub.'; end if;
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

create or replace function public.track_order(p_number text, p_phone text) returns jsonb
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
      where d.order_id = v_id and d.status <> 'failed' and d.leg <> 'to_hub'), '[]'::jsonb),
    'drop', (select jsonb_build_object('lat', ol.lat, 'lng', ol.lng) from public.order_locations ol where ol.order_id = v_id)
  );
end $$;

drop function if exists public.ops_split_assign(uuid, jsonb);
create or replace function public.ops_split_assign(p_order uuid, p_plan jsonb, p_hub uuid default null) returns jsonb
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
  if p_hub is not null and not exists (select 1 from public.collection_hubs where id = p_hub and active) then raise exception 'Choose an active collection hub.'; end if;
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
    insert into public.deliveries (order_id, assigned_to, status, scheduled_at, notes, leg)
    values (p_order, v_driver, 'assigned', v_sched, null, case when p_hub is null then 'direct' else 'to_hub' end) returning id into v_id;
    update public.order_fulfilments set delivery_id = v_id, via_hub = p_hub, updated_at = now() where order_id = p_order and supplier_id = any(v_sup) and status <> 'cancelled';
    perform public._ensure_package(f.id) from public.order_fulfilments f where f.delivery_id = v_id and f.status <> 'cancelled';
    perform public._make_stops(v_id);
    perform public._sync_delivery_ready(v_id);
    if v_multi and p_hub is null then insert into public.delivery_codes (delivery_id, code) values (v_id, public._new_code()); end if;
    v_ids := v_ids || v_id;
  end loop;
  if exists (select 1 from public.order_fulfilments where order_id = p_order and status <> 'cancelled' and not (supplier_id = any(v_seen))) then
    raise exception 'Give every supplier to a driver.';
  end if;
  perform public.write_activity('delivery_split_assigned', 'delivery', 'Order ' || v_o.order_number || ' assigned to ' || jsonb_array_length(p_plan) || ' driver(s)' || case when p_hub is null then '' else ' via a hub' end,
    jsonb_build_object('order_id', p_order, 'delivery_ids', to_jsonb(v_ids)));
  return to_jsonb(v_ids);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Hub management (office)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.ops_hubs() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'address', h.address, 'lat', h.lat, 'lng', h.lng, 'active', h.active,
    'waiting', (select count(distinct f.order_id) from public.order_fulfilments f where f.via_hub = h.id and f.status = 'at_hub')) order by h.active desc, h.name) from public.collection_hubs h), '[]'::jsonb);
end $$;

create or replace function public.ops_save_hub(p_id uuid, p_name text, p_address text, p_lat double precision, p_lng double precision, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 80 then raise exception 'Give the hub a name (2 to 80 letters).'; end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Set both the latitude and the longitude, or neither.'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then raise exception 'That location is not valid.'; end if;
  if coalesce(p_active, true) = false and v_id is not null and exists (select 1 from public.order_fulfilments where via_hub = v_id and status = 'at_hub') then
    raise exception 'Goods are waiting at this hub. Dispatch them before switching it off.';
  end if;
  if v_id is null then
    insert into public.collection_hubs (name, address, lat, lng, active) values (v_name, left(nullif(btrim(coalesce(p_address, '')), ''), 200), p_lat, p_lng, coalesce(p_active, true)) returning id into v_id;
  else
    update public.collection_hubs set name = v_name, address = left(nullif(btrim(coalesce(p_address, '')), ''), 200), lat = p_lat, lng = p_lng, active = coalesce(p_active, true) where id = v_id;
    if not found then raise exception 'Hub not found.'; end if;
  end if;
  perform public.write_activity('hub_saved', 'hub', 'Collection hub ' || v_name || ' saved', jsonb_build_object('hub_id', v_id));
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Driver: drop the packages at the hub (end of leg 1)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.driver_hub_drop(p_delivery uuid, p_photo text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_no text; v_hub text; v_pay numeric; v_o uuid; v_all boolean;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  perform 1 from public.deliveries where id = p_delivery for update;
  v_d := (select d from public.deliveries d where d.id = p_delivery and d.assigned_to = auth.uid() and d.status = 'in_transit' and d.leg = 'to_hub');
  if v_d.id is null then raise exception 'This job is not on the way to a hub.'; end if;
  if exists (select 1 from public.order_fulfilments where delivery_id = p_delivery and status in ('preparing', 'ready')) then raise exception 'Scan every package first.'; end if;
  if p_photo is not null and (p_photo !~ '^data:image/(jpeg|png|webp);base64,' or char_length(p_photo) > 900000) then raise exception 'That photo is not valid. Take it again.'; end if;
  v_o := v_d.order_id;
  v_no := (select order_number from public.orders where id = v_o);
  v_hub := (select h.name from public.collection_hubs h where h.id = (select via_hub from public.order_fulfilments where delivery_id = p_delivery and via_hub is not null limit 1));
  if p_photo is not null then
    insert into public.delivery_progress (delivery_id, proof_photo) values (p_delivery, p_photo)
    on conflict (delivery_id) do update set proof_photo = excluded.proof_photo, updated_at = now();
  end if;
  update public.delivery_stops set status = 'done', done_at = coalesce(done_at, now()) where delivery_id = p_delivery and status = 'pending';
  update public.fulfilment_packages set picked_up_at = null, picked_up_by = null where fulfilment_id in (select id from public.order_fulfilments where delivery_id = p_delivery);
  update public.order_fulfilments set status = 'at_hub', delivery_id = null, picked_up_at = null, updated_at = now() where delivery_id = p_delivery and status = 'picked_up';
  update public.deliveries set status = 'delivered', delivered_at = now() where id = p_delivery;
  if not exists (select 1 from public.delivery_progress where delivery_id = p_delivery and driver_fee is not null) then
    v_pay := public._driver_pay_for(p_delivery);
    if v_pay is not null then
      insert into public.delivery_progress (delivery_id, driver_fee) values (p_delivery, v_pay)
      on conflict (delivery_id) do update set driver_fee = excluded.driver_fee, updated_at = now() where public.delivery_progress.driver_fee is null;
    end if;
  end if;
  v_all := not exists (select 1 from public.order_fulfilments where order_id = v_o and status not in ('at_hub', 'cancelled'));
  perform public.notify_managers('hub_drop', case when v_all then 'Order ' || coalesce(v_no, '') || ' is complete at the hub' else 'Dropped at the hub' end,
    case when v_all then 'Every supplier has dropped at ' || coalesce(v_hub, 'the hub') || '. Assign the driver for the customer.' else 'A driver dropped goods for order ' || coalesce(v_no, '') || ' at ' || coalesce(v_hub, 'the hub') || '.' end, '/admin/deliveries');
  perform public.write_activity('hub_drop', 'delivery', 'Goods for order ' || coalesce(v_no, '') || ' dropped at ' || coalesce(v_hub, 'the hub'), jsonb_build_object('order_id', v_o, 'delivery_id', p_delivery));
  return jsonb_build_object('ok', true, 'hub', v_hub, 'orderComplete', v_all);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Office: orders with goods at a hub, and sending the final driver
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.ops_hub_queue() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('orderId', o.id, 'number', o.order_number, 'customer', o.customer_name, 'hub', (select h.name from public.collection_hubs h where h.id = x.hub),
      'cityId', o.city_id,
      'complete', not exists (select 1 from public.order_fulfilments f where f.order_id = o.id and f.status not in ('at_hub', 'cancelled')),
      'busy', exists (select 1 from public.deliveries d where d.order_id = o.id and d.status in ('pending', 'assigned', 'in_transit') and d.leg = 'from_hub'),
      'parts', (select jsonb_agg(jsonb_build_object('supplier', s.name, 'status', f.status) order by s.name) from public.order_fulfilments f join public.suppliers s on s.id = f.supplier_id where f.order_id = o.id and f.status <> 'cancelled'))
      order by o.created_at)
    from public.orders o join lateral (select (array_agg(f.via_hub))[1] as hub from public.order_fulfilments f where f.order_id = o.id and f.status = 'at_hub') x on x.hub is not null
    where o.status = 'ready'
  ), '[]'::jsonb);
end $$;

create or replace function public.ops_hub_dispatch(p_order uuid, p_driver uuid, p_scheduled timestamptz default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_id uuid; v_name text; v_role public.app_role;
begin
  if auth.uid() is null or not public.has_permission('deliveries.assign') then raise exception 'You do not have permission to assign deliveries.'; end if;
  perform 1 from public.orders where id = p_order for update;
  v_o := (select o from public.orders o where o.id = p_order);
  if v_o.id is null then raise exception 'Order not found.'; end if;
  if v_o.status <> 'ready' then raise exception 'This order is not ready (status is %).', v_o.status; end if;
  if exists (select 1 from public.deliveries where order_id = p_order and status in ('pending', 'assigned', 'in_transit')) then raise exception 'This order already has an open delivery.'; end if;
  if not exists (select 1 from public.order_fulfilments where order_id = p_order and status = 'at_hub') then raise exception 'No goods of this order are at a hub.'; end if;
  if exists (select 1 from public.order_fulfilments where order_id = p_order and status not in ('at_hub', 'cancelled')) then raise exception 'Wait until every supplier has dropped at the hub.'; end if;
  v_name := (select coalesce(nullif(full_name, ''), email) from public.profiles where id = p_driver and active = true and role in ('delivery', 'manager', 'owner', 'super_admin'));
  if v_name is null then raise exception 'Choose an active delivery staff member.'; end if;
  v_role := (select role from public.profiles where id = p_driver);
  if v_role = 'delivery' and exists (select 1 from public.cities where active) then
    if v_o.city_id is null then raise exception 'Set the city of this order before assigning a driver.'; end if;
    if not exists (select 1 from public.driver_cities where profile_id = p_driver and city_id = v_o.city_id) then raise exception '% does not serve the city of this order.', v_name; end if;
  end if;
  perform set_config('tl.split', '1', true);
  insert into public.deliveries (order_id, assigned_to, status, scheduled_at, notes, leg) values (p_order, p_driver, 'assigned', p_scheduled, null, 'from_hub') returning id into v_id;
  update public.order_fulfilments set delivery_id = v_id, updated_at = now() where order_id = p_order and status = 'at_hub';
  perform public._ensure_package(f.id) from public.order_fulfilments f where f.delivery_id = v_id;
  perform public._make_stops(v_id);
  perform public._sync_delivery_ready(v_id);
  perform public.write_activity('hub_dispatch', 'delivery', 'Order ' || v_o.order_number || ' sent from the hub to the customer', jsonb_build_object('order_id', p_order, 'delivery_id', v_id));
  return v_id;
end $$;

-- Permissions: callable by signed-in users only (each function checks the role itself).
revoke all on function public.ops_hubs(), public.ops_save_hub(uuid, text, text, double precision, double precision, boolean), public.driver_hub_drop(uuid, text), public.ops_hub_queue(), public.ops_hub_dispatch(uuid, uuid, timestamptz), public.ops_split_assign(uuid, jsonb, uuid) from public, anon;
grant execute on function public.ops_hubs(), public.ops_save_hub(uuid, text, text, double precision, double precision, boolean), public.driver_hub_drop(uuid, text), public.ops_hub_queue(), public.ops_hub_dispatch(uuid, uuid, timestamptz), public.ops_split_assign(uuid, jsonb, uuid) to authenticated;
