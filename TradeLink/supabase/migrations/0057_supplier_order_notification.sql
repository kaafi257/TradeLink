-- 0057: tell a supplier when a customer order that includes their products is confirmed.
-- Additive: one small table (no direct access), one trigger function, one trigger on orders. Nothing existing is changed.
-- The notice shows only the order number and the supplier's OWN products and quantities. Never the customer's name, phone or address.
-- Cash on Delivery: fires when the order is placed. Bank / Telebirr / eBirr: fires when the payment is verified and the order is confirmed.
-- Each supplier is told once per order. A problem here can never stop an order from being placed or confirmed.

create table if not exists public.supplier_order_notified (
  order_id uuid not null references public.orders(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (order_id, supplier_id)
);
alter table public.supplier_order_notified enable row level security;
-- No policies on purpose: only the trigger function below writes here.

create or replace function public._notify_suppliers_new_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'confirmed' and coalesce(new.total_amount, 0) > 0 then
    begin
      for r in
        select s.id as sid, s.profile_id as pid,
               string_agg(regexp_replace(oi.quantity::text, '\.0+$', '') || ' × ' || oi.product_name, ', ' order by oi.product_name) as items
          from public.order_items oi
          join public.products p on p.id = oi.product_id
          join public.suppliers s on s.id = p.supplier_id
         where oi.order_id = new.id and s.profile_id is not null
         group by s.id, s.profile_id
      loop
        insert into public.supplier_order_notified (order_id, supplier_id) values (new.id, r.sid) on conflict do nothing;
        if found then
          perform public.notify(r.pid, 'order_new', 'New order ' || new.order_number, left(r.items, 200), '/supplier');
        end if;
      end loop;
    exception when others then
      null; -- never block the order
    end;
  end if;
  return null;
end $$;
revoke all on function public._notify_suppliers_new_order() from public, anon, authenticated;

drop trigger if exists orders_notify_suppliers on public.orders;
create trigger orders_notify_suppliers after insert or update of status, total_amount on public.orders
  for each row execute function public._notify_suppliers_new_order();
