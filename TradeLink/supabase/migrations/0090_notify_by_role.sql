-- Notifications: each person gets only the events that belong to their part of the business.
-- The super admin gets everything. Before this, every owner and manager got every event.
-- Now an event reaches: the super admin; the roles it names; and any role that holds its permission
-- (an owner holds every permission, so owners still get every event that has a permission).
-- Safe to run twice.
create or replace function public.notify_staff(p_roles text[], p_perm text, p_kind text, p_title text, p_body text default null, p_link text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select p.id from public.profiles p
    where p.active = true and (
      p.role::text = 'super_admin'
      or p.role::text = any (coalesce(p_roles, '{}'::text[]))
      or (p_perm is not null and (
            p.role::text = 'owner'
            or exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = p_perm))))
  loop
    perform public.notify(r.id, p_kind, p_title, p_body, p_link);
  end loop;
end $$;
revoke all on function public.notify_staff(text[], text, text, text, text, text) from public, anon, authenticated;

-- New orders go to sales, the owner and managers (they run orders). Everyone else is not told.
create or replace function public._notify_order_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform public.notify_staff(array['sales','owner','manager'], null, 'order_new', 'New order ' || coalesce(new.order_number, ''),
      coalesce(new.customer_name, '') || ' · ' || to_char(coalesce(new.total_amount, 0), 'FM999,999,990') || ' ETB', '/admin/orders?open=' || new.id);
  exception when others then null; end;
  return new;
end $$;
