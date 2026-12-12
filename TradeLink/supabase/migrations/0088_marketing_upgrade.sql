-- 0088 Marketing & Promotion upgrade: real campaign results, customer groups, broadcast log, flash sales.
-- ADDITIVE and safe to run more than once. Only staff with the "marketing.manage" permission (and the owner) can use these functions.
-- Everything is worked out from real orders. Nothing here sends a message by itself and nothing is invented.

-- 1) Flash sale = a normal promotion that is short and can have a stock limit (the website already shows its countdown).
alter table public.promotions add column if not exists is_flash boolean not null default false;
alter table public.promotions add column if not exists stock_limit integer check (stock_limit is null or stock_limit > 0);

-- 2) A record of every broadcast staff prepared or sent.
create table if not exists public.marketing_broadcasts (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('all','repeat','new_month','lapsed')),
  message text not null check (char_length(message) between 2 and 500),
  promotion_id uuid references public.promotions(id) on delete set null,
  channel text not null default 'manual' check (channel in ('manual','app','both')),
  recipients integer not null default 0 check (recipients >= 0),
  notified integer not null default 0 check (notified >= 0),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.marketing_broadcasts enable row level security;
drop policy if exists "Marketing reads broadcasts" on public.marketing_broadcasts;
create policy "Marketing reads broadcasts" on public.marketing_broadcasts for select to authenticated
using (coalesce(public.has_permission('marketing.manage'), false));
revoke insert, update, delete on public.marketing_broadcasts from authenticated, anon;
grant select on public.marketing_broadcasts to authenticated;

-- 3) One row per real customer (same phone = same customer), built from checkout orders that were not cancelled.
create or replace function public._marketing_customers()
returns table (phone_key text, name text, phone text, customer_id uuid, orders integer, first_order_at timestamptz, last_order_at timestamptz)
language sql stable security definer set search_path = public as $$
  select right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 9) as phone_key,
         (array_agg(o.customer_name order by o.created_at desc))[1],
         (array_agg(o.phone order by o.created_at desc))[1],
         (array_agg(o.customer_id order by o.created_at desc) filter (where o.customer_id is not null))[1],
         count(*)::int, min(o.created_at), max(o.created_at)
  from public.orders o
  where o.channel = 'checkout' and o.status <> 'cancelled' and char_length(regexp_replace(o.phone, '[^0-9]', '', 'g')) >= 9
  group by right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 9)
$$;
revoke all on function public._marketing_customers() from public, anon, authenticated;

create or replace function public._marketing_group(p_group text)
returns table (phone_key text, name text, phone text, customer_id uuid, orders integer, last_order_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.phone_key, c.name, c.phone, c.customer_id, c.orders, c.last_order_at from public._marketing_customers() c
  where case p_group
    when 'all' then true
    when 'repeat' then c.orders >= 2
    when 'new_month' then c.first_order_at >= now() - interval '30 days'
    when 'lapsed' then c.last_order_at < now() - interval '60 days'
    else false end
$$;
revoke all on function public._marketing_group(text) from public, anon, authenticated;

-- 4) How many customers are in each group.
create or replace function public.marketing_audience_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.has_permission('marketing.manage'), false) then raise exception 'Not allowed.'; end if;
  return jsonb_build_object(
    'all', (select count(*) from public._marketing_group('all')),
    'repeat', (select count(*) from public._marketing_group('repeat')),
    'new_month', (select count(*) from public._marketing_group('new_month')),
    'lapsed', (select count(*) from public._marketing_group('lapsed')));
end $$;

-- 5) The people in one group (name, phone, orders, last order) so staff can message them.
create or replace function public.marketing_audience(p_group text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.has_permission('marketing.manage'), false) then raise exception 'Not allowed.'; end if;
  if p_group not in ('all','repeat','new_month','lapsed') then raise exception 'Unknown group.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'phone', g.phone, 'orders', g.orders, 'last_order_at', g.last_order_at) order by g.last_order_at desc)
                   from (select * from public._marketing_group(p_group) order by last_order_at desc limit 2000) g), '[]'::jsonb);
end $$;

-- 6) Record a broadcast. If asked, also send an in-app notification to customers who have a website account.
--    (Customers who only use name and phone get your message through the phone links you open from the list.)
create or replace function public.marketing_record_broadcast(p_group text, p_message text, p_promotion uuid default null, p_notify boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_msg text := btrim(coalesce(p_message, '')); v_total int; v_n int := 0; r record;
begin
  if not coalesce(public.has_permission('marketing.manage'), false) then raise exception 'Not allowed.'; end if;
  if p_group not in ('all','repeat','new_month','lapsed') then raise exception 'Unknown group.'; end if;
  if char_length(v_msg) < 2 or char_length(v_msg) > 500 then raise exception 'Write the message (2 to 500 characters).'; end if;
  if (select count(*) from public.marketing_broadcasts where created_by = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many broadcasts today. Please try again tomorrow.';
  end if;
  select count(*) into v_total from public._marketing_group(p_group);
  if p_notify then
    for r in select g.customer_id from public._marketing_group(p_group) g where g.customer_id is not null and exists (select 1 from public.profiles p where p.id = g.customer_id) loop
      perform public.notify(r.customer_id, 'promotion', 'Offer from TradeLink', v_msg, '/');
      v_n := v_n + 1;
    end loop;
  end if;
  insert into public.marketing_broadcasts(audience, message, promotion_id, channel, recipients, notified)
  values (p_group, v_msg, p_promotion, case when p_notify then 'both' else 'manual' end, v_total, v_n);
  return jsonb_build_object('recipients', v_total, 'notified', v_n);
end $$;

-- 7) Real results: what each promotion and coupon brought in, from orders that were not cancelled.
--    Promotion = orders that bought one of its products while it was running. Coupon = orders that used its code.
create or replace function public.marketing_results()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.has_permission('marketing.manage'), false) then raise exception 'Not allowed.'; end if;
  return jsonb_build_object(
    'promotions', coalesce((
      select jsonb_agg(x order by x.sales desc) from (
        select p.id, p.name, p.status, p.is_flash, p.stock_limit, p.percent, p.ends_at,
               count(distinct o.id)::int as orders,
               coalesce(sum(oi.quantity), 0)::numeric as units,
               coalesce(sum(oi.line_total), 0)::numeric as sales
        from public.promotions p
        left join public.promotion_items pi on pi.promotion_id = p.id
        left join public.order_items oi on oi.product_id = pi.product_id
        left join public.orders o on o.id = oi.order_id and o.status <> 'cancelled'
             and o.created_at >= coalesce(p.started_at, p.starts_at, p.created_at)
             and o.created_at <= least(now(), coalesce(p.ended_at, p.ends_at, now()))
        where p.status in ('active','paused','expired')
        group by p.id
      ) x), '[]'::jsonb),
    'coupons', coalesce((
      select jsonb_agg(y order by y.sales desc) from (
        select c.id, c.code, c.name, c.percent, c.active,
               count(o.id)::int as orders,
               coalesce(sum(o.total_amount), 0)::numeric as sales,
               coalesce(sum(o.discount_amount), 0)::numeric as discount
        from public.coupons c
        left join public.orders o on o.coupon_code = c.code and o.status <> 'cancelled'
        group by c.id
      ) y), '[]'::jsonb));
end $$;

revoke all on function public.marketing_audience_counts() from public, anon;
revoke all on function public.marketing_audience(text) from public, anon;
revoke all on function public.marketing_record_broadcast(text, text, uuid, boolean) from public, anon;
revoke all on function public.marketing_results() from public, anon;
grant execute on function public.marketing_audience_counts() to authenticated;
grant execute on function public.marketing_audience(text) to authenticated;
grant execute on function public.marketing_record_broadcast(text, text, uuid, boolean) to authenticated;
grant execute on function public.marketing_results() to authenticated;
