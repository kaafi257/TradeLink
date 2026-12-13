-- Reports & Analytics, second set of insight fetchers: best customers, stock alerts, money still owed, order sizes.
-- Additive and safe to run more than once. Needs 0011. SECURITY INVOKER + 'reports.view', like the other reports.

create or replace function public.report_top_customers(p_from timestamptz, p_to timestamptz, p_limit int default 8) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.spent desc) from (
    select max(name) as name, count(*) filter (where src = 'order') as orders, count(*) filter (where src = 'quote') as inquiries, coalesce(sum(amount), 0) as spent
    from public.report_customer_events where k <> '' and at >= p_from and at < p_to
    group by k order by coalesce(sum(amount), 0) desc, count(*) desc limit greatest(1, least(p_limit, 25))
  ) x), '[]'::jsonb);
end;
$$;

create or replace function public.report_stock_alerts(p_limit int default 8) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x) from (
    select p.name, p.stock_quantity as stock, p.reorder_level as reorder, p.unit,
           case when p.stock_quantity <= 0 then 'out' else 'low' end as status
    from public.products p
    where p.active and (p.stock_quantity <= 0 or (p.reorder_level > 0 and p.stock_quantity <= p.reorder_level))
    order by p.stock_quantity asc, p.name limit greatest(1, least(p_limit, 25))
  ) x), '[]'::jsonb);
end;
$$;

create or replace function public.report_receivables(p_from timestamptz, p_to timestamptz, p_limit int default 8) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.owed desc) from (
    select max(customer_name) as name, count(*) as orders, sum(total_amount - amount_paid) as owed
    from public.orders where created_at >= p_from and created_at < p_to and status <> 'cancelled' and total_amount > amount_paid
    group by right(regexp_replace(phone, '\D', '', 'g'), 9) order by sum(total_amount - amount_paid) desc limit greatest(1, least(p_limit, 25))
  ) x), '[]'::jsonb);
end;
$$;

-- Order size bands: how big are the orders?
create or replace function public.report_order_sizes(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('label', band, 'value', n) order by ord) from (
    select case when total_amount < 5000 then 'Under 5k' when total_amount < 20000 then '5k – 20k' when total_amount < 100000 then '20k – 100k' else 'Over 100k' end as band,
           case when total_amount < 5000 then 1 when total_amount < 20000 then 2 when total_amount < 100000 then 3 else 4 end as ord, count(*) as n
    from public.orders where created_at >= p_from and created_at < p_to and status <> 'cancelled' group by 1, 2
  ) s), '[]'::jsonb);
end;
$$;

revoke all on function public.report_top_customers(timestamptz, timestamptz, int), public.report_stock_alerts(int),
  public.report_receivables(timestamptz, timestamptz, int), public.report_order_sizes(timestamptz, timestamptz) from public, anon;
grant execute on function public.report_top_customers(timestamptz, timestamptz, int), public.report_stock_alerts(int),
  public.report_receivables(timestamptz, timestamptz, int), public.report_order_sizes(timestamptz, timestamptz) to authenticated;
