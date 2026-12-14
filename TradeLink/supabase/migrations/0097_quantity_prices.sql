-- 0097: quantity prices ("buy more, save more" and pack deals) and the flash-sale progress bar.
-- ADDITIVE and safe to run more than once. It adds one table, four functions, and re-creates place_order with ONE extra line:
-- after the normal price is worked out, the unit price drops to the best matching quantity price (if any).
-- Products without quantity prices are priced exactly as before. Needs 0044 (current place_order) and 0088 (promotions flash columns).
-- Supabase SQL Editor: paste the whole file and press Run.

create table if not exists public.product_price_tiers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  min_qty numeric(12,2) not null check (min_qty > 1),
  unit_price numeric(14,2) not null check (unit_price > 0),
  label text check (label is null or char_length(label) <= 40),
  created_at timestamptz not null default now(),
  unique (product_id, min_qty)
);
alter table public.product_price_tiers enable row level security;
revoke all on public.product_price_tiers from anon, authenticated, public;

-- The best price for a quantity: the normal unit price, or a lower quantity price when the quantity reaches it.
create or replace function public._tier_unit_price(p_product uuid, p_qty numeric, p_base numeric) returns numeric
language sql stable security definer set search_path = public as $$
  select least(p_base, coalesce((select t.unit_price from public.product_price_tiers t where t.product_id = p_product and t.min_qty <= p_qty order by t.min_qty desc limit 1), p_base))
$$;
revoke all on function public._tier_unit_price(uuid, numeric, numeric) from public, anon, authenticated;

-- What the public site may see: quantity prices of visible products, and how far each live flash sale has sold.
create or replace function public.public_offer_extras() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tiers', coalesce((select jsonb_agg(jsonb_build_object('product_id', t.product_id, 'min_qty', t.min_qty, 'unit_price', t.unit_price, 'label', t.label) order by t.product_id, t.min_qty)
                       from public.product_price_tiers t where exists (select 1 from public.public_products pp where pp.id = t.product_id)), '[]'::jsonb),
    'flash', coalesce((select jsonb_agg(jsonb_build_object('promotion_id', x.id, 'stock_limit', x.stock_limit, 'sold', x.sold)) from (
        select p.id, p.stock_limit,
               coalesce((select sum(oi.quantity) from public.promotion_items pi
                         join public.order_items oi on oi.product_id = pi.product_id
                         join public.orders o on o.id = oi.order_id and o.status <> 'cancelled'
                              and o.created_at >= coalesce(p.started_at, p.starts_at, p.created_at)
                         where pi.promotion_id = p.id), 0)::numeric as sold
        from public.promotions p where p.status = 'active' and p.is_flash and p.stock_limit is not null) x), '[]'::jsonb));
$$;
revoke all on function public.public_offer_extras() from public;
grant execute on function public.public_offer_extras() to anon, authenticated;

-- Staff: every quantity price (for the Marketing screen).
create or replace function public.marketing_tiers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.has_permission('marketing.manage'), false) then raise exception 'Not allowed.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('product_id', t.product_id, 'min_qty', t.min_qty, 'unit_price', t.unit_price, 'label', t.label) order by t.product_id, t.min_qty) from public.product_price_tiers t), '[]'::jsonb);
end $$;
revoke all on function public.marketing_tiers() from public, anon;
grant execute on function public.marketing_tiers() to authenticated;

-- Staff: replace all quantity prices of one product. An empty list removes them.
create or replace function public.save_price_tiers(p_product uuid, p_tiers jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.products%rowtype; v_t jsonb; v_q numeric; v_price numeric; v_last numeric := 1; v_base numeric;
begin
  if not coalesce(public.has_permission('marketing.manage'), false) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  v_p := (select p from public.products p where p.id = p_product);
  if v_p.id is null then raise exception 'Product not found.'; end if;
  if jsonb_typeof(coalesce(p_tiers, '[]'::jsonb)) <> 'array' then raise exception 'Invalid prices.'; end if;
  if jsonb_array_length(coalesce(p_tiers, '[]'::jsonb)) > 6 then raise exception 'Use at most 6 quantity prices per product.'; end if;
  v_base := case when v_p.sale_price is not null and v_p.sale_price > 0 and v_p.sale_price < v_p.retail_price then v_p.sale_price else v_p.retail_price end;
  delete from public.product_price_tiers where product_id = p_product;
  for v_t in select * from jsonb_array_elements(coalesce(p_tiers, '[]'::jsonb)) order by (value->>'min_qty')::numeric loop
    v_q := (v_t->>'min_qty')::numeric; v_price := (v_t->>'unit_price')::numeric;
    if v_q is null or v_q <= v_last then raise exception 'Each quantity must be higher than the one before (and more than 1).'; end if;
    if v_price is null or v_price <= 0 then raise exception 'Enter a price for every quantity.'; end if;
    if v_base is not null and v_price >= v_base then raise exception 'A quantity price must be lower than the normal price (% ETB).', v_base; end if;
    insert into public.product_price_tiers (product_id, min_qty, unit_price, label) values (p_product, v_q, round(v_price, 2), nullif(btrim(coalesce(v_t->>'label', '')), ''));
    v_last := v_q; v_base := least(coalesce(v_base, v_price), v_price);
  end loop;
  perform public.write_activity('price_tiers_saved', 'marketing', 'Quantity prices saved for ' || v_p.name, jsonb_build_object('product_id', p_product));
end $$;
revoke all on function public.save_price_tiers(uuid, jsonb) from public, anon;
grant execute on function public.save_price_tiers(uuid, jsonb) to authenticated;

-- Checkout: the same place_order as 0044, with one added line that applies the quantity price.
create or replace function public.place_order(
  p_items jsonb, p_name text, p_phone text, p_email text, p_location text, p_notes text, p_method text, p_key text, p_website text,
  p_city uuid, p_zone uuid, p_lat double precision, p_lng double precision, p_accuracy real
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_set public.checkout_settings%rowtype; v_o public.orders%rowtype; v_item jsonb; v_p public.products%rowtype; v_qty numeric; v_price numeric;
  v_sub numeric := 0; v_fee numeric := 0; v_n int := 0; v_seen uuid[] := '{}'; v_pid uuid; v_pay uuid; v_ref text; v_recent int; v_q jsonb;
begin
  if btrim(coalesce(p_website, '')) <> '' then raise exception 'Something went wrong. Please try again.'; end if;
  p_name := btrim(coalesce(p_name, '')); p_phone := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
  p_email := nullif(btrim(coalesce(p_email, '')), ''); p_location := btrim(coalesce(p_location, '')); p_notes := nullif(btrim(coalesce(p_notes, '')), '');
  p_key := btrim(coalesce(p_key, ''));
  if char_length(p_key) not between 16 and 80 then raise exception 'Please reload the page and try again.'; end if;
  if char_length(p_name) not between 2 and 120 then raise exception 'Please enter your name.'; end if;
  if char_length(p_phone) not between 6 and 20 then raise exception 'Please enter a valid phone number.'; end if;
  if char_length(p_location) not between 2 and 160 then raise exception 'Please enter the delivery address.'; end if;
  if p_email is not null and (char_length(p_email) > 160 or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Please enter a valid email address.'; end if;
  if p_notes is not null and char_length(p_notes) > 500 then raise exception 'Delivery instructions are too long (500 characters max).'; end if;
  if jsonb_typeof(coalesce(p_items, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty.'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Please order at most 30 different products at a time.'; end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Invalid position.'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then raise exception 'Invalid position.'; end if;
  if p_lat is not null and p_accuracy is not null and p_accuracy > 5000 then raise exception 'The GPS signal is too weak.'; end if;
  if p_city is not null then
    if not exists (select 1 from public.cities where id = p_city and active) then raise exception 'Please choose a city from the list.'; end if;
    if p_zone is not null and not exists (select 1 from public.city_zones where id = p_zone and city_id = p_city and active) then raise exception 'That area does not belong to the chosen city.'; end if;
    if p_zone is null and exists (select 1 from public.city_zones where city_id = p_city and active) then raise exception 'Please choose your area in this city.'; end if;
  elsif p_zone is not null then
    raise exception 'Please choose a city from the list.';
  end if;

  v_o := (select o from public.orders o where o.idempotency_key = p_key);
  if v_o.id is not null then
    v_ref := (select reference from public.payments where order_id = v_o.id order by created_at desc limit 1);
    return jsonb_build_object('order_number', v_o.order_number, 'payment_reference', v_ref, 'total', v_o.total_amount, 'delivery_fee', v_o.delivery_fee, 'repeat', true);
  end if;

  v_set := (select s from public.checkout_settings s where s.id);
  if p_method = 'cod' and not v_set.cod_enabled then raise exception 'Cash on Delivery is not available right now.'; end if;
  if p_method = 'bank_transfer' and not (v_set.bank_enabled and v_set.account_number is not null) then raise exception 'Bank transfer is not available right now.'; end if;
  if p_method = 'telebirr' and not (v_set.telebirr_enabled and v_set.telebirr_number is not null) then raise exception 'Telebirr is not available right now.'; end if;
  if p_method = 'ebirr' and not (v_set.ebirr_enabled and v_set.ebirr_number is not null) then raise exception 'eBirr is not available right now.'; end if;
  if p_method not in ('cod', 'bank_transfer', 'telebirr', 'ebirr') then raise exception 'Choose how you want to pay.'; end if;

  v_recent := (select count(*) from public.orders where phone = p_phone and channel = 'checkout' and created_at > now() - interval '1 hour');
  if v_recent >= 5 then raise exception 'Too many orders from this number. Please try again later.'; end if;

  insert into public.orders (customer_name, phone, email, delivery_location, delivery_notes, status, total_amount, amount_paid, channel, customer_id, idempotency_key, city_id, zone_id)
  values (p_name, p_phone, p_email, p_location, p_notes, case when p_method = 'cod' then 'confirmed' else 'pending' end, 0, 0, 'checkout', auth.uid(), p_key, p_city, p_zone)
  returning * into v_o;
  if p_lat is not null then
    insert into public.order_locations (order_id, lat, lng, accuracy_m, captured_at) values (v_o.id, p_lat, p_lng, p_accuracy, now())
    on conflict (order_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy_m = excluded.accuracy_m, captured_at = now();
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    begin v_pid := (v_item->>'product_id')::uuid; v_qty := (v_item->>'quantity')::numeric;
    exception when others then raise exception 'One of the products in your cart is not valid.'; end;
    if v_pid is null or v_qty is null or v_qty <= 0 or v_qty > 100000 then raise exception 'Check the quantities in your cart.'; end if;
    if v_pid = any(v_seen) then raise exception 'A product appears twice in your cart.'; end if;
    v_seen := v_seen || v_pid;
    v_p := (select p from public.products p where p.id = v_pid and p.active and p.audience in ('b2c', 'both') and exists (select 1 from public.public_products pp where pp.id = p.id));
    if v_p.id is null then raise exception 'A product in your cart is no longer available.'; end if;
    if v_p.retail_price is null or v_p.retail_price <= 0 then raise exception '% is sold by quote. Please send a price request for it.', v_p.name; end if;
    if v_p.stock_quantity < v_qty then raise exception 'Only % % of % in stock.', greatest(v_p.stock_quantity, 0), v_p.unit, v_p.name; end if;
    v_price := case when v_p.sale_price is not null and v_p.sale_price > 0 and v_p.sale_price < v_p.retail_price then v_p.sale_price else v_p.retail_price end;
    v_price := public._tier_unit_price(v_p.id, v_qty, v_price);
    insert into public.order_items (order_id, product_id, product_name, quantity, unit, unit_price) values (v_o.id, v_p.id, v_p.name, v_qty, v_p.unit, v_price);
    v_sub := v_sub + round(v_qty * v_price, 2); v_n := v_n + 1;
  end loop;

  v_q := public._delivery_fee(p_items, p_city, p_zone, p_lat, p_lng, v_sub);
  v_fee := (v_q->>'fee')::numeric;
  update public.orders set total_amount = v_sub + v_fee, delivery_fee = v_fee, delivery_fee_source = v_q->>'source', delivery_distance_km = (v_q->>'distanceKm')::numeric where id = v_o.id;

  insert into public.payments (order_id, method, amount, status) values (v_o.id, p_method, v_sub + v_fee, 'pending') returning id, reference into v_pay, v_ref;
  perform public.pay_event(v_pay, 'order_placed', null, 'pending', case when p_method = 'cod' then 'Cash on Delivery chosen. Payment is collected on delivery.' else 'Transfer chosen (' || p_method || '). Waiting for the transfer details.' end, 'customer');
  return jsonb_build_object('order_number', v_o.order_number, 'payment_reference', v_ref, 'total', v_sub + v_fee, 'delivery_fee', v_fee, 'method', p_method, 'repeat', false);
end $$;
