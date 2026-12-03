-- Cancel an order from the live map, only while the driver has NOT picked the goods up yet.
-- Additive: one new function. Nothing existing is changed.
-- What it does: the delivery is closed as failed with the written reason, the order becomes "cancelled"
-- (the existing trigger then cancels any unpaid payment), and the action is written to the activity log.
-- What it does NOT do: it does not reverse the sale, put stock back or refund money; that stays a manual step.
create or replace function public.ops_cancel_delivery(p_delivery uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_o public.orders%rowtype; v_why text := left(btrim(coalesce(p_reason, '')), 300);
begin
  if auth.uid() is null or not public.has_permission('deliveries.assign') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if char_length(v_why) < 5 then raise exception 'Write a reason (at least 5 characters).'; end if;
  select * into v_d from public.deliveries where id = p_delivery for update;
  if not found then raise exception 'Delivery not found.'; end if;
  if v_d.status not in ('pending', 'assigned')
     or exists (select 1 from public.delivery_progress p where p.delivery_id = p_delivery and p.picked_up_at is not null) then
    raise exception 'This order can only be cancelled before the driver picks it up.';
  end if;
  select * into v_o from public.orders where id = v_d.order_id for update;
  update public.deliveries set status = 'failed', notes = left('Cancelled: ' || v_why, 500) where id = p_delivery;
  update public.orders set status = 'cancelled' where id = v_o.id;
  perform public.write_activity('delivery_cancelled', 'delivery', 'Order ' || v_o.order_number || ' cancelled from the live map',
    jsonb_build_object('order_id', v_o.id, 'delivery_id', p_delivery, 'reason', v_why));
end $$;
revoke all on function public.ops_cancel_delivery(uuid, text) from public, anon;
grant execute on function public.ops_cancel_delivery(uuid, text) to authenticated;
