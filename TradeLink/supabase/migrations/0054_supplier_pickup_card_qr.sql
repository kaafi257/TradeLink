-- 0054: supplier pickup card with a QR code the driver scans.
-- A delivery only exists once its payment passed the gate (0052), so a delivery that is assigned to a driver means: payment approved + driver assigned.
-- The supplier then sees a full card for its own part of the order (item, size, quantity, price, total) with a QR code.
-- The driver scans that QR in the driver app: the server checks the code, that the delivery is theirs and accepted, and marks it picked up.
-- Additive: one new table, one new function, one new driver function, and supplier_pickups() now also returns the card data.
-- Run this in the Supabase SQL editor. Nothing else changes.

create table if not exists public.delivery_pickup_codes (
  delivery_id uuid primary key references public.deliveries(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);
alter table public.delivery_pickup_codes enable row level security;
revoke all on public.delivery_pickup_codes from anon, authenticated, public;

-- 8 characters, no look-alike letters (no 0 O 1 I L).
create or replace function public._pickup_code() returns text
language plpgsql volatile as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; r text := ''; b bytea := decode(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16), 'hex'); i int;
begin
  for i in 0..7 loop r := r || substr(a, (get_byte(b, i) % 31) + 1, 1); end loop;
  return r;
end $$;
revoke all on function public._pickup_code() from public, anon, authenticated;

-- Every delivery gets its code the moment it is created, and the ones already open get one now.
create or replace function public._delivery_code_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.delivery_pickup_codes (delivery_id, code) values (new.id, public._pickup_code()) on conflict (delivery_id) do nothing;
  return new;
end $$;
revoke all on function public._delivery_code_trg() from public, anon, authenticated;
drop trigger if exists deliveries_pickup_code on public.deliveries;
create trigger deliveries_pickup_code after insert on public.deliveries for each row execute function public._delivery_code_trg();
insert into public.delivery_pickup_codes (delivery_id, code) select d.id, public._pickup_code() from public.deliveries d where d.status in ('pending', 'assigned', 'in_transit') on conflict (delivery_id) do nothing;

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
      'lines', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'size', x.package_size, 'qty', oi.quantity, 'unit', oi.unit, 'price', oi.unit_price, 'total', oi.line_total) order by oi.id)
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

-- Driver: scan the supplier's QR (or type the 8 characters under it). Marks the delivery picked up.
create or replace function public.driver_scan_pickup(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_code text := regexp_replace(upper(btrim(coalesce(p_code, ''))), '^TL:', ''); v_d public.deliveries%rowtype; v_no text; v_acc timestamptz; r record;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  select d.* into v_d from public.deliveries d join public.delivery_pickup_codes c on c.delivery_id = d.id where c.code = v_code;
  if v_d.id is null then return jsonb_build_object('ok', false, 'message', 'This code is not recognised.'); end if;
  if v_d.assigned_to is distinct from auth.uid() then return jsonb_build_object('ok', false, 'message', 'This order is assigned to another driver.'); end if;
  if v_d.status <> 'assigned' then return jsonb_build_object('ok', false, 'message', 'This order is not waiting for pickup.'); end if;
  v_acc := (select accepted_at from public.delivery_progress where delivery_id = v_d.id);
  if v_acc is null then return jsonb_build_object('ok', false, 'message', 'Accept the delivery first, then scan.'); end if;
  update public.delivery_progress set picked_up_at = coalesce(picked_up_at, now()), updated_at = now() where delivery_id = v_d.id;
  v_no := (select order_number from public.orders where id = v_d.order_id);
  for r in select distinct s.profile_id from public.order_items oi join public.products x on x.id = oi.product_id join public.suppliers s on s.id = x.supplier_id where oi.order_id = v_d.order_id and s.profile_id is not null loop
    perform public.notify(r.profile_id, 'delivery_picked_up', 'Driver picked up order ' || coalesce(v_no, ''), null, '/supplier');
  end loop;
  return jsonb_build_object('ok', true, 'ref', v_no, 'delivery', v_d.id);
end $$;

do $$
declare f text;
begin
  foreach f in array array['supplier_pickups()', 'driver_scan_pickup(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
