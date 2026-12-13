-- One-time clean-up: remove old notifications that were sent to people before the "own part only" rule (0090).
-- Deletes UNREAD staff notifications of the kinds below for roles that do not handle them. Read ones are kept.
-- Review the counts first by running the SELECT; then run the DELETE.
-- select kind, p.role, count(*) from public.notifications n join public.profiles p on p.id = n.user_id where read_at is null group by 1,2 order by 1,2;

delete from public.notifications n
using public.profiles p
where p.id = n.user_id and n.read_at is null and p.role::text <> 'super_admin'
  and (
    (n.kind = 'payment_submitted' and p.role::text not in ('owner','finance') and not exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'payments.verify'))
    or (n.kind = 'quote_new' and p.role::text not in ('owner','sales') and not exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'quotes.price'))
    or (n.kind = 'delivery_failed' and p.role::text not in ('owner','dispatcher') and not exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'deliveries.assign'))
    or (n.kind = 'order_new' and p.role::text not in ('owner','manager','sales'))
  );
