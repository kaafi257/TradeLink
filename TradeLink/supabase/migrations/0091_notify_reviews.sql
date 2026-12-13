-- A new customer rating or review waiting for approval tells the people who handle reviews:
-- the marketing role, anyone holding the reviews.moderate permission, owners and the super admin.
-- Safe to run twice. Never blocks the rating: errors are swallowed.
create or replace function public._notify_review_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.status = 'pending' then
      perform public.notify_staff(array['marketing'], 'reviews.moderate', 'review_new',
        'New ' || new.rating || '-star rating to approve',
        left(coalesce(nullif(new.comment, ''), 'No comment'), 140), '/admin/reviews');
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists product_reviews_notify_new on public.product_reviews;
create trigger product_reviews_notify_new after insert on public.product_reviews for each row execute function public._notify_review_new();
