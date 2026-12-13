-- 0096: the driver sees what he will earn on every delivery, as a percentage of the delivery fee the owner decides.
-- Additive. Run after 0082. Nothing changes until the owner sets a percentage (Pricing > Driver pay > Default share).

alter table public.checkout_settings add column if not exists driver_pay_pct numeric(5,2) check (driver_pay_pct is null or (driver_pay_pct >= 0 and driver_pay_pct <= 100));

-- Default pay for a delivery: a city or zone rule wins; with no rule, the default share of the delivery fee is used.
create or replace function public._driver_pay_for(p_delivery uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_r public.driver_pay_rules%rowtype; v_slat double precision; v_slng double precision; v_clat double precision; v_clng double precision; v_km numeric; v_pay numeric; v_g numeric;
begin
  v_o := (select o from public.orders o join public.deliveries d on d.order_id = o.id where d.id = p_delivery);
  if v_o.id is null then return null; end if;
  if v_o.city_id is not null then
    v_r := (select r from public.driver_pay_rules r where r.city_id = v_o.city_id and r.active and r.zone_id is not distinct from v_o.zone_id);
    if v_r.id is null and v_o.zone_id is not null then
      v_r := (select r from public.driver_pay_rules r where r.city_id = v_o.city_id and r.active and r.zone_id is null);
    end if;
  end if;
  if v_r.id is null then
    v_g := (select s.driver_pay_pct from public.checkout_settings s where s.id);
    if v_g is null or v_g <= 0 then return null; end if;
    v_pay := round(coalesce(v_o.delivery_fee, 0) * v_g / 100, 2);
    if v_pay <= 0 or v_pay > 20000 then return null; end if;
    return v_pay;
  end if;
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

-- The driver's job list now shows the expected pay straight away (pay typed by hand still wins).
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
        'id', d.id, 'ref', o.order_number, 'status', d.status, 'customer', o.customer_name, 'phone', o.phone, 'address', coalesce(o.delivery_location, ''),
        'notes', o.delivery_notes, 'accepted', pr.accepted_at is not null, 'pickedUp', pr.picked_up_at is not null,
        'fee', coalesce(pr.driver_fee, public._driver_pay_for(d.id)), 'createdAt', d.created_at,
        'items', coalesce((select string_agg(oi.quantity || ' ' || oi.unit || ' ' || oi.product_name, ', ') from public.order_items oi where oi.order_id = o.id), ''),
        'supplier', case when x.supplier_lat is null then null else jsonb_build_object('name', coalesce(x.supplier_name, 'Pickup'), 'lat', x.supplier_lat, 'lng', x.supplier_lng) end,
        'dropoff', case when x.customer_lat is null then null else jsonb_build_object('lat', x.customer_lat, 'lng', x.customer_lng) end
      ) order by d.created_at)
      from public.deliveries d join public.orders o on o.id = d.order_id
      left join public.delivery_progress pr on pr.delivery_id = d.id
      cross join lateral public.delivery_points(d.id) x
      where d.assigned_to = auth.uid() and d.status in ('assigned', 'in_transit')
    ), '[]'::jsonb));
end $$;
revoke all on function public.driver_my_jobs() from public, anon;
grant execute on function public.driver_my_jobs() to authenticated;

-- The owner's default share, shown and saved in Pricing.
create or replace function public.ops_driver_pay_pct() returns numeric
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return (select s.driver_pay_pct from public.checkout_settings s where s.id);
end $$;
revoke all on function public.ops_driver_pay_pct() from public, anon;
grant execute on function public.ops_driver_pay_pct() to authenticated;

create or replace function public.ops_set_driver_pay_pct(p_pct numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission('pricing.manage') then raise exception 'Only the owner can change driver pay.' using errcode = '42501'; end if;
  if p_pct is not null and (p_pct < 0 or p_pct > 100) then raise exception 'The percentage must be between 0 and 100.'; end if;
  update public.checkout_settings set driver_pay_pct = case when p_pct is null or p_pct = 0 then null else round(p_pct, 2) end where id;
  perform public.write_activity('driver_pay_pct_saved', 'pricing', 'Default driver share saved', jsonb_build_object('pct', p_pct));
end $$;
revoke all on function public.ops_set_driver_pay_pct(numeric) from public, anon;
grant execute on function public.ops_set_driver_pay_pct(numeric) to authenticated;
