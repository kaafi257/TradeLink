-- 0075: A supplier sees a customer order as soon as its payment is verified (order confirmed), not only after a driver is assigned.
-- The card shows the supplier's own items with picture, size, code, quantity, price and total. Never the customer's name, phone or address.
-- Before a driver is chosen the card says "Driver not chosen yet"; the supplier can already set the packages and tap Ready for pickup.
-- Replaces supplier_fulfilments only (same name and result shape, with the item picture and details added). Re-runnable.

create or replace function public.supplier_fulfilments() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_sup uuid := public.my_supplier_id();
begin
  if auth.uid() is null or v_sup is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id, 'ref', o.order_number, 'status', f.status, 'createdAt', f.created_at, 'readyAt', f.ready_at, 'readyNote', f.ready_note,
      'driver', (select coalesce(nullif(btrim(p.full_name), ''), 'A driver') from public.profiles p where p.id = d.assigned_to),
      'assigned', d.id is not null,
      'shop', (select s.name from public.suppliers s where s.id = v_sup),
      'pickupId', f.pickup_warehouse_id,
      'packages', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'n', x.idx, 'code', x.code, 'pickedUp', x.picked_up_at is not null) order by x.idx) from public.fulfilment_packages x where x.fulfilment_id = f.id), '[]'::jsonb),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('name', pr.name, 'size', pr.package_size, 'qty', oi.quantity, 'unit', oi.unit, 'price', oi.unit_price, 'total', oi.line_total, 'image', pr.image_url, 'sku', pr.sku, 'brand', pr.brand, 'category', pr.category, 'about', left(pr.description, 160)) order by oi.id)
                         from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = f.order_id and pr.supplier_id = v_sup), '[]'::jsonb),
      'total', coalesce((select sum(oi.line_total) from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = f.order_id and pr.supplier_id = v_sup), 0))
      order by (f.status = 'ready'), f.created_at)
    from public.order_fulfilments f join public.orders o on o.id = f.order_id
    left join public.deliveries d on d.id = f.delivery_id and d.status <> 'failed'
    where f.supplier_id = v_sup and f.status in ('preparing', 'ready') and o.status in ('confirmed', 'processing', 'ready', 'dispatched')
      and (d.id is null or d.status in ('assigned', 'in_transit'))
  ), '[]'::jsonb);
end $$;
