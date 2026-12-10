-- TradeLink admin live map: city/area overlay and delivery replay. Additive and safe to re-run.
-- (1) ops_map_zones(): where each city and area is (from where its orders were delivered) and how busy it is.
-- (2) delivery_trail: one saved driver position every 30 s, ONLY while the driver has an open delivery, kept 5 days (about 1 MB per day for 10 drivers).
-- (3) ops_delivery_trail(delivery): the saved route, for the replay.

create or replace function public.ops_map_zones() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'kind', 'city', 'cityId', c.id, 'active', c.active,
      'lat', a.lat, 'lng', a.lng, 'radiusKm', least(20, greatest(1.5, coalesce(a.r, 1.5))),
      'open', a.open, 'waiting', a.waiting,
      'drivers', (select count(distinct dc.profile_id) from public.driver_cities dc join public.delivery_agents ag on ag.profile_id = dc.profile_id where dc.city_id = c.id and ag.status <> 'offline'),
      'areas', coalesce((
        select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name, 'lat', b.lat, 'lng', b.lng, 'radiusKm', least(10, greatest(0.8, coalesce(b.r, 0.8))), 'open', b.open, 'waiting', b.waiting))
        from public.city_zones z
        cross join lateral (
          select avg(ol.lat) as lat, avg(ol.lng) as lng,
                 max(public._km(ol.lat, ol.lng, (select avg(l2.lat) from public.order_locations l2 join public.orders o2 on o2.id = l2.order_id where o2.zone_id = z.id), (select avg(l3.lng) from public.order_locations l3 join public.orders o3 on o3.id = l3.order_id where o3.zone_id = z.id)))::double precision as r,
                 count(*) filter (where o.status in ('ready', 'dispatched')) as open,
                 count(*) filter (where o.status = 'ready' and not exists (select 1 from public.deliveries d where d.order_id = o.id and d.status <> 'failed')) as waiting
          from public.orders o join public.order_locations ol on ol.order_id = o.id
          where o.zone_id = z.id and o.created_at > now() - interval '120 days'
        ) b
        where z.city_id = c.id and z.active and b.lat is not null
      ), '[]'::jsonb)
    ) order by c.name)
    from public.cities c
    cross join lateral (
      select avg(ol.lat) as lat, avg(ol.lng) as lng,
             max(public._km(ol.lat, ol.lng, (select avg(l2.lat) from public.order_locations l2 join public.orders o2 on o2.id = l2.order_id where o2.city_id = c.id), (select avg(l3.lng) from public.order_locations l3 join public.orders o3 on o3.id = l3.order_id where o3.city_id = c.id)))::double precision as r,
             count(*) filter (where o.status in ('ready', 'dispatched')) as open,
             count(*) filter (where o.status = 'ready' and not exists (select 1 from public.deliveries d where d.order_id = o.id and d.status <> 'failed')) as waiting
      from public.orders o join public.order_locations ol on ol.order_id = o.id
      where o.city_id = c.id and o.created_at > now() - interval '120 days'
    ) a
    where c.active and a.lat is not null
  ), '[]'::jsonb);
end $$;
revoke all on function public.ops_map_zones() from public, anon;
grant execute on function public.ops_map_zones() to authenticated;

create table if not exists public.delivery_trail (
  id bigserial primary key,
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  at timestamptz not null default now()
);
create index if not exists delivery_trail_idx on public.delivery_trail (delivery_id, at);
alter table public.delivery_trail enable row level security;
revoke all on public.delivery_trail from anon, authenticated;

create or replace function public._trail_sample() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_d uuid;
begin
  select d.id into v_d from public.deliveries d join public.delivery_agents a on a.profile_id = d.assigned_to
   where a.id = new.agent_id and d.status in ('assigned', 'in_transit') order by d.created_at limit 1;
  if v_d is null then return new; end if;
  if exists (select 1 from public.delivery_trail t where t.delivery_id = v_d and t.at > now() - interval '30 seconds') then return new; end if;
  insert into public.delivery_trail (delivery_id, lat, lng) values (v_d, new.lat, new.lng);
  if random() < 0.01 then delete from public.delivery_trail where at < now() - interval '5 days'; end if;
  return new;
end $$;
drop trigger if exists delivery_live_location_trail on public.delivery_live_location;
create trigger delivery_live_location_trail after insert or update on public.delivery_live_location
  for each row execute function public._trail_sample();

create or replace function public.ops_delivery_trail(p_delivery uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ops_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_array(x.lat, x.lng, (extract(epoch from x.at) * 1000)::bigint) order by x.at)
    from (select lat, lng, at from public.delivery_trail where delivery_id = p_delivery order by at limit 3000) x), '[]'::jsonb);
end $$;
revoke all on function public.ops_delivery_trail(uuid) from public, anon;
grant execute on function public.ops_delivery_trail(uuid) to authenticated;
