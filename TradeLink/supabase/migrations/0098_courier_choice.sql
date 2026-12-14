-- Courier delivery, part 2: the customer chooses one of the courier companies that serve their city.
-- A courier with no cities selected serves every courier city. ADDITIVE and re-runnable. Needs 0097.

alter table public.couriers add column if not exists city_ids uuid[] not null default '{}';

-- The checkout list of cities now carries the couriers that serve each city.
create or replace function public.public_cities() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'mode', c.delivery_mode, 'courierFee', c.courier_fee, 'courierNote', c.courier_note,
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name) order by z.name) from public.city_zones z where z.city_id = c.id and z.active), '[]'::jsonb),
    'couriers', case when c.delivery_mode = 'courier' then coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'phone', k.phone, 'note', k.note) order by k.name)
        from public.couriers k where k.active and (cardinality(k.city_ids) = 0 or c.id = any (k.city_ids))), '[]'::jsonb) else '[]'::jsonb end
  ) order by c.name), '[]'::jsonb)
  from public.cities c where c.active
$$;

create or replace function public.ops_couriers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'note', c.note, 'active', c.active, 'cityIds', to_jsonb(c.city_ids)) order by c.active desc, c.name) from public.couriers c), '[]'::jsonb);
end $$;

drop function if exists public.ops_courier_save(uuid, text, text, text, boolean);
create or replace function public.ops_courier_save(p_id uuid, p_name text, p_phone text, p_note text, p_active boolean default true, p_cities uuid[] default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_cities uuid[] := coalesce(p_cities, '{}');
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Only the owner or a manager can change this.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the courier company name.'; end if;
  if v_id is null then
    insert into public.couriers (name, phone, note, active, city_ids) values (btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_active, true), v_cities) returning id into v_id;
  else
    update public.couriers set name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''), active = coalesce(p_active, true),
      city_ids = case when p_cities is null then city_ids else v_cities end where id = v_id;
  end if;
  return v_id;
end $$;

-- The customer's choice, saved right after the order is placed (order number + phone, like set_order_city). Staff can still change it when they hand the order over.
create or replace function public.set_order_courier(p_number text, p_phone text, p_courier uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  select * into v_o from public.orders where order_number = upper(btrim(coalesce(p_number, ''))) and channel = 'checkout';
  if not found or char_length(v_phone) < 6 or right(v_o.phone, 9) <> right(v_phone, 9) then raise exception 'We could not find an order with those details.'; end if;
  if v_o.delivery_mode <> 'courier' or v_o.courier_status is distinct from 'to_hand_over' then return; end if;
  if not exists (select 1 from public.couriers k where k.id = p_courier and k.active and (cardinality(k.city_ids) = 0 or v_o.city_id = any (k.city_ids))) then raise exception 'That courier is not available for your city.'; end if;
  update public.orders set courier_id = p_courier where id = v_o.id;
end $$;

revoke all on function public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean, uuid[]) from public, anon;
grant execute on function public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean, uuid[]) to authenticated;
revoke all on function public.set_order_courier(text, text, uuid) from public;
grant execute on function public.set_order_courier(text, text, uuid) to anon, authenticated;
