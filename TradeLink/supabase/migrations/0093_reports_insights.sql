-- Reports & Analytics: new insight fetchers (top products, sales heatmap, funnel, locations, delivery, payments).
-- Additive and safe to run more than once. Needs 0011 (reports_guard, report_orders_v). Same rules as the other reports:
-- SECURITY INVOKER, so row access is still decided by RLS, and 'reports.view' is required.

create or replace function public.report_top_products(p_from timestamptz, p_to timestamptz, p_limit int default 8) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.revenue desc) from (
    select i.product_name as name, sum(i.quantity) as qty, sum(i.line_total) as revenue, count(distinct i.order_id) as orders
    from public.order_items i join public.orders o on o.id = i.order_id
    where o.created_at >= p_from and o.created_at < p_to and o.status <> 'cancelled'
    group by i.product_name order by sum(i.line_total) desc limit greatest(1, least(p_limit, 25))
  ) x), '[]'::jsonb);
end;
$$;

-- Orders by weekday (0 = Sunday) and hour, in the caller's time zone.
create or replace function public.report_heatmap(p_from timestamptz, p_to timestamptz, p_tz text default 'UTC') returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'hour', hr, 'n', n)) from (
    select extract(dow from created_at at time zone p_tz)::int as dow, extract(hour from created_at at time zone p_tz)::int as hr, count(*) as n
    from public.orders where created_at >= p_from and created_at < p_to group by 1, 2
  ) h), '[]'::jsonb);
end;
$$;

-- Funnel: inquiries -> converted to order -> orders placed -> completed -> fully paid.
create or replace function public.report_funnel(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
declare r jsonb;
begin
  perform public.reports_guard();
  select jsonb_build_object(
    'inquiries', (select count(*) from public.quotations where created_at >= p_from and created_at < p_to),
    'answered',  (select count(*) from public.quotations where created_at >= p_from and created_at < p_to and status <> 'pending'),
    'orders',    (select count(*) from public.orders where created_at >= p_from and created_at < p_to and status <> 'cancelled'),
    'completed', (select count(*) from public.orders where created_at >= p_from and created_at < p_to and status = 'completed'),
    'paid',      (select count(*) from public.orders where created_at >= p_from and created_at < p_to and status <> 'cancelled' and total_amount > 0 and amount_paid >= total_amount)
  ) into r;
  return r;
end;
$$;

create or replace function public.report_locations(p_from timestamptz, p_to timestamptz, p_limit int default 8) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.revenue desc) from (
    select coalesce(nullif(trim(delivery_location), ''), 'Not given') as name, count(*) as orders, coalesce(sum(total_amount), 0) as revenue
    from public.report_orders_v where created_at >= p_from and created_at < p_to and stage <> 'cancelled'
    group by 1 order by sum(total_amount) desc nulls last limit greatest(1, least(p_limit, 25))
  ) x), '[]'::jsonb);
end;
$$;

create or replace function public.report_delivery_stats(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
declare r jsonb;
begin
  perform public.reports_guard();
  select jsonb_build_object(
    'total',     count(*),
    'delivered', count(*) filter (where d.status = 'delivered'),
    'failed',    count(*) filter (where d.status = 'failed'),
    'in_transit', count(*) filter (where d.status in ('assigned', 'in_transit')),
    'avg_hours', coalesce(round((avg(extract(epoch from (d.delivered_at - o.created_at)) / 3600) filter (where d.status = 'delivered' and d.delivered_at is not null))::numeric, 1), 0),
    'on_time',   count(*) filter (where d.status = 'delivered' and d.scheduled_at is not null and d.delivered_at <= d.scheduled_at + interval '1 hour'),
    'scheduled_done', count(*) filter (where d.status = 'delivered' and d.scheduled_at is not null)
  ) into r
  from public.deliveries d join public.orders o on o.id = d.order_id
  where o.created_at >= p_from and o.created_at < p_to;
  return r;
end;
$$;

create or replace function public.report_payment_methods(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.value desc) from (
    select coalesce(nullif(trim(payment_method), ''), 'other') as name, count(*) as n, coalesce(sum(amount_paid), 0) as value
    from public.sales where sold_at >= p_from and sold_at < p_to group by 1
  ) x), '[]'::jsonb);
end;
$$;

revoke all on function public.report_top_products(timestamptz, timestamptz, int), public.report_heatmap(timestamptz, timestamptz, text),
  public.report_funnel(timestamptz, timestamptz), public.report_locations(timestamptz, timestamptz, int),
  public.report_delivery_stats(timestamptz, timestamptz), public.report_payment_methods(timestamptz, timestamptz) from public, anon;
grant execute on function public.report_top_products(timestamptz, timestamptz, int), public.report_heatmap(timestamptz, timestamptz, text),
  public.report_funnel(timestamptz, timestamptz), public.report_locations(timestamptz, timestamptz, int),
  public.report_delivery_stats(timestamptz, timestamptz), public.report_payment_methods(timestamptz, timestamptz) to authenticated;
