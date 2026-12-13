-- Reports: Revenue on the Overview and in the trend charts now counts every order placed in the period (cancelled excluded),
-- not only finished sales, so it matches the Orders page. Collected = money paid on those orders. Safe to re-run.

create or replace function public.report_overview(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_pf timestamptz := p_from - (p_to - p_from); r jsonb;
begin
  perform public.reports_guard();
  select jsonb_build_object(
    'customers_total',  (select count(distinct k) from public.report_customer_events where k <> ''),
    'customers_active', (select count(distinct k) from public.report_customer_events where k <> '' and at >= p_from and at < p_to),
    'customers_new',    (select count(*) from (select k, min(at) f from public.report_customer_events where k <> '' group by k) x where f >= p_from and f < p_to),
    'customers_new_prev', (select count(*) from (select k, min(at) f from public.report_customer_events where k <> '' group by k) x where f >= v_pf and f < p_from),
    'suppliers_total',    (select count(*) from public.suppliers),
    'suppliers_verified', (select count(*) from public.suppliers where status = 'approved'),
    'suppliers_pending',  (select count(*) from public.suppliers where status = 'pending'),
    'suppliers_new',      (select count(*) from public.suppliers where created_at >= p_from and created_at < p_to),
    'products_total',   (select count(*) from public.products),
    'products_active',  (select count(*) from public.products where active),
    'products_out',     (select count(*) from public.products where active and stock_quantity <= 0),
    'orders_total',     (select count(*) from public.orders where created_at >= p_from and created_at < p_to),
    'orders_prev',      (select count(*) from public.orders where created_at >= v_pf and created_at < p_from),
    'orders_all',       (select count(*) from public.orders),
    'quotes_total',     (select count(*) from public.quotations where created_at >= p_from and created_at < p_to),
    'quotes_prev',      (select count(*) from public.quotations where created_at >= v_pf and created_at < p_from),
    'revenue',          (select coalesce(sum(total_amount), 0) from public.orders where status <> 'cancelled' and created_at >= p_from and created_at < p_to),
    'revenue_prev',     (select coalesce(sum(total_amount), 0) from public.orders where status <> 'cancelled' and created_at >= v_pf and created_at < p_from),
    'staff_total',      (select count(*) from public.profiles where active),
    'staff_active',     (select count(distinct actor_id) from public.activity_logs where actor_id is not null and created_at >= p_from and created_at < p_to),
    'activity',         (select count(*) from public.activity_logs where created_at >= p_from and created_at < p_to),
    'activity_prev',    (select count(*) from public.activity_logs where created_at >= v_pf and created_at < p_from)
  ) into r;
  return r;
end;
$$;

create or replace function public.report_series(p_metric text, p_from timestamptz, p_to timestamptz, p_bucket text default 'day', p_tz text default 'UTC')
returns table (bucket date, value numeric)
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  if p_bucket not in ('day', 'week', 'month') then raise exception 'Unknown bucket.'; end if;
  if p_to - p_from > interval '800 days' then raise exception 'Choose a shorter period.'; end if;
  return query
  with b as (
    select (g at time zone p_tz)::date as d
    from generate_series(date_trunc(p_bucket, p_from at time zone p_tz), date_trunc(p_bucket, (p_to - interval '1 second') at time zone p_tz), ('1 ' || p_bucket)::interval) g
  ), ev as (
    select date_trunc(p_bucket, o.created_at at time zone p_tz)::date as d, 1::numeric as v from public.orders o
      where p_metric = 'orders' and o.created_at >= p_from and o.created_at < p_to
    union all select date_trunc(p_bucket, q.created_at at time zone p_tz)::date, 1 from public.quotations q
      where p_metric = 'quotes' and q.created_at >= p_from and q.created_at < p_to
    union all select date_trunc(p_bucket, o.created_at at time zone p_tz)::date, o.total_amount from public.orders o
      where p_metric = 'revenue' and o.status <> 'cancelled' and o.created_at >= p_from and o.created_at < p_to
    union all select date_trunc(p_bucket, o.created_at at time zone p_tz)::date, o.amount_paid from public.orders o
      where p_metric = 'collected' and o.status <> 'cancelled' and o.created_at >= p_from and o.created_at < p_to
    union all select date_trunc(p_bucket, f.first_at at time zone p_tz)::date, 1
      from (select k, min(at) as first_at from public.report_customer_events where k <> '' group by k) f
      where p_metric = 'new_customers' and f.first_at >= p_from and f.first_at < p_to
    union all select date_trunc(p_bucket, m.created_at at time zone p_tz)::date, 1 from public.inventory_movements m
      where p_metric = 'stock_movements' and m.created_at >= p_from and m.created_at < p_to
    union all select date_trunc(p_bucket, a.created_at at time zone p_tz)::date, 1 from public.activity_logs a
      where p_metric = 'activity' and a.created_at >= p_from and a.created_at < p_to
  )
  select b.d, coalesce(sum(ev.v), 0) from b left join ev on ev.d = b.d group by b.d order by b.d;
end;
$$;
