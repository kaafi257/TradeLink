-- TradeLink: the owner decides, role by role, which menu pages and driver tabs appear (Settings -> Roles & access).
-- Run ONCE. It writes today's defaults so nobody loses a page, then the owner's switches take over.
-- Re-running is safe: it does nothing once menu permissions exist, so it never puts back what the owner switched off.
do $$
begin
  if exists (select 1 from public.role_permissions where permission = 'menu.on') then return; end if;
  -- 'menu.on' tells the app that menu permissions are in use (it is not shown in Settings).
  insert into public.role_permissions (role, permission) values
    ('manager','menu.on'),
    ('sales','menu.on'),
    ('inventory','menu.on'),
    ('delivery','menu.on'),
    ('dispatcher','menu.on'),
    ('finance','menu.on'),
    ('staff','menu.on'),
    ('manager','menu.todo'),
    ('sales','menu.todo'),
    ('inventory','menu.todo'),
    ('finance','menu.todo'),
    ('manager','menu.reports'),
    ('manager','menu.activity'),
    ('manager','menu.products'),
    ('sales','menu.products'),
    ('inventory','menu.products'),
    ('manager','menu.categories'),
    ('inventory','menu.categories'),
    ('manager','menu.suppliers'),
    ('inventory','menu.suppliers'),
    ('manager','menu.quotations'),
    ('sales','menu.quotations'),
    ('manager','menu.orders'),
    ('sales','menu.orders'),
    ('finance','menu.orders'),
    ('manager','menu.deliveries'),
    ('sales','menu.deliveries'),
    ('finance','menu.deliveries'),
    ('manager','menu.inventory'),
    ('inventory','menu.inventory'),
    ('manager','menu.sales'),
    ('sales','menu.sales'),
    ('manager','menu.customers'),
    ('sales','menu.customers'),
    ('manager','menu.communication'),
    ('sales','menu.communication'),
    ('manager','menu.staff'),
    ('manager','menu.settings'),
    ('delivery','driver.earn'),
    ('delivery','driver.drive'),
    ('delivery','driver.report')
  on conflict do nothing;
end $$;
