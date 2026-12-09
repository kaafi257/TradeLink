-- 0074: Repair the order page after 0072 (multi-supplier delivery).
-- 0072 first replaced track_order, the function the order page uses to load an order, with a different one, so the page stayed blank after "Confirm order".
-- This puts track_order back exactly as it was (0025) and gives the supplier and driver progress its own name, track_order_split. Re-runnable.

create or replace function public.track_order(p_number text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  select * into v_o from public.orders where order_number = upper(btrim(coalesce(p_number, ''))) and channel = 'checkout';
  -- One message for "no such order" and "wrong phone", so order numbers cannot be probed.
  if not found or char_length(v_phone) < 6 or right(v_o.phone, 9) <> right(v_phone, 9) then raise exception 'We could not find an order with those details.'; end if;
  return public.order_view(v_o.id);
end $$;
revoke execute on function public.track_order(text, text) from public;
grant execute on function public.track_order(text, text) to anon, authenticated;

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
revoke all on function public.track_order_split(text, text) from public;
grant execute on function public.track_order_split(text, text) to anon, authenticated;
