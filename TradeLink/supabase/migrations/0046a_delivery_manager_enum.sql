-- 0046a: add the "dispatcher" role (shown in the app as "Delivery manager"). ADDITIVE. Run this script ALONE first.
-- Postgres cannot use a new enum value in the same transaction that adds it, so the rest is in 0046b.
alter type public.app_role add value if not exists 'dispatcher';
