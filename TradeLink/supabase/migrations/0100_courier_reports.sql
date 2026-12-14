-- Courier management and reports. What we pay the courier, when it was delivered, and the report functions for the Couriers tab.
-- ADDITIVE and re-runnable. Needs 0097, 0098, 0099 and the reports from 0011.

alter table public.orders add column if not exists courier_cost numeric(12,2);
alter table public.orders add column if not exists courier_delivered_at timestamptz;
update public.orders set courier_delivered_at = coalesce(courier_delivered_at, courier_handed_at) where courier_status = 'delivered' and courier_delivered_at is null;

drop function if exists public.ops_courier_update(uuid, uuid, text, text, text);
create or replace function public.ops_courier_update(p_order uuid, p_courier uuid, p_tracking text, p_status text, p_note text default null, p_cost numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype;
begin
  if auth.uid() is null or not (public.ops_can_manage() or coalesce(public.has_permission('deliveries.assign'), false)) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_status not in ('to_hand_over', 'collected', 'handed_over', 'in_transit', 'delivered') then raise exception 'Unknown status.'; end if;
  v_o := (select o from public.orders o where o.id = p_order and o.delivery_mode = 'courier');
  if v_o.id is null then raise exception 'This is not a courier order.'; end if;
  if p_status in ('handed_over', 'in_transit', 'delivered') and p_courier is null then raise exception 'Choose the courier company first.'; end if;
  if coalesce(v_o.amount_paid, 0) < v_o.total_amount and p_status in ('handed_over', 'in_transit', 'delivered') then raise exception 'The order is not fully paid yet. Verify the payment before handing it to a courier.'; end if;
  if p_cost is not null and (p_cost < 0 or p_cost > 10000000) then raise exception 'Enter the courier cost (0 or more).'; end if;
  update public.orders set courier_cost = case when p_cost is null then courier_cost else round(p_cost, 2) end,
    courier_delivered_at = case when p_status = 'delivered' then coalesce(courier_delivered_at, now()) else null end,
    courier_id = p_courier, courier_tracking = nullif(btrim(coalesce(p_tracking, '')), ''), courier_note = nullif(btrim(coalesce(p_note, '')), ''), courier_status = p_status,
    courier_handed_at = case when p_status in ('handed_over', 'in_transit', 'delivered') then coalesce(courier_handed_at, now()) else null end,
    status = case when p_status = 'delivered' then 'completed' when p_status in ('handed_over', 'in_transit') then 'dispatched' else status end
  where id = p_order;
  perform public.write_activity('courier_updated', 'deliveries', 'Courier delivery ' || p_status || ' for ' || v_o.order_number, jsonb_build_object('order', v_o.order_number, 'courier', p_courier, 'tracking', p_tracking, 'status', p_status));
end $$;

revoke all on function public.ops_courier_update(uuid, uuid, text, text, text, numeric) from public, anon;
grant execute on function public.ops_courier_update(uuid, uuid, text, text, text, numeric) to authenticated;

-- The courier cost also shows on the staff list.
create or replace function public.report_courier_summary(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
declare r jsonb;
begin
  perform public.reports_guard();
  select jsonb_build_object(
    'orders', count(*),
    'to_collect', count(*) filter (where coalesce(courier_status, 'to_hand_over') = 'to_hand_over'),
    'collected', count(*) filter (where courier_status = 'collected'),
    'with_courier', count(*) filter (where courier_status in ('handed_over', 'in_transit')),
    'delivered', count(*) filter (where courier_status = 'delivered'),
    'stuck', count(*) filter (where courier_status in ('handed_over', 'in_transit') and courier_handed_at < now() - interval '5 days'),
    'value', coalesce(sum(total_amount), 0),
    'fees', coalesce(sum(delivery_fee), 0),
    'cost', coalesce(sum(courier_cost), 0),
    'costed', count(*) filter (where courier_cost is not null),
    'avg_days', coalesce(round((avg(extract(epoch from (courier_delivered_at - courier_handed_at)) / 86400) filter (where courier_status = 'delivered' and courier_delivered_at is not null and courier_handed_at is not null))::numeric, 1), 0)
  ) into r
  from public.orders where delivery_mode = 'courier' and status <> 'cancelled' and created_at >= p_from and created_at < p_to;
  return r;
end $$;

create or replace function public.report_courier_breakdown(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.orders desc) from (
    select coalesce(c.name, 'Not chosen yet') as name, count(*) as orders,
      count(*) filter (where o.courier_status = 'delivered') as delivered,
      count(*) filter (where o.courier_status in ('handed_over', 'in_transit')) as in_transit,
      coalesce(round((avg(extract(epoch from (o.courier_delivered_at - o.courier_handed_at)) / 86400) filter (where o.courier_status = 'delivered' and o.courier_delivered_at is not null and o.courier_handed_at is not null))::numeric, 1), 0) as avg_days,
      coalesce(sum(o.total_amount), 0) as value, coalesce(sum(o.delivery_fee), 0) as fees, coalesce(sum(o.courier_cost), 0) as cost
    from public.orders o left join public.couriers c on c.id = o.courier_id
    where o.delivery_mode = 'courier' and o.status <> 'cancelled' and o.created_at >= p_from and o.created_at < p_to
    group by c.name
  ) x), '[]'::jsonb);
end $$;

create or replace function public.report_courier_cities(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return coalesce((select jsonb_agg(x order by x.orders desc) from (
    select coalesce(ci.name, 'Unknown') as name, count(*) as orders, count(*) filter (where o.courier_status = 'delivered') as delivered, coalesce(sum(o.delivery_fee), 0) as fees
    from public.orders o left join public.cities ci on ci.id = o.city_id
    where o.delivery_mode = 'courier' and o.status <> 'cancelled' and o.created_at >= p_from and o.created_at < p_to
    group by ci.name
  ) x), '[]'::jsonb);
end $$;

-- Courier orders per day, in the same shape as report_series so the same chart can draw it.
create or replace function public.report_courier_series(p_from timestamptz, p_to timestamptz, p_bucket text default 'day', p_tz text default 'UTC')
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
    select date_trunc(p_bucket, o.created_at at time zone p_tz)::date as d from public.orders o
    where o.delivery_mode = 'courier' and o.status <> 'cancelled' and o.created_at >= p_from and o.created_at < p_to
  )
  select b.d, count(ev.d)::numeric from b left join ev on ev.d = b.d group by b.d order by b.d;
end $$;

-- Every courier order for the table and its CSV / Excel / PDF export.
create or replace function public.report_courier_orders(p_from timestamptz, p_to timestamptz, p_search text default null, p_limit int default 25, p_offset int default 0)
returns table (order_number text, customer_name text, phone text, city text, courier text, tracking text, courier_status text, total numeric, fee numeric, cost numeric, placed timestamptz, delivered timestamptz, days numeric, total_count bigint)
language plpgsql stable set search_path = public as $$
begin
  perform public.reports_guard();
  return query
  select o.order_number, o.customer_name, public.report_mask(o.phone), ci.name, c.name, o.courier_tracking, coalesce(o.courier_status, 'to_hand_over'), o.total_amount, o.delivery_fee, o.courier_cost, o.created_at, o.courier_delivered_at,
    case when o.courier_delivered_at is not null and o.courier_handed_at is not null then round((extract(epoch from (o.courier_delivered_at - o.courier_handed_at)) / 86400)::numeric, 1) end,
    count(*) over ()
  from public.orders o left join public.cities ci on ci.id = o.city_id left join public.couriers c on c.id = o.courier_id
  where o.delivery_mode = 'courier' and o.status <> 'cancelled' and o.created_at >= p_from and o.created_at < p_to
    and (p_search is null or (o.order_number || ' ' || o.customer_name || ' ' || coalesce(c.name, '') || ' ' || coalesce(o.courier_tracking, '') || ' ' || coalesce(ci.name, '')) ilike '%' || p_search || '%')
  order by o.created_at desc limit greatest(1, least(p_limit, 100)) offset greatest(p_offset, 0);
end $$;

revoke all on function public.report_courier_summary(timestamptz, timestamptz), public.report_courier_breakdown(timestamptz, timestamptz), public.report_courier_cities(timestamptz, timestamptz),
  public.report_courier_series(timestamptz, timestamptz, text, text), public.report_courier_orders(timestamptz, timestamptz, text, int, int) from public, anon;
grant execute on function public.report_courier_summary(timestamptz, timestamptz), public.report_courier_breakdown(timestamptz, timestamptz), public.report_courier_cities(timestamptz, timestamptz),
  public.report_courier_series(timestamptz, timestamptz, text, text), public.report_courier_orders(timestamptz, timestamptz, text, int, int) to authenticated;
