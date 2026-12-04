-- 0054: finish a paid order automatically (record sale, take stock, make it Ready) and list paid orders waiting for a driver.
-- Additive: two new functions. record_sale and the payment functions are not changed.

create or replace function public.complete_paid_order(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_item record; v_sale uuid; v_new numeric; v_method text;
begin
  if auth.uid() is null or not (coalesce(public.has_permission('payments.verify'), false) or coalesce(public.has_permission('sales.record'), false) or coalesce(public.has_permission('deliveries.assign'), false)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into v_o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.status in ('ready', 'dispatched', 'completed') or exists (select 1 from public.sales where order_id = p_order) then return 'already'; end if;
  if v_o.status <> 'confirmed' then return 'waiting'; end if;
  if coalesce(v_o.amount_paid, 0) <= 0 then return 'waiting'; end if;
  if exists (select 1 from public.payments where order_id = p_order and method in ('bank_transfer', 'telebirr', 'ebirr') and status in ('pending', 'submitted', 'processing')) then return 'waiting'; end if;

  select case when method in ('telebirr', 'ebirr') then 'mobile_money' when method = 'bank_transfer' then 'bank_transfer' else 'cash' end into v_method
    from public.payments where order_id = p_order and status = 'paid' order by coalesce(verified_at, updated_at) desc limit 1;
  v_method := coalesce(v_method, 'bank_transfer');

  begin
    perform set_config('app.stock_rpc', 'on', true);
    for v_item in select oi.*, p.name as pname, p.supplier_product_id as spid from public.order_items oi left join public.products p on p.id = oi.product_id where oi.order_id = p_order loop
      if v_item.product_id is null then raise exception 'A product on this order no longer exists.'; end if;
      if v_item.spid is not null then
        perform public.listing_take_stock(v_item.spid, v_item.quantity, v_o.order_number, v_item.pname);
      else
        begin
          update public.products set stock_quantity = stock_quantity - v_item.quantity where id = v_item.product_id returning stock_quantity into v_new;
        exception when check_violation then
          raise exception 'Not enough stock of % for this order.', v_item.pname;
        end;
      end if;
      insert into public.inventory_movements (product_id, movement_type, quantity, reference, notes, created_by)
      values (v_item.product_id, 'sale', v_item.quantity, v_o.order_number, 'Sale for ' || v_o.customer_name, auth.uid());
    end loop;
    insert into public.sales (order_id, customer_name, total_amount, amount_paid, payment_method)
    values (p_order, v_o.customer_name, v_o.total_amount, least(v_o.amount_paid, v_o.total_amount), v_method) returning id into v_sale;
    insert into public.sale_commissions (sale_id, order_id, supplier_id, product_id, supplier_product_id, product_name, quantity,
                                         selling_unit_price, supplier_unit_price, rate, supplier_amount, commission, supplier_earning)
    select v_sale, p_order, p.supplier_id, p.id, p.supplier_product_id, oi.product_name, oi.quantity, oi.unit_price, p.wholesale_price, s.fee_rate,
           round(oi.quantity * p.wholesale_price, 2),
           round(oi.quantity * p.wholesale_price * s.fee_rate / 100, 2),
           round(oi.quantity * p.wholesale_price, 2) - round(oi.quantity * p.wholesale_price * s.fee_rate / 100, 2)
    from public.order_items oi
    join public.products p on p.id = oi.product_id and p.supplier_product_id is not null
    join public.suppliers s on s.id = p.supplier_id
    where oi.order_id = p_order;
    update public.orders set status = 'ready' where id = p_order;
  exception when others then
    if sqlerrm like 'Not enough stock%' then return 'low_stock'; end if;
    raise;
  end;
  perform public.write_activity('sale_auto', 'orders', 'Order ' || v_o.order_number || ' finished automatically after payment', jsonb_build_object('order_id', p_order, 'sale_id', v_sale));
  return 'done';
end $$;
revoke execute on function public.complete_paid_order(uuid) from public, anon;
grant execute on function public.complete_paid_order(uuid) to authenticated;

create or replace function public.payments_to_assign() returns table (order_id uuid, order_number text, customer_name text, delivery_location text, total_amount numeric, amount_paid numeric, status text, held_reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (coalesce(public.has_permission('payments.verify'), false) or coalesce(public.has_permission('deliveries.assign'), false)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.customer_name, o.delivery_location, o.total_amount, o.amount_paid, o.status,
    (select p.name || ': ' || oi.quantity::text || ' needed, ' || greatest(p.stock_quantity, 0)::text || ' in stock'
       from public.order_items oi join public.products p on p.id = oi.product_id
      where oi.order_id = o.id and p.supplier_product_id is null and p.stock_quantity < oi.quantity limit 1)
  from public.orders o
  where o.status in ('confirmed', 'ready') and coalesce(o.amount_paid, 0) > 0
    and not exists (select 1 from public.payments pm where pm.order_id = o.id and pm.method in ('bank_transfer', 'telebirr', 'ebirr') and pm.status in ('pending', 'submitted', 'processing'))
    and not exists (select 1 from public.deliveries d where d.order_id = o.id and d.status <> 'failed')
  order by o.created_at;
end $$;
revoke execute on function public.payments_to_assign() from public, anon;
grant execute on function public.payments_to_assign() to authenticated;
