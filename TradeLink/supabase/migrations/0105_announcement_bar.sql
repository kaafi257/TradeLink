-- TradeLink: the top announcement bar can scroll like a ticker, switched on or off in Marketing & Promotion. Safe to run more than once.
create table if not exists public.announcement_bar (
  id integer primary key default 1 check (id = 1),
  moving boolean not null default false,
  speed text not null default 'normal' check (speed in ('slow','normal','fast')),
  updated_at timestamptz not null default now()
);
insert into public.announcement_bar (id) values (1) on conflict (id) do nothing;
alter table public.announcement_bar enable row level security;
drop policy if exists announcement_bar_read on public.announcement_bar;
create policy announcement_bar_read on public.announcement_bar for select to anon, authenticated using (true);
drop policy if exists announcement_bar_write on public.announcement_bar;
create policy announcement_bar_write on public.announcement_bar for all to authenticated
  using (coalesce(public.has_permission('marketing.manage'), false)) with check (coalesce(public.has_permission('marketing.manage'), false));
grant select on public.announcement_bar to anon, authenticated;
grant insert, update on public.announcement_bar to authenticated;
