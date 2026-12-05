-- 0058a: add the Finance role. Run this FIRST and let it finish, then run 0058b.
-- (A new role value cannot be used in the same step that adds it, so permissions are in 0058b.)
alter type public.app_role add value if not exists 'finance';
