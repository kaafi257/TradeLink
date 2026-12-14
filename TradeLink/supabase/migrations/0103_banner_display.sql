-- TradeLink: each homepage promotion panel gets its own picture size and fit. Additive and safe to run more than once.
-- banner_key is "scene-<id>" for a homepage banner scene (campaign_slides) or "promo-<id>" for a promotion with a picture.
create table if not exists public.banner_display (
  banner_key text primary key,
  size text not null default 'medium' check (size in ('small','medium','large')),
  fit text not null default 'whole' check (fit in ('whole','fill')),
  updated_at timestamptz not null default now()
);
alter table public.banner_display enable row level security;
drop policy if exists banner_display_read on public.banner_display;
create policy banner_display_read on public.banner_display for select to anon, authenticated using (true);
drop policy if exists banner_display_write on public.banner_display;
create policy banner_display_write on public.banner_display for all to authenticated
  using (coalesce(public.has_permission('marketing.manage'), false)) with check (coalesce(public.has_permission('marketing.manage'), false));
grant select on public.banner_display to anon, authenticated;
grant insert, update, delete on public.banner_display to authenticated;
