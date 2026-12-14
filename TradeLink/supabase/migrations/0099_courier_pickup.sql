-- Courier delivery, part 3: the goods are collected from the supplier before they go to the courier.
-- New step "collected" between "to hand over" and "handed over", and each courier order lists what to collect from which supplier.
-- ADDITIVE and re-runnable. Needs 0097 and 0098.

do $$ begin
  if exists (select 1 from pg_constraint where conname = 'orders_courier_status_check') then alter table public.orders drop constraint orders_courier_status_check; end if;
  alter table public.orders add constraint orders_courier_status_check check (courier_status is null or courier_status in ('to_hand_over', 'collected', 'handed_over', 'in_transit', 'delivered'));
end $$;

create or replace function public.ops_courier_orders() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select o.id, o.order_number, o.customer_name, o.phone, o.delivery_location as address, c.name as city, o.total_amount, o.amount_paid, o.status,
           o.courier_id, cr.name as courier_name, o.courier_tracking as tracking, o.courier_status, o.courier_note as note, o.courier_handed_at, o.created_at,
           (coalesce(o.amount_paid, 0) >= o.total_amount and o.total_amount > 0) as paid,
           coalesce((select jsonb_agg(jsonb_build_object('supplier', g.supplier, 'location', g.location, 'lat', g.lat, 'lng', g.lng, 'items', g.items) order by g.supplier)
             from (select coalesce(sp.name, 'TradeLink stock') as supplier, sp.location as location, sl.lat as lat, sl.lng as lng,
                          jsonb_agg(jsonb_build_object('name', oi.product_name, 'qty', oi.quantity, 'unit', oi.unit) order by oi.product_name) as items
                   from public.order_items oi left join public.products pr on pr.id = oi.product_id left join public.suppliers sp on sp.id = pr.supplier_id left join public.supplier_locations sl on sl.supplier_id = sp.id
                   where oi.order_id = o.id group by sp.name, sp.location, sl.lat, sl.lng) g), '[]'::jsonb) as pickups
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
  if p_status not in ('to_hand_over', 'collected', 'handed_over', 'in_transit', 'delivered') then raise exception 'Unknown status.'; end if;
  v_o := (select o from public.orders o where o.id = p_order and o.delivery_mode = 'courier');
  if v_o.id is null then raise exception 'This is not a courier order.'; end if;
  if p_status in ('handed_over', 'in_transit', 'delivered') and p_courier is null then raise exception 'Choose the courier company first.'; end if;
  if coalesce(v_o.amount_paid, 0) < v_o.total_amount and p_status in ('handed_over', 'in_transit', 'delivered') then raise exception 'The order is not fully paid yet. Verify the payment before handing it to a courier.'; end if;
  update public.orders set courier_id = p_courier, courier_tracking = nullif(btrim(coalesce(p_tracking, '')), ''), courier_note = nullif(btrim(coalesce(p_note, '')), ''), courier_status = p_status,
    courier_handed_at = case when p_status in ('handed_over', 'in_transit', 'delivered') then coalesce(courier_handed_at, now()) else null end,
    status = case when p_status = 'delivered' then 'completed' when p_status in ('handed_over', 'in_transit') then 'dispatched' else status end
  where id = p_order;
  perform public.write_activity('courier_updated', 'deliveries', 'Courier delivery ' || p_status || ' for ' || v_o.order_number, jsonb_build_object('order', v_o.order_number, 'courier', p_courier, 'tracking', p_tracking, 'status', p_status));
end $$;
