-- TradeLink: homepage banner upgrade. Additive and safe to run more than once. Run after 0020.
alter table public.campaign_slides add column if not exists starts_at timestamptz;
alter table public.campaign_slides add column if not exists ends_at timestamptz;
alter table public.campaign_slides add column if not exists mobile_image_url text;
alter table public.campaign_slides add column if not exists link_kind text not null default 'action';
alter table public.campaign_slides add column if not exists link_id uuid;
alter table public.campaign_slides drop constraint if exists campaign_slides_link_kind_check;
alter table public.campaign_slides add constraint campaign_slides_link_kind_check check (link_kind in ('action','product','category'));

-- The website only sees scenes that are on and inside their dates (no dates = always).
drop view if exists public.public_campaign;
create view public.public_campaign as
select id, scene, tag, title, body, cta_label, cta_action, sort_order, image_url, mobile_image_url, link_kind, link_id
from public.campaign_slides
where active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
order by sort_order, created_at;
grant select on public.public_campaign to anon, authenticated;
