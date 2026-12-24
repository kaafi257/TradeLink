-- 0119: a different price for each size (1 L / 5 L / 20 L, 10 mm / 12 mm ...). Safe to run more than once.
-- Adds two optional columns to the sizes, shows them to the shop, and re-creates place_order (the 0097 version) so the
-- price of the size the customer chose is worked out ON THE SERVER. A size without its own price is sold at the product price.
-- Needs 0006 (sizes) and 0097 (current place_order).
alter table public.product_options add column if not exists price numeric(14,2) check (price is null or price > 0);
alter table public.product_options add column if not exists sale_price numeric(14,2) check (sale_price is null or sale_price > 0);

create or replace view public.public_product_options as
select o.id, o.product_id, o.kind, o.label, o.color_hex, o.sort_order, o.price, o.sale_price
from public.product_options o join public.public_products p on p.id = o.product_id;
grant select on public.public_product_options to anon, authenticated;

create or replace function public.place_order(
  p_items jsonb, p_name text, p_phone text, p_email text, p_location text, p_notes text, p_method text, p_key text, p_website text,
  p_city uuid, p_zone uuid, p_lat double precision, p_lng double precision, p_accuracy real
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_set public.checkout_settings%rowtype; v_o public.orders%rowtype; v_item jsonb; v_p public.products%rowtype; v_qty numeric; v_price numeric;
  v_sub numeric := 0; v_fee numeric := 0; v_n int := 0; v_seen uuid[] := '{}'; v_pid uuid; v_pay uuid; v_ref text; v_recent int; v_q jsonb; v_size text; v_opt public.product_options%rowtype; v_priced boolean; v_name text;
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
    -- A size can carry its own price. When the product has priced sizes the customer must have chosen one of them.
    v_size := nullif(btrim(coalesce(v_item->>'size', '')), '');
    v_priced := exists (select 1 from public.product_options o where o.product_id = v_p.id and o.kind = 'size' and o.price is not null);
    v_opt := null; v_name := v_p.name;
    if v_size is not null then
      v_opt := (select o from public.product_options o where o.product_id = v_p.id and o.kind = 'size' and lower(btrim(o.label)) = lower(v_size) limit 1);
      if v_opt.id is null then raise exception 'The size % is not available for %.', v_size, v_p.name; end if;
      v_name := v_p.name || ' (' || v_opt.label || ')';
    elsif v_priced then
      raise exception 'Please choose a size for %.', v_p.name;
    end if;
    if v_opt.id is not null and v_opt.price is not null then
      v_price := case when v_opt.sale_price is not null and v_opt.sale_price > 0 and v_opt.sale_price < v_opt.price then v_opt.sale_price else v_opt.price end;
    else
      v_price := case when v_p.sale_price is not null and v_p.sale_price > 0 and v_p.sale_price < v_p.retail_price then v_p.sale_price else v_p.retail_price end;
      v_price := public._tier_unit_price(v_p.id, v_qty, v_price);
    end if;
    insert into public.order_items (order_id, product_id, product_name, quantity, unit, unit_price) values (v_o.id, v_p.id, v_name, v_qty, v_p.unit, v_price);
    v_sub := v_sub + round(v_qty * v_price, 2); v_n := v_n + 1;
  end loop;

  v_q := public._delivery_fee(p_items, p_city, p_zone, p_lat, p_lng, v_sub);
  v_fee := (v_q->>'fee')::numeric;
  update public.orders set total_amount = v_sub + v_fee, delivery_fee = v_fee, delivery_fee_source = v_q->>'source', delivery_distance_km = (v_q->>'distanceKm')::numeric where id = v_o.id;

  insert into public.payments (order_id, method, amount, status) values (v_o.id, p_method, v_sub + v_fee, 'pending') returning id, reference into v_pay, v_ref;
  perform public.pay_event(v_pay, 'order_placed', null, 'pending', case when p_method = 'cod' then 'Cash on Delivery chosen. Payment is collected on delivery.' else 'Transfer chosen (' || p_method || '). Waiting for the transfer details.' end, 'customer');
  return jsonb_build_object('order_number', v_o.order_number, 'payment_reference', v_ref, 'total', v_sub + v_fee, 'delivery_fee', v_fee, 'method', p_method, 'repeat', false);
end $$;
