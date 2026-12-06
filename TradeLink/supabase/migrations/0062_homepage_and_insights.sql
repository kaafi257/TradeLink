-- Website Management phase 2: homepage control and website insights.
-- Run after 0059_site_settings.sql. Safe to run more than once. Adds one setting key and one report function; nothing existing is removed.

-- 1. Allow the 'homepage' setting (which sections show, and the title of each product row).
alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings add constraint site_settings_key_check check (key in ('maintenance', 'seo', 'pages', 'homepage'));

create or replace function public.set_site_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.is_tl_staff() or public.has_permission('website.manage')) then
    raise exception 'You do not have permission to change the website.';
  end if;
  if p_key not in ('maintenance', 'seo', 'pages', 'homepage') then raise exception 'Unknown setting.'; end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'Invalid value.'; end if;
  if length(p_value::text) > 200000 then raise exception 'That is too much text.'; end if;
  insert into public.site_settings (key, value, updated_at, updated_by) values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.write_activity('site_setting', 'website', 'Updated website: ' || p_key, jsonb_build_object('key', p_key));
end $$;

-- 2. Insights for the Website page: counts only, built from the anonymous site_events. No names, no IP addresses.
create or replace function public.site_insights(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 30), 1), 90); v_from timestamptz := now() - make_interval(days => d); v_prev timestamptz := now() - make_interval(days => 2 * d); r jsonb;
begin
  if auth.uid() is null or not (public.has_permission('website.manage') or public.is_tl_staff()) then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'days', d,
    'visits',        count(*) filter (where kind = 'visit' and created_at >= v_from),
    'prev_visits',   count(*) filter (where kind = 'visit' and created_at < v_from),
    'visitors',      count(distinct session_id) filter (where created_at >= v_from),
    'prev_visitors', count(distinct session_id) filter (where created_at < v_from),
    'viewers',       count(distinct session_id) filter (where kind = 'product_view' and created_at >= v_from),
    'searchers',     count(distinct session_id) filter (where kind = 'search' and created_at >= v_from),
    'product_views', count(*) filter (where kind = 'product_view' and created_at >= v_from),
    'searches',      count(*) filter (where kind = 'search' and created_at >= v_from),
    'empty_searches',count(*) filter (where kind = 'search' and results = 0 and created_at >= v_from),
    'business',      count(distinct session_id) filter (where mode = 'business' and created_at >= v_from),
    'individual',    count(distinct session_id) filter (where mode = 'individual' and created_at >= v_from),
    'top_terms', coalesce((select jsonb_agg(jsonb_build_object('term', t, 'n', n, 'empty', e) order by n desc) from (
        select term t, count(*) n, count(*) filter (where results = 0) e from public.site_events where kind = 'search' and term is not null and created_at >= v_from group by term order by 2 desc limit 8) x), '[]'),
    'missed_terms', coalesce((select jsonb_agg(jsonb_build_object('term', t, 'n', n) order by n desc) from (
        select term t, count(*) n from public.site_events where kind = 'search' and term is not null and results = 0 and created_at >= v_from group by term order by 2 desc limit 8) x), '[]'),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('name', nm, 'n', n) order by n desc) from (
        select p.name nm, count(*) n from public.site_events e join public.products p on p.id = e.ref_id where e.kind = 'product_view' and e.created_at >= v_from group by p.id, p.name order by 2 desc limit 8) x), '[]'),
    'top_categories', coalesce((select jsonb_agg(jsonb_build_object('name', nm, 'n', n) order by n desc) from (
        select c.name nm, count(*) n from public.site_events e join public.categories c on c.id = e.ref_id where e.kind = 'category_view' and e.created_at >= v_from group by c.id, c.name order by 2 desc limit 8) x), '[]'),
    'top_industries', coalesce((select jsonb_agg(jsonb_build_object('name', nm, 'n', n) order by n desc) from (
        select i.name nm, count(*) n from public.site_events e join public.industries i on i.id = e.ref_id where e.kind = 'industry_view' and e.created_at >= v_from group by i.id, i.name order by 2 desc limit 8) x), '[]')
  ) into r from public.site_events where created_at >= v_prev;
  return r;
end $$;
revoke execute on function public.site_insights(int) from public, anon;
grant execute on function public.site_insights(int) to authenticated;
