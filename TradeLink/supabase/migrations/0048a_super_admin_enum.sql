-- 0048a: add the "super_admin" role. ADDITIVE. Run this script ALONE first; the new value can only be used after it has finished.
alter type public.app_role add value if not exists 'super_admin';
