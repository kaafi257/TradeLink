-- Website Management phase 4: Audience (newsletter subscribers, failed searches, missing pages).
-- Run after 0067_site_drafts_history.sql. Safe to run more than once. Additive.
-- Missing pages are counted anonymously from the existing site_events log: only the page path, no names, no IP addresses.

alter table public.site_events drop constraint if exists site_events_kind_check;
alter table public.site_events add constraint site_events_kind_check
  check (kind in ('visit','product_view','category_view','industry_view','search','not_found'));

create or replace function public.track_event(p_session text, p_kind text, p_ref uuid default null, p_term text default null, p_results int default null, p_mode text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_session is null or char_length(p_session) not between 8 and 64 then return; end if;
  if p_kind is null or p_kind not in ('visit','product_view','category_view','industry_view','search','not_found') then return; end if;
  if (select count(*) from public.site_events where session_id = p_session and created_at > now() - interval '1 hour') >= 200 then return; end if;
  insert into public.site_events(session_id, kind, ref_id, term, results, mode)
  values (p_session, p_kind, p_ref, left(nullif(btrim(p_term), ''), 80), greatest(p_results, 0),
          case when p_mode in ('business','individual') then p_mode end);
end $$;
revoke execute on function public.track_event(text,text,uuid,text,int,text) from public;
grant execute on function public.track_event(text,text,uuid,text,int,text) to anon, authenticated;

-- Counts for the Audience tab. Staff with the website permission only.
create or replace function public.website_audience(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 30), 1), 90); v_from timestamptz := now() - make_interval(days => d);
begin
  if not public.site_can_manage() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'days', d,
    'failed_searches', coalesce((select jsonb_agg(jsonb_build_object('term', t, 'n', n) order by n desc, t)
        from (select lower(term) t, count(*) n from public.site_events where kind = 'search' and results = 0 and term is not null and created_at >= v_from group by lower(term) order by 2 desc, 1 limit 25) x), '[]'::jsonb),
    'missing_pages', coalesce((select jsonb_agg(jsonb_build_object('path', t, 'n', n) order by n desc, t)
        from (select term t, count(*) n from public.site_events where kind = 'not_found' and term is not null and created_at >= v_from group by term order by 2 desc, 1 limit 25) x), '[]'::jsonb));
end $$;
revoke execute on function public.website_audience(int) from public, anon;
grant execute on function public.website_audience(int) to authenticated;
