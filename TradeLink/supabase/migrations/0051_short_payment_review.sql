-- 0051: short-payment review for submitted transfers (Option D).
-- Additive only: one new function. No table, column, policy or existing function is changed.
--
-- When a customer's transfer arrives SHORT (the staff member sees less money than the order amount), staff can:
--   'deposit' -> accept what arrived as a deposit. The order is confirmed and the balance becomes a Cash on Delivery payment
--                that the assigned driver collects with the existing "cash due" flow.
--   'rest'    -> accept what arrived, keep the order waiting, and open a new transfer payment for the balance so the customer
--                can send the rest (the order page already shows the bank details and the receipt form for it).
-- Rejecting still uses the existing verify_bank_payment(.., false, reason) so nothing about it changes.
-- Nothing here moves money. It only records what the staff member saw in the bank or Telebirr/eBirr app.

create or replace function public.verify_short_payment(p_payment uuid, p_received numeric, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pay public.payments%rowtype;
  v_o public.orders%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_rest numeric(14,2);
  v_new uuid;
begin
  if auth.uid() is null or not coalesce(public.has_permission('payments.verify'), false) then
    raise exception 'You do not have permission to verify transfers.';
  end if;
  if p_action not in ('deposit', 'rest') then raise exception 'Choose what to do with the short payment.'; end if;
  if v_note is not null and char_length(v_note) > 300 then raise exception 'The note is too long (300 characters max).'; end if;

  select * into v_pay from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found.'; end if;
  if v_pay.method not in ('bank_transfer', 'telebirr', 'ebirr') then raise exception 'Only transfers are verified here.'; end if;
  if v_pay.status <> 'submitted' then raise exception 'Only a submitted transfer can be verified (status is %).', replace(v_pay.status, '_', ' '); end if;
  if p_received is null or p_received <= 0 or p_received >= v_pay.amount then
    raise exception 'The amount received must be more than 0 and less than the amount due (% ETB).', v_pay.amount;
  end if;

  select * into v_o from public.orders where id = v_pay.order_id for update;
  if v_o.status = 'cancelled' then raise exception 'This order was cancelled.'; end if;

  v_rest := round(v_pay.amount - p_received, 2);

  -- The submitted payment becomes a paid payment for exactly what was seen arriving.
  update public.payments
     set amount = round(p_received, 2), status = 'paid', verified_by = auth.uid(), verified_at = now(),
         review_note = coalesce(v_note, 'Short payment: ' || p_received || ' of ' || v_pay.amount || ' ETB received.'), updated_at = now()
   where id = p_payment;
  update public.orders
     set amount_paid = least(total_amount, amount_paid + round(p_received, 2)),
         status = case when p_action = 'deposit' and status = 'pending' then 'confirmed' else status end
   where id = v_o.id;
  perform public.pay_event(p_payment, 'short_payment_accepted', 'submitted', 'paid',
    p_received || ' of ' || v_pay.amount || ' ETB received. ' || case when p_action = 'deposit' then 'Accepted as a deposit; the balance is paid at delivery.' else 'The customer is asked to send the rest.' end
    || coalesce(' ' || v_note, ''));

  -- The balance becomes a new payment. The first one is no longer open, so the one-open-payment-per-order rule allows this.
  insert into public.payments (order_id, method, amount)
  values (v_o.id, case when p_action = 'deposit' then 'cod' else v_pay.method end, v_rest)
  returning id into v_new;
  perform public.pay_event(v_new, 'balance_created', null, 'pending',
    case when p_action = 'deposit' then 'Balance of ' || v_rest || ' ETB to be paid to the driver at delivery.' else 'Balance of ' || v_rest || ' ETB to be sent by the customer.' end);

  perform public.write_activity('payment_short_accepted', 'payments', 'Short payment on order ' || v_o.order_number || ' (' || p_action || ')',
    jsonb_build_object('payment_id', p_payment, 'order_id', v_o.id, 'received', p_received, 'balance', v_rest));
  return public.order_view(v_o.id);
end $$;

revoke execute on function public.verify_short_payment(uuid, numeric, text, text) from public, anon;
grant execute on function public.verify_short_payment(uuid, numeric, text, text) to authenticated;
