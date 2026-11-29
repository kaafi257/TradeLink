-- 0046b: what the Delivery manager (dispatcher) can do. ADDITIVE and re-runnable. Run AFTER 0046a has finished.
-- Existing roles, policies and permissions are not changed or removed.

-- 1. All ops_* delivery functions (live map, operations, drivers, suppliers, failed deliveries) use this check.
create or replace function public.ops_can_manage() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.has_any_role(array['owner', 'manager', 'dispatcher']::public.app_role[]), false)
$$;
revoke all on function public.ops_can_manage() from public, anon;
grant execute on function public.ops_can_manage() to authenticated;

-- 2. Delivery permissions (the owner can still change them in Settings > Permissions). Never overwrites existing rows.
insert into public.role_permissions (role, permission) values
  ('dispatcher', 'deliveries.assign'),
  ('dispatcher', 'deliveries.update'),
  ('dispatcher', 'deliveries.override')
on conflict do nothing;

-- 3. See every delivery (an extra policy; the existing "View deliveries" policy is untouched).
drop policy if exists "Dispatcher views all deliveries" on public.deliveries;
create policy "Dispatcher views all deliveries" on public.deliveries for select to authenticated
using (public.current_user_role() = 'dispatcher');
