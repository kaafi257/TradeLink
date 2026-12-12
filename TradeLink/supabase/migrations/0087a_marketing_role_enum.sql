-- 0087a: add the "marketing" role (shown in the app as "Marketing manager"). ADDITIVE. Run this script ALONE first.
-- Postgres cannot use a new enum value in the same transaction that adds it, so everything else is in 0087b.
alter type public.app_role add value if not exists 'marketing';
