-- 0052: payment gates for fulfilment (deposit + balance at the door). Additive: two triggers on public.deliveries.
-- No table, column, policy or existing function is changed, and orders that do not use a transfer or a deposit are not affected.
--
-- Gate 1 (before a driver is assigned): an order that is still waiting for a transfer cannot be given a delivery.
--   Waiting means a transfer payment (bank, Telebirr, eBirr) is pending, submitted or processing.
--   Verify it, accept the short amount as a deposit, or cancel the payment first.
-- Gate 2 (before "delivered"): when a deposit was accepted and the balance is still open as a Cash on Delivery payment,
--   the delivery cannot be finished until the balance is collected. Plain Cash on Delivery orders (nothing paid up front) are not affected.

create or replace function public.deliveries_payment_gate() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_open numeric; v_bal numeric; v_paid numeric;
begin
  if tg_op = 'INSERT' then
    select coalesce(sum(amount), 0) into v_open from public.payments
     where order_id = new.order_id and method in ('bank_transfer', 'telebirr', 'ebirr') and status in ('pending', 'submitted', 'processing');
    if v_open > 0 then
      raise exception 'This order is waiting for a payment of % ETB. Verify the transfer, accept it as a deposit, or cancel the payment before assigning a driver.', v_open;
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'delivered' and old.status is distinct from 'delivered' then
    select amount_paid into v_paid from public.orders where id = new.order_id;
    select coalesce(sum(amount), 0) into v_bal from public.payments
     where order_id = new.order_id and method = 'cod' and status in ('pending', 'processing');
    if v_bal > 0 and coalesce(v_paid, 0) > 0 then
      raise exception 'Collect the balance of % ETB from the customer first, then finish the delivery.', v_bal;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists deliveries_payment_gate_ins on public.deliveries;
create trigger deliveries_payment_gate_ins before insert on public.deliveries for each row execute function public.deliveries_payment_gate();
drop trigger if exists deliveries_payment_gate_upd on public.deliveries;
create trigger deliveries_payment_gate_upd before update of status on public.deliveries for each row execute function public.deliveries_payment_gate();
