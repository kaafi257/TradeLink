-- 0105: cities with no courier company can be served by a bus or transport company. Same flow as a courier (customer chooses the company, one flat fee,
-- our driver takes the goods to the company's station); only the wording differs. ADDITIVE.
alter table public.couriers add column if not exists kind text not null default 'courier' check (kind in ('courier', 'bus'));

create or replace function public.public_cities() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'mode', c.delivery_mode, 'courierFee', c.courier_fee, 'courierNote', c.courier_note,
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name) order by z.name) from public.city_zones z where z.city_id = c.id and z.active), '[]'::jsonb),
    'couriers', case when c.delivery_mode = 'courier' then coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'phone', k.phone, 'note', k.note, 'kind', k.kind) order by k.kind, k.name)
        from public.couriers k where k.active and (cardinality(k.city_ids) = 0 or c.id = any (k.city_ids))), '[]'::jsonb) else '[]'::jsonb end
  ) order by c.name), '[]'::jsonb)
  from public.cities c where c.active
$$;

create or replace function public.ops_couriers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'note', c.note, 'active', c.active, 'cityIds', to_jsonb(c.city_ids),
    'office', c.office_address, 'officeLat', c.office_lat, 'officeLng', c.office_lng, 'kind', c.kind) order by c.active desc, c.name) from public.couriers c), '[]'::jsonb);
end $$;

drop function if exists public.ops_courier_save(uuid, text, text, text, boolean, uuid[], text, double precision, double precision);
create or replace function public.ops_courier_save(p_id uuid, p_name text, p_phone text, p_note text, p_active boolean default true, p_cities uuid[] default null,
  p_office text default null, p_office_lat double precision default null, p_office_lng double precision default null, p_kind text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_cities uuid[] := coalesce(p_cities, '{}');
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Only the owner or a manager can change this.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the courier company name.'; end if;
  if (p_office_lat is not null and (p_office_lat < -90 or p_office_lat > 90)) or (p_office_lng is not null and (p_office_lng < -180 or p_office_lng > 180)) then raise exception 'That map position is not valid.'; end if;
  if v_id is null then
    insert into public.couriers (name, phone, note, active, city_ids, office_address, office_lat, office_lng, kind)
    values (btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_active, true), v_cities, nullif(btrim(coalesce(p_office, '')), ''), p_office_lat, p_office_lng, case when p_kind = 'bus' then 'bus' else 'courier' end) returning id into v_id;
  else
    update public.couriers set name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''), active = coalesce(p_active, true),
      city_ids = case when p_cities is null then city_ids else v_cities end,
      office_address = case when p_office is null then office_address else nullif(btrim(p_office), '') end,
      office_lat = case when p_office is null then office_lat else p_office_lat end,
      office_lng = case when p_office is null then office_lng else p_office_lng end,
      kind = case when p_kind is null then kind when p_kind = 'bus' then 'bus' else 'courier' end
    where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.order_courier(p_number text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_o public.orders%rowtype; v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  select * into v_o from public.orders where order_number = upper(btrim(coalesce(p_number, ''))) and channel = 'checkout';
  if not found or char_length(v_phone) < 6 or right(v_o.phone, 9) <> right(v_phone, 9) or v_o.delivery_mode <> 'courier' then return null; end if;
  return jsonb_build_object('status', v_o.courier_status, 'tracking', v_o.courier_tracking,
    'courier', (select cr.name from public.couriers cr where cr.id = v_o.courier_id), 'courierPhone', (select cr.phone from public.couriers cr where cr.id = v_o.courier_id),
    'kind', (select cr.kind from public.couriers cr where cr.id = v_o.courier_id));
end $$;

revoke all on function public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean, uuid[], text, double precision, double precision, text) from public, anon;
grant execute on function public.ops_couriers(), public.ops_courier_save(uuid, text, text, text, boolean, uuid[], text, double precision, double precision, text) to authenticated;
grant execute on function public.public_cities(), public.order_courier(text, text) to anon, authenticated;
