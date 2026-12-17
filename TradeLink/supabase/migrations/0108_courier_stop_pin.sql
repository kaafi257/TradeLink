-- 0108: for a courier order the drop-off point on the maps is the courier office, not the customer's pin.
-- The route stops (admin live map, driver trip card) were still created from the customer's location. ADDITIVE.

create or replace function public._courier_stop_point(p_delivery uuid, out p_lat double precision, out p_lng double precision, out p_label text)
language sql stable security definer set search_path = public as $$
  select cr.office_lat, cr.office_lng, left(coalesce(nullif(btrim(cr.name), ''), 'Courier') || ' office', 160)
  from public.deliveries d join public.orders o on o.id = d.order_id join public.couriers cr on cr.id = o.courier_id
  where d.id = p_delivery and o.delivery_mode = 'courier'
$$;
revoke all on function public._courier_stop_point(uuid) from public, anon, authenticated;

-- Any drop-off stop of a courier order takes the office pin and name.
create or replace function public._trg_stop_courier_office() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.kind = 'dropoff' then
    select * into r from public._courier_stop_point(new.delivery_id);
    if r.p_label is not null then new.lat := r.p_lat; new.lng := r.p_lng; new.label := r.p_label; end if;
  end if;
  return new;
end $$;
drop trigger if exists delivery_stops_courier_office on public.delivery_stops;
create trigger delivery_stops_courier_office before insert or update of kind, lat, lng, label on public.delivery_stops
  for each row execute function public._trg_stop_courier_office();

-- Existing open courier deliveries.
update public.delivery_stops s set lat = r.p_lat, lng = r.p_lng, label = r.p_label
from public.deliveries d, lateral public._courier_stop_point(d.id) r
where s.delivery_id = d.id and s.kind = 'dropoff' and d.status in ('pending', 'assigned', 'in_transit') and r.p_label is not null;

-- When a courier's office pin is added or moved, open stops follow.
create or replace function public._trg_courier_office_moved() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.office_lat is distinct from old.office_lat or new.office_lng is distinct from old.office_lng or new.name is distinct from old.name then
    update public.delivery_stops s set lat = new.office_lat, lng = new.office_lng, label = left(coalesce(nullif(btrim(new.name), ''), 'Courier') || ' office', 160)
    from public.deliveries d join public.orders o on o.id = d.order_id
    where s.delivery_id = d.id and s.kind = 'dropoff' and o.courier_id = new.id and o.delivery_mode = 'courier' and d.status in ('pending', 'assigned', 'in_transit');
  end if;
  return null;
end $$;
drop trigger if exists couriers_office_moved on public.couriers;
create trigger couriers_office_moved after update on public.couriers for each row execute function public._trg_courier_office_moved();
