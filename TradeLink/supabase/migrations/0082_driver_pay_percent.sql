-- Driver pay as a share of what the customer paid for delivery.
-- A pay rule can now be a percentage of the order's delivery fee (with an optional lowest and highest pay).
-- When a delivery is completed with no pay typed by hand, the driver gets that share automatically.
-- Rules without a percentage work exactly as before (flat, per km, base + km). Nothing changes until the owner sets a percentage.
alter table public.driver_pay_rules add column if not exists pct numeric(5,2) check (pct is null or (pct >= 0 and pct <= 100));
alter table public.driver_pay_rules add column if not exists pay_min numeric(12,2) check (pay_min is null or pay_min >= 0);
alter table public.driver_pay_rules add column if not exists pay_max numeric(12,2) check (pay_max is null or pay_max >= 0);

create or replace function public.ops_pricing() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'canEdit', public.has_permission('pricing.manage'),
    'flat', (select jsonb_build_object('fee', s.delivery_fee, 'freeOver', s.free_delivery_over) from public.checkout_settings s where s.id),
    'fee', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'cityId', r.city_id, 'zoneId', r.zone_id, 'base', r.base_fee, 'perKm', r.per_km, 'min', r.min_fee, 'max', r.max_fee, 'road', r.road_factor, 'active', r.active)) from public.delivery_fee_rules r), '[]'::jsonb),
    'pay', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'cityId', r.city_id, 'zoneId', r.zone_id, 'base', r.base_pay, 'perKm', r.per_km, 'road', r.road_factor, 'active', r.active, 'pct', r.pct, 'min', r.pay_min, 'max', r.pay_max)) from public.driver_pay_rules r), '[]'::jsonb));
end $$;

drop function if exists public.ops_save_pay_rule(uuid, uuid, numeric, numeric, numeric, boolean);
create or replace function public.ops_save_pay_rule(p_city uuid, p_zone uuid, p_base numeric, p_per_km numeric, p_road numeric, p_active boolean,
                                                    p_pct numeric default null, p_min numeric default null, p_max numeric default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null or not public.has_permission('pricing.manage') then raise exception 'Only the owner can change driver pay.' using errcode = '42501'; end if;
  perform public._check_scope(p_city, p_zone);
  if p_pct is not null then
    if p_pct < 0 or p_pct > 100 then raise exception 'The percentage must be between 0 and 100.'; end if;
    if p_min is not null and p_max is not null and p_max < p_min then raise exception 'The highest pay cannot be below the lowest pay.'; end if;
    if coalesce(p_min, 0) > 20000 or coalesce(p_max, 0) > 20000 then raise exception 'Driver pay cannot be above 20,000 ETB.'; end if;
    p_base := 0; p_per_km := 0; p_road := 1;
  else
    p_min := null; p_max := null;
    if p_base is null or p_base < 0 or p_per_km is null or p_per_km < 0 then raise exception 'Enter the base pay and the pay per km (0 or more).'; end if;
    if coalesce(p_road, 1) not between 1 and 3 then raise exception 'The road factor must be between 1 and 3.'; end if;
  end if;
  insert into public.driver_pay_rules (city_id, zone_id, base_pay, per_km, road_factor, active, pct, pay_min, pay_max)
  values (p_city, p_zone, round(p_base, 2), round(p_per_km, 2), coalesce(p_road, 1), coalesce(p_active, true), round(p_pct, 2), round(p_min, 2), round(p_max, 2))
  on conflict (city_id, coalesce(zone_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update
    set base_pay = excluded.base_pay, per_km = excluded.per_km, road_factor = excluded.road_factor, active = excluded.active,
        pct = excluded.pct, pay_min = excluded.pay_min, pay_max = excluded.pay_max, updated_at = now()
  returning id into v_id;
  perform public.write_activity('pay_rule_saved', 'pricing', 'Driver pay rule saved', jsonb_build_object('rule_id', v_id, 'city_id', p_city, 'zone_id', p_zone, 'pct', p_pct));
  return v_id;
end $$;
revoke all on function public.ops_save_pay_rule(uuid, uuid, numeric, numeric, numeric, boolean, numeric, numeric, numeric) from public, anon;
grant execute on function public.ops_save_pay_rule(uuid, uuid, numeric, numeric, numeric, boolean, numeric, numeric, numeric) to authenticated;

-- Default pay for a delivered job. A percentage rule takes its share of what the customer paid for delivery
-- (clamped to the lowest/highest pay). Pay above 20,000 ETB, or nothing to pay, is left "not set" for staff to enter by hand.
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
  if v_r.pct is not null then
    v_pay := round(coalesce(v_o.delivery_fee, 0) * v_r.pct / 100, 2);
    if v_r.pay_min is not null then v_pay := greatest(v_pay, v_r.pay_min); end if;
    if v_r.pay_max is not null then v_pay := least(v_pay, v_r.pay_max); end if;
  elsif v_r.per_km = 0 then v_pay := round(v_r.base_pay, 2);
  else
    v_slat := (select p.supplier_lat from public.delivery_points(p_delivery) p);
    v_slng := (select p.supplier_lng from public.delivery_points(p_delivery) p);
    v_clat := (select p.customer_lat from public.delivery_points(p_delivery) p);
    v_clng := (select p.customer_lng from public.delivery_points(p_delivery) p);
    if v_slat is null or v_slng is null or v_clat is null or v_clng is null then return null; end if;
    v_km := public._km(v_slat, v_slng, v_clat, v_clng) * v_r.road_factor;
    v_pay := round(v_r.base_pay + v_r.per_km * v_km, 2);
  end if;
  if v_pay is null or v_pay <= 0 or v_pay > 20000 then return null; end if;
  return v_pay;
end $$;
revoke all on function public._driver_pay_for(uuid) from public, anon, authenticated;
