-- The delivery fee distance no longer depends on the order of the items in the cart.
-- Before: the distance was measured from the FIRST product's supplier that had a map pin, so the same cart could cost different
-- amounts depending on item order (e.g. 31 vs 142 ETB). Now: it is measured from the supplier farthest from the customer
-- (among all suppliers in the cart that have a map pin). Same cart, same fee, whatever the order.
-- Extra suppliers still add the "extra pickup" fee (0072). Cities without a rate, and carts with no pinned supplier, keep today's flat fee.
-- Nothing changes in the data; only how the fee is calculated at checkout from now on.

create or replace function public._cart_far_supplier(p_items jsonb, p_lat double precision, p_lng double precision) returns table (lat double precision, lng double precision)
language sql stable security definer set search_path = public as $$
  select sl.lat, sl.lng
  from (select distinct pr.supplier_id
        from jsonb_array_elements(case when jsonb_typeof(coalesce(p_items, 'null'::jsonb)) = 'array' then p_items else '[]'::jsonb end) as it(v)
        join public.products pr on pr.id = (case when (it.v->>'product_id') ~ '^[0-9a-fA-F-]{36}$' then (it.v->>'product_id')::uuid end)
        where pr.supplier_id is not null) s
  join public.supplier_locations sl on sl.supplier_id = s.supplier_id
  where sl.lat is not null and sl.lng is not null
  order by public._km(sl.lat, sl.lng, p_lat, p_lng) desc nulls last, s.supplier_id
  limit 1
$$;
revoke all on function public._cart_far_supplier(jsonb, double precision, double precision) from public, anon, authenticated;

-- Same function as before (0044), with one change: the supplier point is the farthest pinned supplier.
create or replace function public._delivery_fee_base(p_items jsonb, p_city uuid, p_zone uuid, p_lat double precision, p_lng double precision, p_sub numeric) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_set public.checkout_settings%rowtype; v_r public.delivery_fee_rules%rowtype; v_slat double precision; v_slng double precision; v_km numeric; v_fee numeric;
begin
  v_set := (select s from public.checkout_settings s where s.id);
  if v_set.free_delivery_over is not null and p_sub >= v_set.free_delivery_over then
    return jsonb_build_object('fee', 0, 'source', 'free', 'distanceKm', null, 'needsLocation', false);
  end if;
  v_r := (select r from public.delivery_fee_rules r where r.city_id = p_city and r.active and r.zone_id is not distinct from p_zone);
  if v_r.id is null and p_zone is not null then
    v_r := (select r from public.delivery_fee_rules r where r.city_id = p_city and r.active and r.zone_id is null);
  end if;
  if v_r.id is null then
    return jsonb_build_object('fee', coalesce(v_set.delivery_fee, 0), 'source', 'flat', 'distanceKm', null, 'needsLocation', false);
  end if;
  if v_r.per_km = 0 then
    v_fee := v_r.base_fee;
    return jsonb_build_object('fee', round(least(greatest(v_fee, coalesce(v_r.min_fee, 0)), coalesce(v_r.max_fee, v_fee)), 2), 'source', 'distance', 'distanceKm', null, 'needsLocation', false);
  end if;
  v_slat := (select s.lat from public._cart_far_supplier(p_items, p_lat, p_lng) s);
  v_slng := (select s.lng from public._cart_far_supplier(p_items, p_lat, p_lng) s);
  if p_lat is null or p_lng is null or v_slat is null then
    return jsonb_build_object('fee', coalesce(v_set.delivery_fee, 0), 'source', 'flat', 'distanceKm', null, 'needsLocation', p_lat is null or p_lng is null);
  end if;
  v_km := round(public._km(v_slat, v_slng, p_lat, p_lng) * v_r.road_factor, 2);
  v_fee := v_r.base_fee + v_r.per_km * v_km;
  v_fee := round(least(greatest(v_fee, coalesce(v_r.min_fee, 0)), coalesce(v_r.max_fee, v_fee)), 2);
  return jsonb_build_object('fee', v_fee, 'source', 'distance', 'distanceKm', v_km, 'needsLocation', false);
end $$;
revoke all on function public._delivery_fee_base(jsonb, uuid, uuid, double precision, double precision, numeric) from public, anon, authenticated;
