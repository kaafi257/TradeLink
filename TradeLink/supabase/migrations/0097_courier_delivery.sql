-- Courier delivery. Each city is either "own" (your drivers, as today) or "courier" (a partner courier company takes it).
-- For a courier city the customer pays one flat courier fee, added to the order total, and gives an address instead of a map pin.
-- Staff hand the order to a courier company, record the tracking number and follow it to delivered.
-- ADDITIVE and re-runnable. Nothing changes until a city is switched to "courier" in Settings.

alter table public.cities add column if not exists delivery_mode text not null default 'own';
alter table public.cities add column if not exists courier_fee numeric(12,2) not null default 0;
alter table public.cities add column if not exists courier_note text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cities_delivery_mode_check') then
    alter table public.cities add constraint cities_delivery_mode_check check (delivery_mode in ('own', 'courier'));
  end if;
end $$;

create table if not exists public.couriers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  phone text check (phone is null or char_length(phone) <= 40),
  note text check (note is null or char_length(note) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.couriers enable row level security;
revoke all on public.couriers from anon, authenticated, public;

alter table public.orders add column if not exists delivery_mode text not null default 'own';
alter table public.orders add column if not exists courier_id uuid references public.couriers(id);
alter table public.orders add column if not exists courier_tracking text;
alter table public.orders add column if not exists courier_status text;
alter table public.orders add column if not exists courier_note text;
alter table public.orders add column if not exists courier_handed_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_courier_status_check') then
    alter table public.orders add constraint orders_courier_status_check check (courier_status is null or courier_status in ('to_hand_over', 'handed_over', 'in_transit', 'delivered'));
  end if;
end $$;

-- An order takes the mode of its city when the city is set (at checkout, or corrected by staff later).
create or replace function public._order_mode_from_city() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.delivery_mode := coalesce((select c.delivery_mode from public.cities c where c.id = new.city_id), 'own');
  if new.delivery_mode = 'courier' and new.courier_status is null then new.courier_status := 'to_hand_over'; end if;
  if new.delivery_mode = 'own' and tg_op = 'UPDATE' and old.delivery_mode = 'courier' and new.courier_status = 'to_hand_over' then new.courier_status := null; end if;
  return new;
end $$;
drop trigger if exists orders_mode_from_city on public.orders;
create trigger orders_mode_from_city before insert or update of city_id on public.orders for each row execute function public._order_mode_from_city();

-- No cash on delivery for courier cities: the courier cannot be trusted to bring the cash back reliably.
create or replace function public._no_cod_for_courier() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.method = 'cod' and exists (select 1 from public.orders o where o.id = new.order_id and o.delivery_mode = 'courier') then
    raise exception 'Cash on delivery is not available for courier delivery. Please pay by bank transfer or mobile money.';
  end if;
  return new;
end $$;
drop trigger if exists payments_no_cod_courier on public.payments;
create trigger payments_no_cod_courier before insert on public.payments for each row execute function public._no_cod_for_courier();

-- The checkout list of cities now also says how each city is delivered.
create or replace function public.public_cities() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'mode', c.delivery_mode, 'courierFee', c.courier_fee, 'courierNote', c.courier_note,
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name) order by z.name) from public.city_zones z where z.city_id = c.id and z.active), '[]'::jsonb)
  ) order by c.name), '[]'::jsonb)
  from public.cities c where c.active
$$;

create or replace function public._delivery_fee(p_items jsonb, p_city uuid, p_zone uuid, p_lat double precision, p_lng double precision, p_sub numeric) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_q jsonb; v_extra numeric; v_n integer; v_c public.cities%rowtype;
begin
  -- A courier city: one flat courier fee, added to the order total. No free-delivery threshold, no distance or extra-supplier fees.
  v_c := (select c from public.cities c where c.id = p_city);
  if v_c.id is not null and v_c.delivery_mode = 'courier' then
    return jsonb_build_object('fee', coalesce(v_c.courier_fee, 0), 'source', 'distance', 'distanceKm', null, 'needsLocation', false, 'courier', true);
  end if;
  v_q := public._delivery_fee_base(p_items, p_city, p_zone, p_lat, p_lng, p_sub);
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

-- Courier cities do not appear in the Assign driver list.
create or replace function public.payments_to_assign() returns table (order_id uuid, order_number text, customer_name text, delivery_location text, total_amount numeric, amount_paid numeric, status text, held_reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (coalesce(public.has_permission('payments.verify'), false) or coalesce(public.has_permission('deliveries.assign'), false)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.customer_name, o.delivery_location, o.total_amount, o.amount_paid, o.status,
    (select p.name || ': ' || oi.quantity::text || ' needed, ' || greatest(p.stock_quantity, 0)::text || ' in stock'
       from public.order_items oi join public.products p on p.id = oi.product_id
      where oi.order_id = o.id and p.supplier_product_id is null and p.stock_quantity < oi.quantity limit 1)
  from public.orders o
  where o.status in ('confirmed', 'ready')
    and (coalesce(o.amount_paid, 0) > 0 or exists (select 1 from public.payments pc where pc.order_id = o.id and pc.method = 'cod' and pc.status in ('pending', 'processing', 'paid')))
    and not exists (select 1 from public.payments pm where pm.order_id = o.id and pm.method in ('bank_transfer', 'telebirr', 'ebirr') and pm.status in ('pending', 'submitted', 'processing'))
    and not exists (select 1 from public.deliveries d where d.order_id = o.id and d.status <> 'failed')
    and coalesce(o.delivery_mode, 'own') = 'own'
  order by o.created_at;
end $$;
revoke execute on function public.payments_to_assign() from public, anon;
grant execute on function public.payments_to_assign() to authenticated;


-- ---------------------------------------------------------------------------------------------------------------------
-- Staff: delivery mode per city, courier companies, hand-over
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.ops_cities_delivery() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'mode', c.delivery_mode, 'fee', c.courier_fee, 'note', c.courier_note) order by c.name) from public.cities c where c.active), '[]'::jsonb);
end $$;

create or replace function public.ops_city_delivery_save(p_city uuid, p_mode text, p_fee numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Only the owner or a manager can change this.' using errcode = '42501'; end if;
  if p_mode not in ('own', 'courier') then raise exception 'Choose own delivery or courier.'; end if;
  if p_mode = 'courier' and (p_fee is null or p_fee < 0 or p_fee > 1000000) then raise exception 'Enter the courier fee (0 or more).'; end if;
  update public.cities set delivery_mode = p_mode, courier_fee = case when p_mode = 'courier' then round(p_fee, 2) else courier_fee end, courier_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_city;
  if not found then raise exception 'City not found.'; end if;
  perform public.write_activity('city_delivery_saved', 'pricing', 'City delivery mode saved', jsonb_build_object('city', p_city, 'mode', p_mode, 'fee', p_fee));
end $$;

create or replace function public.ops_couriers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'note', c.note, 'active', c.active) order by c.active desc, c.name) from public.couriers c), '[]'::jsonb);
end $$;

create or replace function public.ops_courier_save(p_id uuid, p_name text, p_phone text, p_note text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Only the owner or a manager can change this.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the courier company name.'; end if;
  if v_id is null then
    insert into public.couriers (name, phone, note, active) values (btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_active, true)) returning id into v_id;
  else
    update public.couriers set name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''), active = coalesce(p_active, true) where id = v_id;
  end if;
  return v_id;
end $$;

-- Orders waiting for, or already with, a courier. Only paid (or cash-free) orders that are ready are listed under "To hand over".
create or replace function public.ops_courier_orders() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select o.id, o.order_number, o.customer_name, o.phone, o.delivery_location as address, c.name as city, o.total_amount, o.amount_paid, o.status,
           o.courier_id, cr.name as courier_name, o.courier_tracking as tracking, o.courier_status, o.courier_note as note, o.courier_handed_at, o.created_at,
           (coalesce(o.amount_paid, 0) >= o.total_amount and o.total_amount > 0) as paid
    from public.orders o left join public.cities c on c.id = o.city_id left join public.couriers cr on cr.id = o.courier_id
    where o.delivery_mode = 'courier' and o.status <> 'cancelled'
    order by o.created_at desc limit 300
  ) x), '[]'::jsonb);
end $$;

create or replace function public.ops_courier_update(p_order uuid, p_courier uuid, p_tracking text, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype;
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_status not in ('to_hand_over', 'handed_over', 'in_transit', 'delivered') then raise exception 'Unknown status.'; end if;
  v_o := (select o from public.orders o where o.id = p_order and o.delivery_mode = 'courier');
  if v_o.id is null then raise exception 'This is not a courier order.'; end if;
  if p_status <> 'to_hand_over' and p_courier is null then raise exception 'Choose the courier company first.'; end if;
  if coalesce(v_o.amount_paid, 0) < v_o.total_amount and p_status <> 'to_hand_over' then raise exception 'The order is not fully paid yet. Verify the payment before handing it to a courier.'; end if;
  update public.orders set courier_id = p_courier, courier_tracking = nullif(btrim(coalesce(p_tracking, '')), ''), courier_note = nullif(btrim(coalesce(p_note, '')), ''), courier_status = p_status,
    courier_handed_at = case when p_status <> 'to_hand_over' then coalesce(courier_handed_at, now()) else null end,
    status = case when p_status = 'delivered' then 'completed' when p_status in ('handed_over', 'in_transit') then 'dispatched' else status end
  where id = p_order;
  perform public.write_activity('courier_updated', 'deliveries', 'Courier delivery ' || p_status || ' for ' || v_o.order_number, jsonb_build_object('order', v_o.order_number, 'courier', p_courier, 'tracking', p_tracking, 'status', p_status));
end $$;

-- What the customer sees on their order page (order number + phone, like track_order).
create or replace function public.order_courier(p_number text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  select * into v_o from public.orders where order_number = upper(btrim(coalesce(p_number, ''))) and channel = 'checkout';
  if not found or char_length(v_phone) < 6 or right(v_o.phone, 9) <> right(v_phone, 9) or v_o.delivery_mode <> 'courier' then return null; end if;
  return jsonb_build_object('status', v_o.courier_status, 'tracking', v_o.courier_tracking,
    'courier', (select cr.name from public.couriers cr where cr.id = v_o.courier_id), 'courierPhone', (select cr.phone from public.couriers cr where cr.id = v_o.courier_id));
end $$;

revoke all on function public.ops_cities_delivery(), public.ops_city_delivery_save(uuid, text, numeric, text), public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean),
  public.ops_courier_orders(), public.ops_courier_update(uuid, uuid, text, text, text), public.order_courier(text, text), public.payments_to_assign() from public, anon;
grant execute on function public.ops_cities_delivery(), public.ops_city_delivery_save(uuid, text, numeric, text), public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean),
  public.ops_courier_orders(), public.ops_courier_update(uuid, uuid, text, text, text), public.payments_to_assign() to authenticated;
grant execute on function public.order_courier(text, text) to anon, authenticated;
