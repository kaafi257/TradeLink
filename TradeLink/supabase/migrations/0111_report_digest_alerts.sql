-- Daily summary and business alerts, sent as in-app notifications to the people who can view reports.
-- Runs by itself every morning (08:00 Addis Ababa) through pg_cron, which Supabase includes.
-- Safe to run twice. To test now, run:  select public.report_daily_digest();  select public.report_alerts_run();
-- (each message is sent at most once per day, so a second test run the same day stays quiet)

-- Sends one notice to the report viewers, unless the same kind + title was already sent today.
create or replace function public._report_notice(p_kind text, p_title text, p_body text, p_link text default '/admin/reports') returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.notifications n where n.kind = p_kind and n.title = p_title
             and (n.created_at at time zone 'Africa/Addis_Ababa')::date = (now() at time zone 'Africa/Addis_Ababa')::date) then
    return;
  end if;
  perform public.notify_staff(array['owner','manager'], 'reports.view', p_kind, left(p_title, 160), left(p_body, 600), p_link);
end $$;
revoke all on function public._report_notice(text, text, text, text) from public, anon, authenticated;

-- Yesterday in numbers.
create or replace function public.report_daily_digest() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from timestamptz := ((date_trunc('day', now() at time zone 'Africa/Addis_Ababa') - interval '1 day') at time zone 'Africa/Addis_Ababa');
  v_to timestamptz := ((date_trunc('day', now() at time zone 'Africa/Addis_Ababa')) at time zone 'Africa/Addis_Ababa');
  v_orders int; v_rev numeric; v_quotes int; v_pending int; v_out int; v_sup int; v_prev_rev numeric; v_body text; v_chg text := '';
begin
  select count(*) filter (where stage <> 'cancelled'), coalesce(sum(total_amount) filter (where stage <> 'cancelled'), 0)
    into v_orders, v_rev from public.report_orders_v where created_at >= v_from and created_at < v_to;
  select coalesce(sum(total_amount) filter (where stage <> 'cancelled'), 0) into v_prev_rev
    from public.report_orders_v where created_at >= v_from - interval '1 day' and created_at < v_from;
  select count(*) into v_quotes from public.quotations where created_at >= v_from and created_at < v_to;
  select count(*) into v_pending from public.orders where status = 'pending';
  select count(*) into v_out from public.products where active and stock_quantity <= 0;
  select count(*) into v_sup from public.suppliers where status = 'pending';
  if v_prev_rev > 0 then
    v_chg := ' (' || case when v_rev >= v_prev_rev then '+' else '-' end || round(abs(v_rev - v_prev_rev) / v_prev_rev * 100) || '% on the day before)';
  end if;
  v_body := v_orders || ' orders, ' || to_char(v_rev, 'FM999,999,990') || ' ETB' || v_chg || '. ' || v_quotes || ' new inquiries.'
         || case when v_pending > 0 then ' ' || v_pending || ' orders pending.' else '' end
         || case when v_out > 0 then ' ' || v_out || ' products out of stock.' else '' end
         || case when v_sup > 0 then ' ' || v_sup || ' suppliers to verify.' else '' end;
  perform public._report_notice('report_digest', 'Daily summary · ' || to_char(v_from at time zone 'Africa/Addis_Ababa', 'Mon DD'), v_body);
end $$;
revoke all on function public.report_daily_digest() from public, anon, authenticated;

-- Things that need a person to act.
create or replace function public.report_alerts_run() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from timestamptz := ((date_trunc('day', now() at time zone 'Africa/Addis_Ababa') - interval '1 day') at time zone 'Africa/Addis_Ababa');
  v_to timestamptz := ((date_trunc('day', now() at time zone 'Africa/Addis_Ababa')) at time zone 'Africa/Addis_Ababa');
  v_y int; v_avg numeric; v_n int; v_sum numeric;
begin
  -- Sales dropped: yesterday had less than half of the daily average of the 7 days before.
  select count(*) into v_y from public.report_orders_v where stage <> 'cancelled' and created_at >= v_from and created_at < v_to;
  select count(*) / 7.0 into v_avg from public.report_orders_v where stage <> 'cancelled' and created_at >= v_from - interval '7 days' and created_at < v_from;
  if v_avg >= 3 and v_y < v_avg * 0.5 then
    perform public._report_notice('report_alert', 'Orders dropped yesterday', v_y || ' orders yesterday against about ' || round(v_avg) || ' a day in the week before.');
  end if;
  -- Unpaid for over 7 days.
  select count(*), coalesce(sum(total_amount - amount_paid), 0) into v_n, v_sum from public.orders
    where status <> 'cancelled' and created_at < now() - interval '7 days' and total_amount > coalesce(amount_paid, 0);
  if v_n > 0 then
    perform public._report_notice('report_alert', 'Unpaid orders over 7 days: ' || v_n, to_char(v_sum, 'FM999,999,990') || ' ETB is still owed on these orders.', '/admin/orders');
  end if;
  -- Orders waiting more than a day.
  select count(*) into v_n from public.orders where status = 'pending' and created_at < now() - interval '1 day';
  if v_n > 0 then
    perform public._report_notice('report_alert', 'Orders pending over a day: ' || v_n, 'These orders have not been confirmed yet.', '/admin/orders');
  end if;
  -- Suppliers waiting for verification more than 3 days.
  select count(*) into v_n from public.suppliers where status = 'pending' and created_at < now() - interval '3 days';
  if v_n > 0 then
    perform public._report_notice('report_alert', 'Suppliers waiting over 3 days: ' || v_n, 'Verify or reject them so they are not left waiting.', '/admin/suppliers');
  end if;
end $$;
revoke all on function public.report_alerts_run() from public, anon, authenticated;

-- Schedule: 05:00 UTC = 08:00 in Addis Ababa.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname in ('report-daily-digest', 'report-alerts');
  perform cron.schedule('report-daily-digest', '0 5 * * *', 'select public.report_daily_digest()');
  perform cron.schedule('report-alerts', '5 5 * * *', 'select public.report_alerts_run()');
exception when others then
  raise notice 'pg_cron is not available, so the daily messages will not run by themselves: %', sqlerrm;
end $$;
