-- Ashawa Online: per-industry and per-category size and colour lists. Run ONCE in the Supabase SQL Editor. Safe to re-run.
-- The product form suggests these when a category is chosen. Without a row here the form uses its built-in suggestions.

create table if not exists public.variant_presets (
  id uuid primary key default gen_random_uuid(),
  industry_id uuid references public.industries(id) on delete cascade,
  category_id uuid references public.categories(id) on delete cascade,
  size_label text not null default 'Size' check (char_length(btrim(size_label)) between 1 and 30),
  sizes jsonb not null default '[]'::jsonb check (jsonb_typeof(sizes) = 'array' and jsonb_array_length(sizes) <= 40),
  colors jsonb not null default '[]'::jsonb check (jsonb_typeof(colors) = 'array' and jsonb_array_length(colors) <= 40),
  use_sizes boolean not null default true,
  use_colors boolean not null default true,
  updated_at timestamptz not null default now(),
  check ((industry_id is not null)::int + (category_id is not null)::int = 1)
);
create unique index if not exists variant_presets_industry_u on public.variant_presets(industry_id) where industry_id is not null;
create unique index if not exists variant_presets_category_u on public.variant_presets(category_id) where category_id is not null;

alter table public.variant_presets enable row level security;
drop policy if exists "Staff read variant presets" on public.variant_presets;
create policy "Staff read variant presets" on public.variant_presets for select to authenticated
using (public.has_any_role(array['owner','manager','sales','inventory','delivery']::public.app_role[]));
drop policy if exists "Manage variant presets" on public.variant_presets;
create policy "Manage variant presets" on public.variant_presets for all to authenticated
using (public.has_permission('catalogue.manage')) with check (public.has_permission('catalogue.manage'));
grant select, insert, update, delete on public.variant_presets to authenticated;
