-- 0067: before/after sales for each campaign.
-- For every campaign that has run, compares paid sales of its products while it was live with an equally long
-- period just before its first start. Read-only; safe to run more than once.
create or replace function public.promotion_lift() returns table (
  promotion_id uuid, run_days numeric, before_units numeric, before_revenue numeric, during_units numeric, during_revenue numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_staff boolean; v_sup uuid := public.my_supplier_id();
begin
  v_staff := coalesce(public.has_permission('marketing.manage'), false) or coalesce(public.is_tl_staff(), false);
  if auth.uid() is null or not (v_staff or v_sup is not null) then raise exception 'Not allowed'; end if;
  return query
  with runs as (
    select r.promotion_id as pid, min(r.started_at) as first_start,
           sum(extract(epoch from (coalesce(r.ended_at, now()) - r.started_at))) as secs
    from public.promotion_runs r group by r.promotion_id
  )
  select p.id, round((runs.secs / 86400)::numeric, 2),
         coalesce(b.u, 0), coalesce(b.r, 0), coalesce(d.u, 0), coalesce(d.r, 0)
  from public.promotions p
  join runs on runs.pid = p.id and runs.secs > 0
  left join lateral (
    select sum(oi.quantity) filter (where oi.unit_price > 0) as u, round(sum(oi.quantity * oi.unit_price), 2) as r
    from public.promotion_items pi
    join public.order_items oi on oi.product_id = pi.product_id
    join public.orders o on o.id = oi.order_id
    join public.sales s on s.order_id = o.id
    where pi.promotion_id = p.id
      and s.sold_at >= runs.first_start - make_interval(secs => runs.secs) and s.sold_at < runs.first_start
  ) b on true
  left join lateral (
    select sum(oi.quantity) filter (where oi.unit_price > 0) as u, round(sum(oi.quantity * oi.unit_price), 2) as r
    from public.promotion_items pi
    join public.order_items oi on oi.product_id = pi.product_id
    join public.orders o on o.id = oi.order_id
    join public.sales s on s.order_id = o.id
    join public.promotion_runs r on r.promotion_id = p.id and s.sold_at >= r.started_at and (r.ended_at is null or s.sold_at < r.ended_at)
    where pi.promotion_id = p.id
  ) d on true
  where v_staff or p.supplier_id = v_sup;
end $$;
revoke execute on function public.promotion_lift() from public, anon;
grant execute on function public.promotion_lift() to authenticated;
