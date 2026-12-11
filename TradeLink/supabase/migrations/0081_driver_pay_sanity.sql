-- Driver pay sanity: a delivery can never carry an absurd driver pay again.
-- 1) Hand-set pay is capped at 20,000 ETB (was 1,000,000).
-- 2) Rule-based pay (base + per-km x distance) is left "not set" instead of being saved when the result is above 20,000 ETB
--    (usually a customer or supplier with wrong map coordinates), so staff set it by hand.
-- 3) Any pay already above 20,000 ETB is cleared to "not set" and written to the activity log. It drops out of the
--    delivery margin and the driver's balance until the right amount is entered on the Deliveries page.

create or replace function public.ops_set_driver_fee(p_delivery uuid, p_fee numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_fee is null or p_fee < 0 or p_fee > 20000 then raise exception 'Enter the driver pay in ETB (up to 20,000).'; end if;
  if not exists (select 1 from public.deliveries where id = p_delivery) then raise exception 'Delivery not found.'; end if;
  insert into public.delivery_progress (delivery_id, driver_fee) values (p_delivery, round(p_fee, 2))
  on conflict (delivery_id) do update set driver_fee = round(p_fee, 2), updated_at = now();
end $$;

create or replace function public._driver_pay_for(p_delivery uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_r public.driver_pay_rules%rowtype; v_slat double precision; v_slng double precision; v_clat double precision; v_clng double precision; v_km numeric; v_pay numeric;
begin
  v_o := (select o from public.orders o join public.deliveries d on d.order_id = o.id where d.id = p_delivery);
  if v_o.id is null or v_o.city_id is null then return null; end if;
  v_r := (select r from public.driver_pay_rules r where r.city_id = v_o.city_id and r.active and r.zone_id is not distinct from v_o.zone_id);
  if v_r.id is null and v_o.zone_id is not null then
    v_r := (select r from public.driver_pay_rules r where r.city_id = v_o.city_id and r.active and r.zone_id is null);
  end if;
  if v_r.id is null then return null; end if;
  if v_r.per_km = 0 then v_pay := round(v_r.base_pay, 2);
  else
    v_slat := (select p.supplier_lat from public.delivery_points(p_delivery) p);
    v_slng := (select p.supplier_lng from public.delivery_points(p_delivery) p);
    v_clat := (select p.customer_lat from public.delivery_points(p_delivery) p);
    v_clng := (select p.customer_lng from public.delivery_points(p_delivery) p);
    if v_slat is null or v_slng is null or v_clat is null or v_clng is null then return null; end if;
    v_km := public._km(v_slat, v_slng, v_clat, v_clng) * v_r.road_factor;
    v_pay := round(v_r.base_pay + v_r.per_km * v_km, 2);
  end if;
  if v_pay is null or v_pay > 20000 then return null; end if;   -- looks wrong (bad map position?): leave it for staff to set
  return v_pay;
end $$;

-- Clear what is already wrong. The rows cleared are shown when this runs.
-- (The old amount is read first: RETURNING after an UPDATE would only show the new, empty value.)
with old as (
  select delivery_id, driver_fee as was from public.delivery_progress where driver_fee > 20000 for update
), fixed as (
  update public.delivery_progress dp set driver_fee = null, updated_at = now() from old where dp.delivery_id = old.delivery_id
  returning dp.delivery_id
), logged as (
  select public.write_activity('driver_pay_cleared', 'delivery', 'Driver pay of ' || old.was || ' ETB looked wrong and was cleared', jsonb_build_object('delivery_id', old.delivery_id, 'was', old.was)) from old join fixed using (delivery_id)
)
select old.delivery_id, o.order_number, coalesce(nullif(btrim(p.full_name), ''), p.email) as driver, old.was as cleared_pay, (select count(*) from logged) as logged
from old
left join public.deliveries d on d.id = old.delivery_id
left join public.orders o on o.id = d.order_id
left join public.profiles p on p.id = d.assigned_to;
