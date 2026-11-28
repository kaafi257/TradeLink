-- Phase 4 SQL tests: supplier ready for pickup, who may see/change it, reports, manager alerts, security.
-- Run against a COPY of the schema (local Postgres or a staging Supabase project), never production. One rolled-back transaction.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/phase3_pricing.test.sql
\set QUIET on
\pset tuples_only on
begin;
\o /dev/null
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);

-- act as a user: role authenticated + their id. t.as_anon() acts as a guest. t.root() goes back to the owner of the DB.
create function t.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('role', 'authenticated', true); end $$;
create function t.as_anon() returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', '', true); perform set_config('role', 'anon', true); end $$;
create function t.root() returns void language plpgsql as $$ begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claim.sub', '', true); end $$;
grant usage on schema t to public;
grant all on all tables in schema t to public;
grant execute on all functions in schema t to public;
grant usage on all sequences in schema t to public;

-- expect_ok / expect_err run one statement and record whether it behaved as expected
create function t.ok(p_name text, p_sql text) returns void language plpgsql as $$
begin
  begin execute p_sql; insert into t.results (name, ok) values (p_name, true);
  exception when others then insert into t.results (name, ok, detail) values (p_name, false, 'unexpected error: ' || sqlerrm); end;
end $$;
create function t.err(p_name text, p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; insert into t.results (name, ok, detail) values (p_name, false, 'expected an error but it succeeded');
  exception when others then
    insert into t.results (name, ok, detail) values (p_name, sqlerrm ilike '%' || p_like || '%', case when sqlerrm ilike '%' || p_like || '%' then null else 'wrong error: ' || sqlerrm end);
  end;
end $$;
create function t.check(p_name text, p_cond boolean) returns void language plpgsql as $$ begin insert into t.results (name, ok) values (p_name, coalesce(p_cond, false)); end $$;



-- ---------- fixtures (as superuser) ----------
select set_config('t.mgr', gen_random_uuid()::text, true), set_config('t.drvA', gen_random_uuid()::text, true), set_config('t.drvB', gen_random_uuid()::text, true),
       set_config('t.owner', gen_random_uuid()::text, true), set_config('t.supU', gen_random_uuid()::text, true), set_config('t.supV', gen_random_uuid()::text, true), set_config('t.supW', gen_random_uuid()::text, true),
       set_config('t.cA', gen_random_uuid()::text, true), set_config('t.cB', gen_random_uuid()::text, true), set_config('t.zK', gen_random_uuid()::text, true),
       set_config('t.ind', gen_random_uuid()::text, true), set_config('t.sup', gen_random_uuid()::text, true), set_config('t.sup2', gen_random_uuid()::text, true), set_config('t.sup3', gen_random_uuid()::text, true),
       set_config('t.p1', gen_random_uuid()::text, true), set_config('t.p2', gen_random_uuid()::text, true);
insert into auth.users (id, email) select current_setting('t.' || k)::uuid, k || '@test.local' from unnest(array['owner','mgr','drvA','drvB','supU','supV','supW']) k;
insert into public.profiles (id, email, full_name, role, active)
select current_setting('t.' || k)::uuid, k || '@test.local', initcap(k), r::public.app_role, true
from (values ('owner','owner'), ('mgr','manager'), ('drvA','delivery'), ('drvB','delivery'), ('supU','supplier'), ('supV','supplier'), ('supW','supplier')) v(k, r)
on conflict (id) do update set role = excluded.role, active = true, full_name = excluded.full_name;
insert into public.cities (id, name) values (current_setting('t.cA')::uuid, 'Dire Dawa'), (current_setting('t.cB')::uuid, 'Addis Ababa');
insert into public.city_zones (id, city_id, name) values (current_setting('t.zK')::uuid, current_setting('t.cA')::uuid, 'Kezira');
insert into public.driver_cities (profile_id, city_id) values (current_setting('t.drvA')::uuid, current_setting('t.cA')::uuid), (current_setting('t.drvB')::uuid, current_setting('t.cA')::uuid);
insert into public.industries (id, name) values (current_setting('t.ind')::uuid, 'Test industry');
insert into public.suppliers (id, name, industry_id, profile_id, status, active) values
  (current_setting('t.sup')::uuid, 'Shop with pin', current_setting('t.ind')::uuid, current_setting('t.supU')::uuid, 'approved', true),
  (current_setting('t.sup2')::uuid, 'Oil shop', current_setting('t.ind')::uuid, current_setting('t.supV')::uuid, 'approved', true),
  (current_setting('t.sup3')::uuid, 'Other shop', current_setting('t.ind')::uuid, current_setting('t.supW')::uuid, 'approved', true);
insert into public.supplier_locations (supplier_id, lat, lng) values (current_setting('t.sup')::uuid, 9.5900, 41.8600);
insert into public.products (id, name, category, unit, wholesale_price, retail_price, stock_quantity, audience, active, supplier_id) values
  (current_setting('t.p1')::uuid, 'Flour', 'Test', 'bag', 100, 200, 1000, 'b2c', true, current_setting('t.sup')::uuid),
  (current_setting('t.p2')::uuid, 'Oil', 'Test', 'litre', 50, 100, 1000, 'b2c', true, current_setting('t.sup2')::uuid);
update public.checkout_settings set cod_enabled = true, delivery_fee = 50, free_delivery_over = 1000 where id;
update public.profiles set role = 'owner' where id = current_setting('t.owner')::uuid;
create function t.u(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;
create function t.items(two boolean default false) returns jsonb language sql as $$
  select case when two then jsonb_build_array(jsonb_build_object('product_id', t.u('p1'), 'quantity', 2), jsonb_build_object('product_id', t.u('p2'), 'quantity', 3))
              else jsonb_build_array(jsonb_build_object('product_id', t.u('p1'), 'quantity', 2)) end $$;
create function t.key() returns text language sql as $$ select 'key-' || replace(gen_random_uuid()::text, '-', '') $$;
create function t.photo() returns text language sql as $$ select 'data:image/jpeg;base64,' || repeat('A', 1500) $$;
create function t.nots(kind text, who uuid default null) returns bigint language sql security definer as $$ select count(*) from public.notifications where notifications.kind = $1 and ($2 is null or user_id = $2) $$;
create function t.codeof(n text) returns text language sql security definer as $$ select code from public.order_codes oc join public.orders o on o.id = oc.order_id where o.order_number = n $$;
create function t.did(n text) returns uuid language sql security definer as $$ select d.id from public.deliveries d join public.orders o on o.id = d.order_id where o.order_number = n order by d.created_at desc limit 1 $$;
create function t.prog(n text, col text) returns text language plpgsql security definer as $$ declare r text; begin execute format('select %I::text from public.delivery_progress where delivery_id = %L', col, t.did(n)) into r; return r; end $$;
create function t.order(two boolean default false) returns text language plpgsql as $$
declare n text;
begin
  perform t.as_anon();
  n := (public.place_order(t.items(two), 'Meron Secret', '0911555123', null, 'Secret Street 5', null, 'cod', t.key(), ''))->>'order_number';
  perform t.root();
  return n;
end $$;
create function t.assign(n text, drv text) returns void language plpgsql as $$
declare v_o uuid := (select id from public.orders where order_number = n);
begin
  update public.orders set status = 'ready', city_id = t.u('cA'), zone_id = t.u('zK') where id = v_o;
  perform t.as_user(t.u('mgr')); perform public.assign_delivery(v_o, t.u(drv), null, null);
  perform t.as_user(t.u(drv)); perform public.driver_respond(t.did(n), true, null);
  perform t.root();
end $$;
create function t.pick(n text, drv text) returns void language plpgsql as $$
begin perform t.as_user(t.u(drv)); perform public.driver_mark_picked_up(t.did(n)); perform public.driver_start(t.did(n)); perform t.root(); end $$;
create function t.finish(n text, drv text) returns void language plpgsql as $$
begin perform t.as_user(t.u(drv)); perform public.driver_complete(t.did(n), t.photo(), t.codeof(n)); perform t.root(); end $$;

-- ================= A. supplier sees only its own goods, never the customer =================
select set_config('t.o1', t.order(true), true);          -- two suppliers in one order (flour + oil)
select t.assign(current_setting('t.o1'), 'drvA');
select t.as_user(t.u('supU'));
select t.check('pickups: the flour supplier sees the delivery', jsonb_array_length(public.supplier_pickups()) = 1);
select t.check('pickups: it shows only its own items', public.supplier_pickups()->0->>'items' like '2% bag Flour' and public.supplier_pickups()->0->>'items' not ilike '%Oil%');
select t.check('pickups: the customer name is not shown', public.supplier_pickups()::text not ilike '%Meron%');
select t.check('pickups: the customer phone is not shown', public.supplier_pickups()::text not like '%0911555123%');
select t.check('pickups: the customer address is not shown', public.supplier_pickups()::text not ilike '%Secret Street%');
select t.check('pickups: starts as not ready', (public.supplier_pickups()->0->>'readyAt') is null);
select t.as_user(t.u('supV'));
select t.check('pickups: the oil supplier sees only oil', public.supplier_pickups()->0->>'items' like '3% litre Oil' and public.supplier_pickups()->0->>'items' not ilike '%Flour%');
select t.as_user(t.u('supW'));
select t.check('pickups: a supplier with no goods in the order sees nothing', jsonb_array_length(public.supplier_pickups()) = 0);
select t.err('ready: a supplier with no goods in it cannot mark it', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))), 'not yours');
select t.as_user(t.u('drvA'));
select t.err('ready: a driver cannot use the supplier function', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))), 'Not allowed');
select t.err('pickups: a driver cannot open the supplier list', 'select public.supplier_pickups()', 'Not allowed');
select t.as_user(t.u('mgr'));
select t.err('ready: a manager account is not a supplier', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))), 'Not allowed');
select t.as_anon();
select t.err('ready: a guest cannot mark ready', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))), 'permission denied');
select t.err('pickups: a guest cannot list', 'select public.supplier_pickups()', 'permission denied');
select t.root();

-- ================= B. marking ready =================
select t.as_user(t.u('supU'));
select t.ok('ready: the supplier marks it ready with a note', format('select public.supplier_set_ready(%L, true, %L)', t.did(current_setting('t.o1')), 'Box at the gate'));
select t.root();
select t.check('ready: the time is stored', t.prog(current_setting('t.o1'), 'ready_at') is not null);
select t.check('ready: who marked it is stored', t.prog(current_setting('t.o1'), 'ready_by') = t.u('supU')::text);
select t.check('ready: the note is stored', t.prog(current_setting('t.o1'), 'ready_note') = 'Box at the gate');
select t.check('ready: the driver was told once', t.nots('delivery_ready', t.u('drvA')) = 1);
select t.check('ready: the other driver was not told', t.nots('delivery_ready', t.u('drvB')) = 0);
select t.check('ready: it is in the activity log', exists (select 1 from public.activity_logs where action = 'delivery_ready'));
select t.as_user(t.u('supU'));
select t.ok('ready: marking again is harmless', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))));
select t.root();
select t.check('ready: marking again does not tell the driver twice', t.nots('delivery_ready', t.u('drvA')) = 1);
select t.check('ready: marking again keeps the first note', t.prog(current_setting('t.o1'), 'ready_note') = 'Box at the gate');
select t.as_user(t.u('drvA'));
select t.check('map: the assigned driver sees it is ready', public.delivery_ready_map()->0->>'supplier' = 'Shop with pin');
select t.as_user(t.u('drvB'));
select t.check('map: another driver does not see it', jsonb_array_length(public.delivery_ready_map()) = 0);
select t.as_user(t.u('mgr'));
select t.check('map: a manager sees it', jsonb_array_length(public.delivery_ready_map()) = 1);
select t.as_user(t.u('supU'));
select t.check('map: a supplier only sees what is theirs to do through pickups (map shows none for non-drivers)', jsonb_array_length(public.delivery_ready_map()) = 0);
select t.as_anon();
select t.err('map: a guest cannot read it', 'select public.delivery_ready_map()', 'permission denied');
select t.as_user(t.u('supU'));
select t.check('pickups: it now shows as ready', (public.supplier_pickups()->0->>'readyAt') is not null);

-- ================= C. withdraw, and after pickup =================
select t.ok('ready: the supplier withdraws it', format('select public.supplier_set_ready(%L, false, null)', t.did(current_setting('t.o1'))));
select t.root();
select t.check('ready: withdrawn means no time and no note', t.prog(current_setting('t.o1'), 'ready_at') is null and t.prog(current_setting('t.o1'), 'ready_note') is null);
select t.check('ready: the withdrawal is in the activity log', exists (select 1 from public.activity_logs where action = 'delivery_ready_undone'));
select t.as_user(t.u('supU'));
select t.ok('ready: marking ready again after a withdrawal works', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))));
select t.root();
select t.check('ready: the driver is told again after a withdrawal and a new ready', t.nots('delivery_ready', t.u('drvA')) = 2);
select t.pick(current_setting('t.o1'), 'drvA');
select t.as_user(t.u('supU'));
select t.err('ready: after pickup it cannot be changed', format('select public.supplier_set_ready(%L, false, null)', t.did(current_setting('t.o1'))), 'already picked');
select t.check('pickups: after pickup it leaves the supplier list', jsonb_array_length(public.supplier_pickups()) = 0);
select t.root();

-- ================= D. closed deliveries, and an unassigned one =================
select set_config('t.o2', t.order(), true);
update public.orders set status = 'ready', city_id = t.u('cA'), zone_id = t.u('zK') where order_number = current_setting('t.o2');
select t.as_user(t.u('mgr')); select public.assign_delivery((select id from public.orders where order_number = current_setting('t.o2')), t.u('drvA'), null, null);
select t.as_user(t.u('supU'));
select t.ok('ready: a supplier can mark it ready before the driver accepts', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o2'))));
select t.root();
select t.check('ready: the delivery stays assigned (ready does not move it)', (select status from public.deliveries where id = t.did(current_setting('t.o2'))) = 'assigned');
select t.finish(current_setting('t.o1'), 'drvA');
select t.as_user(t.u('supU'));
select t.check('pickups: a delivered one is not listed', not (public.supplier_pickups()::text like '%' || current_setting('t.o1') || '%'));
select t.err('ready: a closed delivery cannot be changed', format('select public.supplier_set_ready(%L, true, null)', t.did(current_setting('t.o1'))), 'closed');
select t.root();

-- ================= E. failed time, reports =================
select t.as_user(t.u('drvA')); select public.driver_respond(t.did(current_setting('t.o2')), true, null);
select public.driver_mark_picked_up(t.did(current_setting('t.o2'))); select public.driver_start(t.did(current_setting('t.o2')));
select public.driver_fail(t.did(current_setting('t.o2')), 'Customer did not answer', 'customer_unreachable');
select t.root();
select t.check('failed: the time it failed is stored', t.prog(current_setting('t.o2'), 'failed_at') is not null);
select t.as_user(t.u('mgr'));
select t.check('report: delivered count', (public.ops_delivery_report(current_date - 1, current_date + 1)->'totals'->>'delivered')::int = 1);
select t.check('report: failed count', (public.ops_delivery_report(current_date - 1, current_date + 1)->'totals'->>'failed')::int = 1);
select t.check('report: failure rate is 50', (public.ops_delivery_report(current_date - 1, current_date + 1)->'totals'->>'failRate')::numeric = 50.0);
select t.check('report: the failure reason is counted', public.ops_delivery_report(current_date - 1, current_date + 1)->'byReason'->0->>'kind' = 'customer_unreachable');
select t.check('report: the driver row adds up', (public.ops_delivery_report(current_date - 1, current_date + 1)->'byDriver'->0->>'delivered')::int = 1 and (public.ops_delivery_report(current_date - 1, current_date + 1)->'byDriver'->0->>'failed')::int = 1);
select t.check('report: fees collected equal the delivered order fee', (public.ops_delivery_report(current_date - 1, current_date + 1)->'money'->>'feesCollected')::numeric = (select delivery_fee from public.orders where order_number = current_setting('t.o1')));
select t.check('report: a city filter for another city shows nothing', (public.ops_delivery_report(current_date - 1, current_date + 1, t.u('cB'))->'totals'->>'delivered')::int = 0);
select t.check('report: a city filter for the right city keeps it', (public.ops_delivery_report(current_date - 1, current_date + 1, t.u('cA'))->'totals'->>'delivered')::int = 1);
select t.check('report: a range with no deliveries is all zero, not an error', (public.ops_delivery_report(current_date - 30, current_date - 20)->'totals'->>'delivered')::int = 0);
select t.err('report: a reversed range is refused', 'select public.ops_delivery_report(current_date, current_date - 1)', 'valid date range');
select t.err('report: a range over 400 days is refused', 'select public.ops_delivery_report(current_date - 500, current_date)', 'valid date range');
select t.as_user(t.u('drvA'));
select t.err('report: a driver cannot open it', 'select public.ops_delivery_report(current_date - 1, current_date)', 'Not allowed');
select t.as_user(t.u('supU'));
select t.err('report: a supplier cannot open it', 'select public.ops_delivery_report(current_date - 1, current_date)', 'Not allowed');
select t.as_anon();
select t.err('report: a guest cannot open it', 'select public.ops_delivery_report(current_date - 1, current_date)', 'permission denied');
select t.root();

-- ================= F. manager alerts, once each =================
select set_config('t.o3', t.order(), true);
select t.assign(current_setting('t.o3'), 'drvB');
update public.deliveries set scheduled_at = now() - interval '1 hour' where id = t.did(current_setting('t.o3'));
select t.as_user(t.u('drvA'));
select t.err('alerts: a driver cannot run the scan', 'select public.ops_notify_attention()', 'Not allowed');
select t.as_user(t.u('mgr'));
select t.check('alerts: the scan creates the late alert', public.ops_notify_attention() >= 1);
select t.root();
select t.check('alerts: the manager and owner were told', t.nots('delivery_attention', t.u('mgr')) >= 1 and t.nots('delivery_attention', t.u('owner')) >= 1);
select set_config('t.before', t.nots('delivery_attention')::text, true);
select t.as_user(t.u('mgr'));
select t.check('alerts: running the scan again creates nothing new', public.ops_notify_attention() = 0);
select t.root();
select t.check('alerts: and sends no duplicate notifications', t.nots('delivery_attention')::text = current_setting('t.before'));
select t.check('alerts: drivers and suppliers were never sent a manager alert', t.nots('delivery_attention', t.u('drvA')) = 0 and t.nots('delivery_attention', t.u('supU')) = 0);

-- ================= G. security and compatibility =================
select t.as_user(t.u('drvA'));
select t.err('security: alert records are not readable directly', 'select * from public.delivery_alerts', 'permission denied');
select t.err('security: the failed-time trigger function is internal', 'select public._delivery_failed_stamp()', 'permission denied');
select t.root();
select t.check('security: row level security is on for the alert table', (select relrowsecurity from pg_class where relname = 'delivery_alerts' and relnamespace = 'public'::regnamespace));
select t.check('security: every new function runs as its owner with a fixed search path', (select bool_and(prosecdef and exists (select 1 from unnest(proconfig) c where c like 'search_path=%')) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('supplier_pickups', 'supplier_set_ready', 'delivery_ready_map', 'ops_delivery_report', 'ops_notify_attention', '_delivery_failed_stamp')));
select t.check('compat: the existing delivery list function still works', (select jsonb_typeof(public.ops_delivery_list()) = 'object' from (select t.as_user(t.u('mgr'))) x));
select t.root();
select t.check('compat: Phase 1-3 functions are all still present', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('ops_delivery_list', 'driver_complete', 'driver_fail', 'ops_override_delivered', 'ops_record_payout', 'ops_confirm_handover', 'quote_delivery_fee', 'place_order', 'driver_my_jobs')) >= 10);

-- ---------- report ----------
select t.root();
\o
select format('%s  %s%s', case when ok then 'PASS' else 'FAIL' end, name, coalesce('   <- ' || detail, '')) as result from t.results order by n;
select format('%s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as summary from t.results;
do $$ begin if exists (select 1 from t.results where not ok) then raise exception 'Phase 4 SQL tests FAILED'; end if; end $$;
rollback;
