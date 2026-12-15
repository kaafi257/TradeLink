-- TradeLink: more control per homepage promotion panel: hide it, put it in order, or give it an exact height. Run after 0103. Safe to run more than once.
alter table public.banner_display add column if not exists hidden boolean not null default false;
alter table public.banner_display add column if not exists sort integer not null default 0;
alter table public.banner_display add column if not exists height integer check (height is null or height between 100 and 600);
alter table public.banner_display drop constraint if exists banner_display_size_check;
alter table public.banner_display add constraint banner_display_size_check check (size in ('small','medium','large','custom'));
