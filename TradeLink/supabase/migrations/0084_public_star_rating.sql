-- Customers can give a product 1-5 stars from the website.
-- A rating from the public site is saved as 'pending'; staff publish it in Admin > Reviews.
-- One rating per device per product (a second tap changes it and sends it back for approval).

alter table public.product_reviews add column if not exists device text;
create unique index if not exists product_reviews_one_per_device
  on public.product_reviews(product_id, device) where device is not null;

create or replace function public.rate_product(p_product uuid, p_rating int, p_name text, p_comment text, p_device text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text := coalesce(nullif(btrim(p_name), ''), 'Customer');
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Choose 1 to 5 stars.'; end if;
  if p_device is null or char_length(p_device) not between 8 and 64 then raise exception 'Could not save your rating. Please refresh and try again.'; end if;
  if char_length(v_name) < 2 then v_name := 'Customer'; end if;
  if not exists (select 1 from public.public_products pp where pp.id = p_product) then raise exception 'Product not found.'; end if;
  insert into public.product_reviews (product_id, customer_name, rating, comment, status, device)
  values (p_product, left(v_name, 80), p_rating, left(nullif(btrim(p_comment), ''), 1000), 'pending', p_device)
  on conflict (product_id, device) where device is not null
  do update set rating = excluded.rating, comment = excluded.comment, customer_name = excluded.customer_name, status = 'pending', reply = null;
end $$;
revoke execute on function public.rate_product(uuid, int, text, text, text) from public;
grant execute on function public.rate_product(uuid, int, text, text, text) to anon, authenticated;
