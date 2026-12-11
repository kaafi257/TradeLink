-- TradeLink: cancel an open order from the live map, including orders with no delivery yet and orders already picked up.
-- Not for delivered orders. Writes the reason and who did it to the activity log. Safe to re-run.
create or replace function public.ops_force_cancel(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_why text := left(btrim(coalesce(p_reason, '')), 300);
begin
  if auth.uid() is null or not public.has_permission('deliveries.assign') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if char_length(v_why) < 5 then raise exception 'Write a reason (at least 5 characters).'; end if;
  select * into v_o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.status in ('cancelled', 'completed') or exists (select 1 from public.deliveries d where d.order_id = p_order and d.status = 'delivered') then
    raise exception 'This order is already finished or cancelled.';
  end if;
  update public.deliveries set status = 'failed', notes = left('Cancelled: ' || v_why, 500) where order_id = p_order and status in ('pending', 'assigned', 'in_transit');
  update public.order_fulfilments set status = 'cancelled' where order_id = p_order and status <> 'delivered';
  update public.orders set status = 'cancelled' where id = p_order;
  perform public.write_activity('delivery_cancelled', 'delivery', 'Order ' || v_o.order_number || ' cancelled from the live map',
    jsonb_build_object('order_id', p_order, 'reason', v_why, 'was', v_o.status));
end $$;
revoke all on function public.ops_force_cancel(uuid, text) from public, anon;
grant execute on function public.ops_force_cancel(uuid, text) to authenticated;
