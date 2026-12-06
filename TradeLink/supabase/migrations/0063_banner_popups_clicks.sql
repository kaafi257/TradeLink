-- Website Management: pop-up banners, audience and click counts.
-- Run once in the Supabase SQL editor. Safe to run more than once. Existing banners keep working as top-bar banners shown to everyone.

alter table public.site_banners add column if not exists style text not null default 'bar';
alter table public.site_banners add column if not exists audience text not null default 'all';
alter table public.site_banners add column if not exists cta_label text;
alter table public.site_banners add column if not exists code text;
alter table public.site_banners add column if not exists views int not null default 0;
alter table public.site_banners add column if not exists clicks int not null default 0;
alter table public.site_banners drop constraint if exists site_banners_style_check;
alter table public.site_banners add constraint site_banners_style_check check (style in ('bar', 'popup'));
alter table public.site_banners drop constraint if exists site_banners_audience_check;
alter table public.site_banners add constraint site_banners_audience_check check (audience in ('all', 'visitors', 'signed_in'));
alter table public.site_banners drop constraint if exists site_banners_cta_check;
alter table public.site_banners add constraint site_banners_cta_check check (cta_label is null or char_length(cta_label) <= 30);
alter table public.site_banners drop constraint if exists site_banners_code_check;
alter table public.site_banners add constraint site_banners_code_check check (code is null or code ~ '^[A-Za-z0-9_-]{2,24}$');

-- The public site counts a view when a banner is shown and a click when it is used. Counters only: nothing about the visitor is stored.
create or replace function public.banner_hit(p_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'view' then update public.site_banners set views = views + 1 where id = p_id and active;
  elsif p_kind = 'click' then update public.site_banners set clicks = clicks + 1 where id = p_id and active;
  end if;
end $$;
revoke execute on function public.banner_hit(uuid, text) from public;
grant execute on function public.banner_hit(uuid, text) to anon, authenticated;
