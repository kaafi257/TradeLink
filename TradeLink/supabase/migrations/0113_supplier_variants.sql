-- 0113: suppliers choose sizes and colours for their products; they follow the product into the shop.
-- Safe to run more than once.
alter table public.supplier_products add column if not exists options jsonb not null default '{}'::jsonb;

-- Copies a supplier product's sizes and colours onto its shop listing (replacing what the listing had).
create or replace function public.copy_supplier_options(p_sp uuid, p_product uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o jsonb; x jsonb; i int := 0;
begin
  select coalesce(options, '{}'::jsonb) into o from public.supplier_products where id = p_sp;
  if o is null then return; end if;
  delete from public.product_options where product_id = p_product;
  if jsonb_typeof(o->'sizes') = 'array' then
    for x in select * from jsonb_array_elements(o->'sizes') loop
      i := i + 1;
      if jsonb_typeof(x) = 'string' and char_length(btrim(x #>> '{}')) between 1 and 30 then
        insert into public.product_options (product_id, kind, label, color_hex, sort_order)
        values (p_product, 'size', btrim(x #>> '{}'), null, i * 10) on conflict do nothing;
      end if;
    end loop;
  end if;
  if jsonb_typeof(o->'colors') = 'array' then
    for x in select * from jsonb_array_elements(o->'colors') loop
      i := i + 1;
      if jsonb_typeof(x) = 'object' and char_length(btrim(coalesce(x->>'label', ''))) between 1 and 30 then
        insert into public.product_options (product_id, kind, label, color_hex, sort_order)
        values (p_product, 'color', btrim(x->>'label'), case when (x->>'hex') ~* '^#[0-9a-f]{6}$' then x->>'hex' else '#111111' end, i * 10) on conflict do nothing;
      end if;
    end loop;
  end if;
end $$;
revoke execute on function public.copy_supplier_options(uuid, uuid) from public, anon, authenticated;

-- When the supplier changes the options of a product that is already listed.
create or replace function public.supplier_options_changed() returns trigger language plpgsql security definer set search_path = public as $$
declare l uuid;
begin
  if tg_op = 'INSERT' or new.options is distinct from old.options then
    select id into l from public.products where supplier_product_id = new.id;
    if l is not null then perform public.copy_supplier_options(new.id, l); end if;
  end if;
  return new;
end $$;
revoke execute on function public.supplier_options_changed() from public, anon, authenticated;
drop trigger if exists supplier_products_options_sync on public.supplier_products;
create trigger supplier_products_options_sync after insert or update on public.supplier_products for each row execute function public.supplier_options_changed();

-- When the listing is created at approval.
create or replace function public.listing_gets_supplier_options() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.supplier_product_id is not null then perform public.copy_supplier_options(new.supplier_product_id, new.id); end if;
  return new;
end $$;
revoke execute on function public.listing_gets_supplier_options() from public, anon, authenticated;
drop trigger if exists products_supplier_options on public.products;
create trigger products_supplier_options after insert on public.products for each row execute function public.listing_gets_supplier_options();

-- Suppliers may read the owner's size and colour lists so their form suggests the same choices as the owner's.
drop policy if exists "Suppliers read variant presets" on public.variant_presets;
create policy "Suppliers read variant presets" on public.variant_presets for select to authenticated
using (public.my_supplier_id() is not null);
