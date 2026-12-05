-- Delivery margin report: for every delivered delivery, the fee the customer paid, what the driver earned, and what TradeLink keeps.
-- Read-only and additive. delivery_progress is not readable from the browser, so this guarded function is the way in.
create or replace function public.report_delivery_margin(p_from timestamptz, p_to timestamptz)
returns table (delivery_id uuid, delivered_at timestamptz, order_number text, driver_id uuid, driver_name text, fee_charged numeric, driver_fee numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.has_permission('commissions.manage') or public.has_permission('payouts.manage') or public.ops_can_manage()) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
  select d.id, d.delivered_at, o.order_number, d.assigned_to, coalesce(nullif(btrim(pr.full_name), ''), pr.email), coalesce(o.delivery_fee, 0), dp.driver_fee
  from public.deliveries d
  join public.orders o on o.id = d.order_id
  left join public.delivery_progress dp on dp.delivery_id = d.id
  left join public.profiles pr on pr.id = d.assigned_to
  where d.status = 'delivered' and d.delivered_at >= p_from and d.delivered_at < p_to
  order by d.delivered_at desc
  limit 10000;
end $$;
revoke execute on function public.report_delivery_margin(timestamptz, timestamptz) from public, anon;
grant execute on function public.report_delivery_margin(timestamptz, timestamptz) to authenticated;
