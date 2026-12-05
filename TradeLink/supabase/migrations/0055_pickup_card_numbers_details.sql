-- 0055: pickup card is numbers-only and carries full product details. Needs 0054_supplier_pickup_card_qr.sql run first.
-- The supplier no longer has to press "ready": the card is simply there once the driver is assigned.
-- 1) The pickup code is now 8 digits (easy to read out and type). Codes already created are replaced.
-- 2) supplier_pickups() also returns each product's picture, code (SKU), brand, category and a short description.
-- Run this in the Supabase SQL editor. Nothing else changes.

create or replace function public._pickup_code() returns text
language plpgsql volatile as $$
declare r text := ''; b bytea := decode(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16), 'hex'); i int;
begin
  for i in 0..7 loop r := r || ((get_byte(b, i) % 10))::text; end loop;
  return r;
end $$;
revoke all on function public._pickup_code() from public, anon, authenticated;

-- Only open deliveries still need a code, so only those are renumbered.
update public.delivery_pickup_codes c set code = public._pickup_code()
 where code !~ '^[0-9]{8}$';

-- Supplier: deliveries waiting for my goods, with the full card data. Never the customer's name, phone or address.
create or replace function public.supplier_pickups() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_sup uuid := public.my_supplier_id();
begin
  if auth.uid() is null or v_sup is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  -- one code per delivery, created the first time the supplier opens it
  insert into public.delivery_pickup_codes (delivery_id, code)
  select d.id, public._pickup_code()
    from public.deliveries d
    left join public.delivery_progress pr on pr.delivery_id = d.id
   where d.status in ('pending', 'assigned', 'in_transit') and pr.picked_up_at is null and d.assigned_to is not null
     and exists (select 1 from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup)
  on conflict (delivery_id) do nothing;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'ref', o.order_number, 'status', d.status, 'createdAt', d.created_at,
      'driver', (select coalesce(nullif(btrim(p.full_name), ''), 'A driver') from public.profiles p where p.id = d.assigned_to),
      'readyAt', pr.ready_at, 'readyNote', pr.ready_note,
      'code', c.code,
      'shop', (select s.name from public.suppliers s where s.id = v_sup),
      'items', coalesce((select string_agg(oi.quantity || ' ' || oi.unit || ' ' || oi.product_name, ', ' order by oi.id)
                         from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup), ''),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'size', x.package_size, 'qty', oi.quantity, 'unit', oi.unit, 'price', oi.unit_price, 'total', oi.line_total, 'image', x.image_url, 'sku', x.sku, 'brand', x.brand, 'category', x.category, 'about', left(x.description, 160)) order by oi.id)
                         from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup), '[]'::jsonb),
      'total', coalesce((select sum(oi.line_total) from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup), 0))
      order by (pr.ready_at is not null), d.created_at)
    from public.deliveries d
    join public.orders o on o.id = d.order_id
    left join public.delivery_progress pr on pr.delivery_id = d.id
    left join public.delivery_pickup_codes c on c.delivery_id = d.id
    where d.status in ('pending', 'assigned', 'in_transit') and pr.picked_up_at is null
      and exists (select 1 from public.order_items oi join public.products x on x.id = oi.product_id where oi.order_id = d.order_id and x.supplier_id = v_sup)
  ), '[]'::jsonb);
end $$;

