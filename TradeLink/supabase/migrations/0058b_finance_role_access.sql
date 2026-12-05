-- 0058b: what the Finance role can do. ADDITIVE and re-runnable. Run AFTER 0058a has finished.
-- Finance verifies customer payments, finishes the order (sale + stock + Ready) and assigns a driver.
-- Existing roles, policies and permissions are not changed or removed. The owner can still change these in Settings > Permissions.

insert into public.role_permissions (role, permission) values
  ('finance', 'payments.view'),
  ('finance', 'payments.verify'),
  ('finance', 'sales.record'),
  ('finance', 'deliveries.assign')
on conflict do nothing;

-- Read-only access to the records Finance works with (extra policies; no write access, existing policies untouched).
drop policy if exists "Finance views orders" on public.orders;
create policy "Finance views orders" on public.orders for select to authenticated
using (public.current_user_role() = 'finance');

drop policy if exists "Finance views order items" on public.order_items;
create policy "Finance views order items" on public.order_items for select to authenticated
using (public.current_user_role() = 'finance');

drop policy if exists "Finance views sales" on public.sales;
create policy "Finance views sales" on public.sales for select to authenticated
using (public.current_user_role() = 'finance');

drop policy if exists "Finance views deliveries" on public.deliveries;
create policy "Finance views deliveries" on public.deliveries for select to authenticated
using (public.current_user_role() = 'finance');
