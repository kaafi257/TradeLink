-- 0087b: Marketing & Promotion hub. Run AFTER 0087a has finished. ADDITIVE and re-runnable.
-- Gives the Marketing manager role its permissions, lets it read what campaigns need and edit contact/social links,
-- and adds the social media post calendar and social page tracker.

-- 1. Permissions (the owner can change them any time in Settings > Roles & access). Never overwrites existing rows.
insert into public.role_permissions (role, permission) values
  ('marketing', 'menu.on'),
  ('marketing', 'marketing.manage'),
  ('marketing', 'reviews.moderate')
on conflict do nothing;

-- 2. Read access campaigns need (products, categories, suppliers, new-quote count is not needed).
drop policy if exists "Marketing reads products" on public.products;
create policy "Marketing reads products" on public.products for select to authenticated
using (public.current_user_role() = 'marketing');
drop policy if exists "Marketing reads categories" on public.categories;
create policy "Marketing reads categories" on public.categories for select to authenticated
using (public.current_user_role() = 'marketing');
drop policy if exists "Marketing reads suppliers" on public.suppliers;
create policy "Marketing reads suppliers" on public.suppliers for select to authenticated
using (public.current_user_role() = 'marketing');

-- 3. Contact channels, message templates and social links (what the website footer and share buttons show).
drop policy if exists "Marketing reads contact settings" on public.contact_settings;
create policy "Marketing reads contact settings" on public.contact_settings for select to authenticated
using (public.current_user_role() = 'marketing');
drop policy if exists "Marketing updates contact settings" on public.contact_settings;
create policy "Marketing updates contact settings" on public.contact_settings for update to authenticated
using (public.current_user_role() = 'marketing') with check (public.current_user_role() = 'marketing');
drop policy if exists "Marketing reads contact templates" on public.contact_templates;
create policy "Marketing reads contact templates" on public.contact_templates for select to authenticated
using (public.current_user_role() = 'marketing');
drop policy if exists "Marketing updates contact templates" on public.contact_templates;
create policy "Marketing updates contact templates" on public.contact_templates for update to authenticated
using (public.current_user_role() = 'marketing') with check (public.current_user_role() = 'marketing');

-- 4. Social media post calendar.
create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  caption text not null default '' check (char_length(caption) <= 2200),
  networks text[] not null default '{}',
  scheduled_at timestamptz,
  status text not null default 'idea' check (status in ('idea', 'planned', 'posted', 'skipped')),
  image_url text check (image_url is null or char_length(image_url) <= 500),
  link text check (link is null or char_length(link) <= 500),
  promotion_id uuid references public.promotions(id) on delete set null,
  reach integer check (reach is null or reach >= 0),
  likes integer check (likes is null or likes >= 0),
  clicks integer check (clicks is null or clicks >= 0),
  posted_at timestamptz,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists social_posts_when_idx on public.social_posts (scheduled_at);
alter table public.social_posts enable row level security;
drop policy if exists "Marketing manages social posts" on public.social_posts;
create policy "Marketing manages social posts" on public.social_posts for all to authenticated
using (coalesce(public.has_permission('marketing.manage'), false)) with check (coalesce(public.has_permission('marketing.manage'), false));
grant select, insert, update, delete on public.social_posts to authenticated;

-- 5. Social pages: follower count and a note per network (links themselves stay in contact_settings.socials).
create table if not exists public.social_accounts (
  network text primary key check (network in ('facebook', 'instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'telegram', 'whatsapp')),
  followers integer check (followers is null or followers >= 0),
  note text not null default '' check (char_length(note) <= 300),
  updated_at timestamptz not null default now()
);
alter table public.social_accounts enable row level security;
drop policy if exists "Marketing manages social accounts" on public.social_accounts;
create policy "Marketing manages social accounts" on public.social_accounts for all to authenticated
using (coalesce(public.has_permission('marketing.manage'), false)) with check (coalesce(public.has_permission('marketing.manage'), false));
grant select, insert, update, delete on public.social_accounts to authenticated;
