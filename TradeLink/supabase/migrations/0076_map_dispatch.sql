-- TradeLink: orders that still need a driver, for the admin live map (read only, additive, safe to re-run).
-- Gives the map the pickup and customer points of every ready order without a delivery, and which online drivers may take it
-- (the city rule is applied), so the map can suggest the nearest driver.
create or replace function public.ops_map_dispatch() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_on boolean;
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  v_on := exists (select 1 from public.cities where active);
  return jsonb_build_object('agents', coalesce((
    select jsonb_agg(jsonb_build_object('agentId', a.id, 'profileId', a.profile_id)) from public.delivery_agents a
  ), '[]'::jsonb), 'orders', coalesce((
    select jsonb_agg(x.j order by x.created_at) from (
      select o.created_at, jsonb_build_object(
        'orderId', o.id, 'ref', o.order_number, 'customer', o.customer_name, 'area', coalesce(o.delivery_location, ''),
        'cityId', o.city_id, 'needsCity', v_on and o.city_id is null, 'readyAt', o.created_at,
        'lat', ol.lat, 'lng', ol.lng,
        'suppliers', coalesce((
          select jsonb_agg(jsonb_build_object('name', s.name, 'lat', coalesce(w.lat, sl.lat), 'lng', coalesce(w.lng, sl.lng)) order by s.name)
          from (select distinct pr.supplier_id from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = o.id and pr.supplier_id is not null) u
          join public.suppliers s on s.id = u.supplier_id
          left join public.order_fulfilments f on f.order_id = o.id and f.supplier_id = s.id
          left join public.supplier_warehouses w on w.id = f.pickup_warehouse_id
          left join public.supplier_locations sl on sl.supplier_id = s.id
        ), '[]'::jsonb),
        'drivers', case when v_on and o.city_id is null then '[]'::jsonb else coalesce((
          select jsonb_agg(jsonb_build_object('agentId', a.id, 'profileId', a.profile_id, 'name', a.name))
          from public.delivery_agents a join public.profiles p on p.id = a.profile_id
          where p.active = true and p.role = 'delivery' and a.status <> 'offline'
            and (not v_on or exists (select 1 from public.driver_cities dc where dc.profile_id = p.id and dc.city_id = o.city_id))
        ), '[]'::jsonb) end
      ) as j
      from public.orders o
      left join public.order_locations ol on ol.order_id = o.id
      where o.status = 'ready'
        and not exists (select 1 from public.deliveries d where d.order_id = o.id and d.status <> 'failed')
        and not exists (select 1 from public.order_fulfilments f where f.order_id = o.id and f.status = 'at_hub')
      order by o.created_at
      limit 100
    ) x
  ), '[]'::jsonb));
end $$;
revoke all on function public.ops_map_dispatch() from public, anon;
grant execute on function public.ops_map_dispatch() to authenticated;
