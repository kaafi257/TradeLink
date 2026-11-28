-- TradeLink delivery, Phase 4: supplier "Ready for pickup" on customer deliveries, delivery reports, and manager alerts.
-- ADDITIVE and re-runnable. Nothing existing is replaced. Run migration 0044 first.
-- Notifications are in-app only (no SMS or push: those cost money). There is no background scheduler on the free plan, so alerts for
-- late / not accepted / locked-code / repeated-failure deliveries are created when an owner or manager has the admin open (see ops_notify_attention).

do $$
begin
  if to_regclass('public.driver_payouts') is null or to_regclass('public.cash_handovers') is null then
    raise exception 'Stopped: run migration 0044 first. Nothing was changed.';
  end if;
  if to_regprocedure('public.notify_managers(text,text,text,text)') is null or to_regprocedure('public.ops_can_manage()') is null then
    raise exception 'Stopped: earlier migrations are missing. Nothing was changed.';
  end if;
end $$;

-- 1. Fields -----------------------------------------------------------------------------------------------------------
alter table public.delivery_progress add column if not exists ready_at timestamptz;
alter table public.delivery_progress add column if not exists ready_by uuid references public.profiles(id);
alter table public.delivery_progress add column if not exists ready_note text;
alter table public.delivery_progress add column if not exists failed_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'delivery_progress_ready_note_check') then
    alter table public.delivery_progress add constraint delivery_progress_ready_note_check check (ready_note is null or char_length(ready_note) <= 200);
  end if;
end $$;

-- Remember when a delivery failed (for reports). A trigger, so the existing fail functions stay untouched.
create or replace function public._delivery_failed_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'failed' and old.status is distinct from 'failed' then
    insert into public.delivery_progress (delivery_id, failed_at) values (new.id, now())
    on conflict (delivery_id) do update set failed_at = now();
  end if;
  return new;
end $$;
drop trigger if exists deliveries_failed_stamp on public.deliveries;
create trigger deliveries_failed_stamp after update of status on public.deliveries for each row execute function public._delivery_failed_stamp();

-- Alerts already sent (one per delivery and kind), so nobody is told twice.
create table if not exists public.delivery_alerts (
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  kind text not null check (kind in ('not_accepted', 'late', 'many_failures', 'code_locked')),
  created_at timestamptz not null default now(),
  primary key (delivery_id, kind)
);
alter table public.delivery_alerts enable row level security;
revoke all on public.delivery_alerts from anon, authenticated, public;

-- 2. Supplier: which deliveries are waiting for my goods, and mark them ready -----------------------------------------
-- A supplier sees only its own items and the order number. Never the customer's name, phone or address.
create or replace function public.supplier_pickups() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_sup uuid := public.my_supplier_id();
begin
  if auth.uid() is null or v_sup is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'ref', o.order_number, 'status', d.status, 'createdAt', d.created_at,
      'driver', (select coalesce(nullif(btrim(p.full_name), ''), 'A driver') from public.profiles p where p.id = d.assigned_to),
      'readyAt', pr.ready_at, 'readyNote', pr.ready_note,
      'items', coalesce((select string_agg(oi.quantity || ' ' || oi.unit || ' ' || oi.product_name, ', ' order by oi.id)
                         from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup), ''))
      order by (pr.ready_at is not null), d.created_at)
    from public.deliveries d
    join public.orders o on o.id = d.order_id
    left join public.delivery_progress pr on pr.delivery_id = d.id
    where d.status in ('pending', 'assigned', 'in_transit') and pr.picked_up_at is null
      and exists (select 1 from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup)
  ), '[]'::jsonb);
end $$;

create or replace function public.supplier_set_ready(p_delivery uuid, p_ready boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_sup uuid := public.my_supplier_id(); v_d public.deliveries%rowtype; v_no text; v_name text; v_was timestamptz; v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if auth.uid() is null or v_sup is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  perform 1 from public.deliveries where id = p_delivery for update;
  v_d := (select d from public.deliveries d where d.id = p_delivery);
  if v_d.id is null or not exists (select 1 from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = v_d.order_id and x.supplier_id = v_sup) then
    raise exception 'This delivery is not yours.' using errcode = '42501';
  end if;
  if v_d.status not in ('pending', 'assigned', 'in_transit') then raise exception 'This delivery is already closed.'; end if;
  if exists (select 1 from public.delivery_progress where delivery_id = p_delivery and picked_up_at is not null) then raise exception 'The driver has already picked this up.'; end if;
  v_was := (select ready_at from public.delivery_progress where delivery_id = p_delivery);
  if coalesce(p_ready, true) then
    if v_was is not null then return; end if;
    insert into public.delivery_progress (delivery_id, ready_at, ready_by, ready_note) values (p_delivery, now(), auth.uid(), v_note)
    on conflict (delivery_id) do update set ready_at = now(), ready_by = auth.uid(), ready_note = v_note, updated_at = now();
    v_no := (select order_number from public.orders where id = v_d.order_id);
    v_name := (select name from public.suppliers where id = v_sup);
    perform public.write_activity('delivery_ready', 'delivery', 'Order ' || v_no || ' is ready for pickup', jsonb_build_object('delivery_id', p_delivery, 'supplier_id', v_sup));
    perform public.notify(v_d.assigned_to, 'delivery_ready', 'Ready for pickup', 'Order ' || v_no || ' is ready at ' || coalesce(v_name, 'the supplier') || '.', '/admin/deliveries');
  else
    if v_was is null then return; end if;
    update public.delivery_progress set ready_at = null, ready_by = null, ready_note = null, updated_at = now() where delivery_id = p_delivery;
    perform public.write_activity('delivery_ready_undone', 'delivery', 'Ready for pickup was withdrawn', jsonb_build_object('delivery_id', p_delivery, 'supplier_id', v_sup));
  end if;
end $$;

-- The driver (own jobs) and owner/manager (all open deliveries) see which ones are ready.
create or replace function public.delivery_ready_map() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'readyAt', pr.ready_at, 'note', pr.ready_note,
                     'supplier', (select s.name from public.suppliers s where s.profile_id = pr.ready_by limit 1)))
    from public.deliveries d join public.delivery_progress pr on pr.delivery_id = d.id
    where pr.ready_at is not null and d.status in ('pending', 'assigned', 'in_transit') and pr.picked_up_at is null
      and (d.assigned_to = auth.uid() or public.ops_can_manage())
  ), '[]'::jsonb);
end $$;

-- 3. Reports (owner and manager) -----------------------------------------------------------------------------------------
create or replace function public.ops_delivery_report(p_from date, p_to date, p_city uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'Choose a valid date range.'; end if;
  return (
    with base as (
      select d.id, d.assigned_to, d.status, d.created_at, d.scheduled_at, d.delivered_at, o.city_id, coalesce(o.delivery_fee, 0) as fee, pr.driver_fee, pr.fail_category,
        case when d.status = 'delivered' then d.delivered_at when d.status = 'failed' then coalesce(pr.failed_at, pr.updated_at, d.created_at) end as done_at
      from public.deliveries d join public.orders o on o.id = d.order_id left join public.delivery_progress pr on pr.delivery_id = d.id
      where (p_city is null or o.city_id = p_city)
    ), inr as (
      select b.*, (b.done_at at time zone 'Africa/Addis_Ababa')::date as day from base b
      where b.status in ('delivered', 'failed') and (b.done_at at time zone 'Africa/Addis_Ababa')::date between p_from and p_to
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'cityId', p_city,
      'totals', jsonb_build_object(
        'delivered', count(*) filter (where status = 'delivered'), 'failed', count(*) filter (where status = 'failed'),
        'open', (select count(*) from base where status in ('pending', 'assigned', 'in_transit')),
        'failRate', round(100.0 * count(*) filter (where status = 'failed') / nullif(count(*), 0), 1),
        'avgMinutes', round(avg(extract(epoch from delivered_at - created_at) / 60) filter (where status = 'delivered')),
        'late', count(*) filter (where status = 'delivered' and scheduled_at is not null and delivered_at > scheduled_at)),
      'money', jsonb_build_object(
        'feesCollected', coalesce(sum(fee) filter (where status = 'delivered'), 0),
        'driverPayEarned', coalesce(sum(driver_fee) filter (where status = 'delivered'), 0),
        'unpriced', count(*) filter (where status = 'delivered' and driver_fee is null),
        'payoutsPaid', (select coalesce(sum(p.amount), 0) from public.driver_payouts p where p.paid_on between p_from and p_to and not exists (select 1 from public.driver_payout_voids v where v.payout_id = p.id)),
        'cashHolding', (select coalesce(sum(p.amount), 0) from public.payments p join public.orders o on o.id = p.order_id
                        where p.method = 'cod' and p.status = 'paid' and p.collected_by is not null and p.handover_id is null and (p_city is null or o.city_id = p_city)),
        'cashReceived', (select coalesce(sum(h.received), 0) from public.cash_handovers h where h.status = 'confirmed' and (h.confirmed_at at time zone 'Africa/Addis_Ababa')::date between p_from and p_to),
        'cashDifference', (select coalesce(sum(h.difference), 0) from public.cash_handovers h where h.status = 'confirmed' and (h.confirmed_at at time zone 'Africa/Addis_Ababa')::date between p_from and p_to)),
      'byCity', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'delivered', x.dl, 'failed', x.fl) order by x.dl desc, x.name) from (
          select coalesce(c.name, 'No city') as name, count(*) filter (where i.status = 'delivered') as dl, count(*) filter (where i.status = 'failed') as fl
          from inr i left join public.cities c on c.id = i.city_id group by 1) x), '[]'::jsonb),
      'byDriver', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'delivered', x.dl, 'failed', x.fl, 'avgMinutes', x.avg_min, 'earned', x.earned) order by x.dl desc, x.name) from (
          select coalesce(nullif(btrim(p.full_name), ''), p.email, 'Unassigned') as name, count(*) filter (where i.status = 'delivered') as dl, count(*) filter (where i.status = 'failed') as fl,
            round(avg(extract(epoch from i.delivered_at - i.created_at) / 60) filter (where i.status = 'delivered')) as avg_min,
            coalesce(sum(i.driver_fee) filter (where i.status = 'delivered'), 0) as earned
          from inr i left join public.profiles p on p.id = i.assigned_to group by 1) x), '[]'::jsonb),
      'byReason', coalesce((select jsonb_agg(jsonb_build_object('kind', x.k, 'count', x.n) order by x.n desc) from (
          select coalesce(i.fail_category, 'other') as k, count(*) as n from inr i where i.status = 'failed' group by 1) x), '[]'::jsonb),
      'byDay', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'delivered', x.dl, 'failed', x.fl) order by x.day) from (
          select i.day, count(*) filter (where i.status = 'delivered') as dl, count(*) filter (where i.status = 'failed') as fl from inr i group by 1) x), '[]'::jsonb)
    ) from inr
  );
end $$;

-- 4. Alerts for managers: created once per delivery and kind --------------------------------------------------------------
create or replace function public.ops_notify_attention() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; v_n integer := 0;
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  for r in
    with flags as (
      select d.id as delivery_id, o.order_number, f.kind
      from public.deliveries d
      join public.orders o on o.id = d.order_id
      left join public.delivery_progress pr on pr.delivery_id = d.id
      cross join lateral (values
        (case when d.status = 'assigned' and pr.accepted_at is null and d.created_at < now() - interval '30 minutes' then 'not_accepted' end),
        (case when d.status in ('assigned', 'in_transit') and d.scheduled_at is not null and d.scheduled_at < now() then 'late' end),
        (case when d.status = 'failed' and not exists (select 1 from public.deliveries d2 where d2.order_id = d.order_id and d2.status <> 'failed')
               and (select count(*) from public.deliveries d3 where d3.order_id = d.order_id and d3.status = 'failed') >= 3 then 'many_failures' end),
        (case when d.status = 'in_transit' and exists (select 1 from public.order_codes oc where oc.order_id = d.order_id and oc.locked_until is not null and oc.locked_until > now()) then 'code_locked' end)
      ) as f(kind)
      where f.kind is not null and d.created_at > now() - interval '30 days'
    ), ins as (
      insert into public.delivery_alerts (delivery_id, kind) select delivery_id, kind from flags on conflict do nothing returning delivery_id, kind
    )
    select ins.kind, fl.order_number from ins join flags fl on fl.delivery_id = ins.delivery_id and fl.kind = ins.kind
  loop
    v_n := v_n + 1;
    perform public.notify_managers('delivery_attention',
      case r.kind when 'not_accepted' then 'Delivery not accepted yet' when 'late' then 'Delivery is late' when 'many_failures' then 'Delivery failed 3 times' else 'Delivery code is locked' end,
      'Order ' || r.order_number || case r.kind when 'not_accepted' then ' has waited for a driver to accept it.' when 'late' then ' is past its scheduled time.'
        when 'many_failures' then ' has failed three times and needs a decision.' else ' had too many wrong code tries. Issue a new code if needed.' end,
      '/admin/deliveries');
  end loop;
  return v_n;
end $$;

-- 5. Permissions ----------------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  revoke all on function public._delivery_failed_stamp() from public, anon, authenticated;
  foreach f in array array['supplier_pickups()', 'supplier_set_ready(uuid, boolean, text)', 'delivery_ready_map()', 'ops_delivery_report(date, date, uuid)', 'ops_notify_attention()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
