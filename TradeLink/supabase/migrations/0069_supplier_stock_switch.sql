-- Supplier products no longer count warehouse stock. The supplier's "In stock" switch IS the stock:
-- in stock = plenty (orders and the storefront treat it as available), out of stock = zero.
create or replace function public.sync_supplier_listing(p_id uuid, p_activate boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare sp public.supplier_products; s public.suppliers; v_live boolean; v_cat text; v_img text; v_stock numeric; l uuid;
begin
  select * into sp from public.supplier_products where id = p_id;
  if not found then return; end if;
  select * into s from public.suppliers where id = sp.supplier_id;
  v_live := sp.status = 'approved' and sp.active and s.status = 'approved' and s.active;
  select id into l from public.products where supplier_product_id = p_id;
  if l is null and not v_live then return; end if;

  perform set_config('app.listing_sync', 'on', true);
  perform set_config('app.stock_rpc', 'on', true);
  select name into v_cat from public.categories where id = sp.category_id;
  v_cat := coalesce(v_cat, 'Uncategorized');
  v_img := case when cardinality(sp.image_paths) > 0 then 'storage:supplier-products/' || sp.image_paths[1] end;
  v_stock := case when sp.active then 1000000 else 0 end;

  if l is null then
    insert into public.products (name, category, category_id, description, image_url, unit, wholesale_price, min_order_quantity,
                                 stock_quantity, reorder_level, active, audience, retail_price, brand, supplier_id, supplier_product_id)
    values (sp.name, v_cat, sp.category_id, sp.description, v_img, sp.unit, sp.price, sp.min_order_qty,
            v_stock, 0, true, 'b2b', 0, sp.brand, sp.supplier_id, sp.id)
    returning id into l;
  else
    update public.products set name = sp.name, category = v_cat, category_id = sp.category_id, description = sp.description, image_url = v_img,
           unit = sp.unit, wholesale_price = sp.price, min_order_quantity = sp.min_order_qty, reorder_level = 0, brand = sp.brand,
           stock_quantity = v_stock,
           active = case when not v_live then false when p_activate then true else active end
     where id = l;
  end if;

  delete from public.product_images where product_id = l and url like 'storage:%';
  insert into public.product_images (product_id, url, sort_order)
  select l, 'storage:supplier-products/' || path, 100 + ord::int
  from unnest(sp.image_paths) with ordinality as t(path, ord) where ord > 1;
end $$;
revoke execute on function public.sync_supplier_listing(uuid, boolean) from public, anon, authenticated;

-- Warehouse counts must not override the switch any more.
create or replace function public.supplier_stock_mirror() returns trigger language plpgsql security definer set search_path = public as $$
begin return null; end $$;

-- Apply to every listed supplier product now.
do $$ declare r record; begin
  for r in select id from public.supplier_products loop perform public.sync_supplier_listing(r.id, false); end loop;
end $$;
