-- 0089: Social media studio for the marketing team. Run AFTER 0087b and 0088. ADDITIVE and re-runnable.
-- Adds a team workflow to social posts (draft -> review -> approved -> scheduled -> posted), who is responsible, post type and
-- internal notes, plus a small function that lists the people a post can be given to.

alter table public.social_posts add column if not exists kind text not null default 'post';
alter table public.social_posts add column if not exists assignee uuid references public.profiles(id) on delete set null;
alter table public.social_posts add column if not exists notes text not null default '';
alter table public.social_posts add column if not exists updated_at timestamptz not null default now();
alter table public.social_posts add column if not exists updated_by uuid references public.profiles(id) on delete set null;

alter table public.social_posts drop constraint if exists social_posts_status_check;
alter table public.social_posts add constraint social_posts_status_check
  check (status in ('idea', 'drafting', 'review', 'approved', 'planned', 'posted', 'skipped'));
alter table public.social_posts drop constraint if exists social_posts_kind_check;
alter table public.social_posts add constraint social_posts_kind_check check (kind in ('post', 'video', 'story', 'ad', 'live'));
alter table public.social_posts drop constraint if exists social_posts_notes_check;
alter table public.social_posts add constraint social_posts_notes_check check (char_length(notes) <= 1000);

create or replace function public.social_posts_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists social_posts_touch on public.social_posts;
create trigger social_posts_touch before update on public.social_posts for each row execute function public.social_posts_touch();

-- People a post can be given to: active owner, manager, marketing and sales staff. Only people who run marketing can ask.
create or replace function public.marketing_team() returns table (id uuid, full_name text, role text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.role::text from public.profiles p
  where coalesce(public.has_permission('marketing.manage'), false)
    and p.active and p.role::text in ('owner', 'manager', 'marketing', 'sales')
  order by p.full_name
$$;
revoke all on function public.marketing_team() from public, anon;
grant execute on function public.marketing_team() to authenticated;

-- Team comments on a post (who said what, when).
create table if not exists public.social_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 600),
  author uuid default auth.uid() references public.profiles(id) on delete set null,
  author_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists social_comments_post_idx on public.social_comments (post_id, created_at);
alter table public.social_comments enable row level security;
drop policy if exists "Marketing reads comments" on public.social_comments;
create policy "Marketing reads comments" on public.social_comments for select to authenticated using (coalesce(public.has_permission('marketing.manage'), false));
drop policy if exists "Marketing adds comments" on public.social_comments;
create policy "Marketing adds comments" on public.social_comments for insert to authenticated with check (coalesce(public.has_permission('marketing.manage'), false) and author = auth.uid());
drop policy if exists "Authors delete own comments" on public.social_comments;
create policy "Authors delete own comments" on public.social_comments for delete to authenticated using (author = auth.uid() or public.current_user_role() = 'owner');
grant select, insert, delete on public.social_comments to authenticated;

-- Saved hashtag sets and caption templates the whole team can reuse.
create table if not exists public.social_snippets (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('hashtags', 'template')),
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 2200),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.social_snippets enable row level security;
drop policy if exists "Marketing manages snippets" on public.social_snippets;
create policy "Marketing manages snippets" on public.social_snippets for all to authenticated
using (coalesce(public.has_permission('marketing.manage'), false)) with check (coalesce(public.has_permission('marketing.manage'), false));
grant select, insert, update, delete on public.social_snippets to authenticated;

-- Tell the person when a post is handed to them or sent for review (uses the notification centre from 0086).
create or replace function public.social_posts_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.assignee is not null and new.assignee is distinct from auth.uid() and (tg_op = 'INSERT' or new.assignee is distinct from old.assignee) then
      perform public.notify(new.assignee, 'social_assigned', 'A post was given to you', left(new.title, 140), '/admin/marketing?view=social');
    end if;
    if new.status = 'review' and (tg_op = 'INSERT' or old.status is distinct from 'review') then
      perform public.notify_staff(array['marketing'], 'marketing.manage', 'social_review', 'A post needs your review', left(new.title, 140), '/admin/marketing?view=social');
    end if;
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists social_posts_notify on public.social_posts;
create trigger social_posts_notify after insert or update on public.social_posts for each row execute function public.social_posts_notify();
