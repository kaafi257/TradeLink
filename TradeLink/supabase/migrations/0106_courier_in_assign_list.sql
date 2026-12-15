-- 0106: courier / bus orders now appear in Payments -> Assign driver, like any other paid order. The driver collects from the supplier and takes it to the courier office.
create or replace function public.payments_to_assign() returns table (order_id uuid, order_number text, customer_name text, delivery_location text, total_amount numeric, amount_paid numeric, status text, held_reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (coalesce(public.has_permission('payments.verify'), false) or coalesce(public.has_permission('deliveries.assign'), false)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.customer_name,
    case when o.delivery_mode = 'courier'
      then 'Courier order to ' || coalesce((select c.name from public.cities c where c.id = o.city_id), 'another city') || ' · drop at ' || coalesce((select cr.name from public.couriers cr where cr.id = o.courier_id), 'courier (not chosen yet)')
      else o.delivery_location end,
    o.total_amount, o.amount_paid, o.status,
    (select p.name || ': ' || oi.quantity::text || ' needed, ' || greatest(p.stock_quantity, 0)::text || ' in stock'
       from public.order_items oi join public.products p on p.id = oi.product_id
      where oi.order_id = o.id and p.supplier_product_id is null and p.stock_quantity < oi.quantity limit 1)
  from public.orders o
  where o.status in ('confirmed', 'ready')
    and (coalesce(o.amount_paid, 0) > 0 or exists (select 1 from public.payments pc where pc.order_id = o.id and pc.method = 'cod' and pc.status in ('pending', 'processing', 'paid')))
    and not exists (select 1 from public.payments pm where pm.order_id = o.id and pm.method in ('bank_transfer', 'telebirr', 'ebirr') and pm.status in ('pending', 'submitted', 'processing'))
    and not exists (select 1 from public.deliveries d where d.order_id = o.id and d.status <> 'failed')
  order by o.created_at;
end $$;
revoke execute on function public.payments_to_assign() from public, anon;
grant execute on function public.payments_to_assign() to authenticated;
