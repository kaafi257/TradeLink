-- Notification centre: every important event reaches the right people, and each one carries a link straight to the place.
-- Uses the existing notifications table. Run after the site update is live. Safe to run twice. Nothing is lost if an event fails to notify:
-- each trigger swallows its own errors so it can never block an order, payment or delivery.

-- Who gets it: owner and manager always, plus any extra roles, plus any role that holds the permission.
create or replace function public.notify_staff(p_roles text[], p_perm text, p_kind text, p_title text, p_body text default null, p_link text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select p.id from public.profiles p
    where p.active = true and (
      p.role::text in ('owner', 'manager')
      or p.role::text = any (coalesce(p_roles, '{}'::text[]))
      or (p_perm is not null and exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = p_perm)))
  loop
    perform public.notify(r.id, p_kind, p_title, p_body, p_link);
  end loop;
end $$;
revoke all on function public.notify_staff(text[], text, text, text, text, text) from public, anon, authenticated;

-- New order
create or replace function public._notify_order_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform public.notify_staff(array['sales'], null, 'order_new', 'New order ' || coalesce(new.order_number, ''),
      coalesce(new.customer_name, '') || ' · ' || to_char(coalesce(new.total_amount, 0), 'FM999,999,990') || ' ETB', '/admin/orders?open=' || new.id);
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists orders_notify_new on public.orders;
create trigger orders_notify_new after insert on public.orders for each row execute function public._notify_order_new();

-- Transfer sent by the customer: waiting for someone to verify it
create or replace function public._notify_payment_submitted() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_no text; v_cu text;
begin
  begin
    if new.status = 'submitted' and new.method <> 'cod' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
      select o.order_number, o.customer_name into v_no, v_cu from public.orders o where o.id = new.order_id;
      perform public.notify_staff(array['finance'], 'payments.verify', 'payment_submitted', 'Transfer to verify',
        coalesce(v_no, '') || ' · ' || coalesce(v_cu, '') || ' · ' || to_char(new.amount, 'FM999,999,990') || ' ETB', '/admin/payments?order=' || coalesce(v_no, ''));
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists payments_notify_submitted on public.payments;
create trigger payments_notify_submitted after insert or update of status on public.payments for each row execute function public._notify_payment_submitted();

-- New quote request
create or replace function public._notify_quote_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform public.notify_staff(array['sales'], 'quotes.price', 'quote_new', 'New quote request',
      coalesce(new.customer_name, '') || ' · ' || coalesce(new.delivery_location, ''), '/admin/quotations?open=' || new.id);
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists quotations_notify_new on public.quotations;
create trigger quotations_notify_new after insert on public.quotations for each row execute function public._notify_quote_new();

-- A delivery failed
create or replace function public._notify_delivery_failed() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_no text;
begin
  begin
    if new.status = 'failed' and old.status is distinct from 'failed' then
      select o.order_number into v_no from public.orders o where o.id = new.order_id;
      perform public.notify_staff(array['dispatcher'], 'deliveries.assign', 'delivery_failed', 'Delivery failed',
        'Order ' || coalesce(v_no, '') || ' needs a new driver or a decision.', '/admin/deliveries?open=' || new.id);
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists deliveries_notify_failed on public.deliveries;
create trigger deliveries_notify_failed after update of status on public.deliveries for each row execute function public._notify_delivery_failed();

-- Live updates: a new notification shows up on screen without waiting for the next refresh.
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when others then null; end $$;
