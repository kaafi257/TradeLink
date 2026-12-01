-- Security SQL tests: RLS on every table, guest and signed-in customer access, admin functions closed, public views, storage buckets, definer search_path.
-- Run against a COPY of the schema (local Postgres or a staging Supabase project), never production.
-- Everything happens inside one transaction that is rolled back, so no data remains.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/security_rls.test.sql   (prints PASS/FAIL per test; exits non-zero on failure)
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
select set_config('t.cust', gen_random_uuid()::text, true), set_config('t.cust2', gen_random_uuid()::text, true);
insert into auth.users (id, email) values (current_setting('t.cust')::uuid, 'cust@test.local'), (current_setting('t.cust2')::uuid, 'cust2@test.local');
create function t.u(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;

-- ---------- 1. every table in public has row level security on ----------
select t.check('rls: ' || c.relname || ' has row level security enabled', c.relrowsecurity)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r';

-- ---------- 2. guests (anon) ----------
-- 2a. a guest has no write privilege on any table
select t.check('anon: no insert/update/delete/truncate on ' || c.relname,
  not (has_table_privilege('anon', c.oid, 'INSERT') or has_table_privilege('anon', c.oid, 'UPDATE')
    or has_table_privilege('anon', c.oid, 'DELETE') or has_table_privilege('anon', c.oid, 'TRUNCATE')))
from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r';

-- 2b. a guest may only read tables on this list; everything else must be closed
select t.check('anon: cannot read table ' || c.relname || ' (not on the public list)',
  c.relname in ('product_reviews', 'site_banners', 'featured_items', 'site_controls') or not has_table_privilege('anon', c.oid, 'SELECT'))
from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r';

-- 2c. product_reviews: only the safe columns are readable by a guest
select t.check('anon: product_reviews exposes no email/phone/order column',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'product_reviews'
    and has_column_privilege('anon', 'public.product_reviews', column_name, 'SELECT')
    and column_name in ('email', 'phone', 'customer_email', 'customer_phone', 'order_id', 'user_id')));

-- 2d. a guest may only call the functions meant for guests
select t.check('anon: function ' || p.proname || '() is not open to guests',
  p.proname = any (array['apply_coupon','checkout_options','orders_by_contact','place_order','set_order_location','submit_payment_proof',
    'submit_quote','submit_request','subscribe_newsletter','sync_promotions','track_driver','track_event','track_order','track_request',
    'upload_payment_receipt','add_review','log_login'])
  or not has_function_privilege('anon', p.oid, 'EXECUTE'))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f';

-- 2e. admin-only functions must never be open to guests
select t.check('anon: admin function ' || f || '() is closed', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = f and has_function_privilege('anon', p.oid, 'EXECUTE')))
from unnest(array['adjust_stock','admin_create_purchase_order','admin_po_action','assign_delivery','cancel_order','convert_quote_to_order',
  'create_promotion','record_payout','record_sale','review_supplier','review_supplier_product','set_category_commission',
  'set_listing_price','set_site_enabled','set_supplier_fee_rate','payments_received','verify_bank_payment','price_quote','has_permission']) f;

-- ---------- 3. public views never show internal fields ----------
select t.check('view ' || table_name || ' hides internal column ' || column_name, false)
from information_schema.columns
where table_schema = 'public' and table_name like 'public\_%'
  and column_name in ('sku', 'stock_quantity', 'reorder_level', 'cost_price', 'supplier_id', 'supplier_product_id', 'email', 'phone', 'password', 'service_role');

-- ---------- 4. a signed-in customer (no staff role) sees nothing private ----------
select t.as_user(t.u('cust'));
select t.root();

do $$
declare r record; n bigint;
begin
  for r in select unnest(array['orders','order_items','payments','payment_receipts','activity_logs','newsletter_subscribers','support_tickets','support_messages',
      'deliveries','delivery_agents','quotations','quotation_items','sales','sale_commissions','supplier_payouts','driver_payouts','cash_handovers',
      'refunds','returns_disputes','purchase_orders','inventory_movements','role_permissions','coupons','coupon_redemptions']) as tbl loop
    perform t.root();
    if to_regclass('public.' || r.tbl) is null then continue; end if;
    perform t.as_user(t.u('cust'));
    begin
      execute format('select count(*) from public.%I', r.tbl) into n;
      perform t.root(); insert into t.results (name, ok, detail) values ('customer: reads 0 rows of ' || r.tbl, n = 0, case when n = 0 then null else n || ' rows visible' end);
    exception when others then
      perform t.root(); insert into t.results (name, ok) values ('customer: reads 0 rows of ' || r.tbl || ' (blocked)', true);
    end;
  end loop;
  perform t.root();
end $$;

-- profiles: a customer can see at most their own row, never someone else's
select t.root();
insert into public.profiles (id, email, full_name, role, active) values (t.u('cust2'), 'cust2@test.local', 'Other', 'staff', true) on conflict (id) do nothing;
select t.as_user(t.u('cust'));
select t.check('customer: cannot read another user''s profile', (select count(*) from public.profiles where id = t.u('cust2')) = 0);
do $$ begin begin update public.profiles set role = 'super_admin' where id = t.u('cust'); exception when others then null; end; end $$;
select t.root();
select t.check('customer: role did not change', coalesce((select role::text from public.profiles where id = t.u('cust')), 'none') <> 'super_admin');

-- ---------- 5. storage buckets ----------
select t.check('bucket ' || id || ' has a file size limit', file_size_limit is not null) from storage.buckets;
select t.check('bucket ' || id || ' limits file types', allowed_mime_types is not null) from storage.buckets;
select t.check('bucket ' || id || ' limits file types to safe formats (no html/svg/scripts)',
  allowed_mime_types is null or not exists (select 1 from unnest(allowed_mime_types) m where m ilike '%html%' or m ilike '%javascript%' or m ilike '%svg%'))
from storage.buckets;

-- ---------- 6. functions that run with owner rights must pin search_path ----------
select t.check('definer function ' || p.proname || '() pins search_path',
  exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef;

-- ---------- report ----------
select t.root();
\o
select format('%s  %s%s', case when ok then 'PASS' else 'FAIL' end, name, coalesce('   <- ' || detail, '')) as result from t.results order by n;
select format('%s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as summary from t.results;
do $$ begin if exists (select 1 from t.results where not ok) then raise exception 'Security SQL tests FAILED'; end if; end $$;
rollback;
