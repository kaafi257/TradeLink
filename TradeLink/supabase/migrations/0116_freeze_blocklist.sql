-- 0116: emergency freezes and a contact blocklist for the super admin. ADDITIVE and safe to run twice. Run it yourself in the SQL editor.
--  * Freeze ORDERS: customers cannot place new orders (staff entering an order by hand still can).
--  * Freeze PAYOUTS: nobody can record a new supplier payout.
--  * Blocklist: a blocked phone number or email cannot place an order or send a quote request.
-- Everything is switched by a super admin only, needs a reason, and is written to the Activity Log. Nothing existing is edited; the checks are triggers.

create table if not exists public.platform_freezes (
  key text primary key check (key in ('orders','payouts')),
  active boolean not null default false,
  reason text check (char_length(reason) <= 300),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.platform_freezes(key) values ('orders'), ('payouts') on conflict (key) do nothing;
alter table public.platform_freezes enable row level security;
drop policy if exists "Super admin reads freezes" on public.platform_freezes;
create policy "Super admin reads freezes" on public.platform_freezes for select to authenticated using (public.is_super_admin());

create or replace function public.set_freeze(p_key text, p_active boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can use the freeze switches.' using errcode = '42501'; end if;
  if p_key not in ('orders','payouts') then raise exception 'Unknown switch.'; end if;
  if p_active and coalesce(btrim(p_reason), '') = '' then raise exception 'Write a reason for the freeze.'; end if;
  update public.platform_freezes set active = p_active, reason = case when p_active then btrim(p_reason) else null end, updated_by = auth.uid(), updated_at = now() where key = p_key;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), case when p_active then 'freeze_on' else 'freeze_off' end, 'settings',
          (case when p_active then 'Froze ' else 'Unfroze ' end) || p_key || case when p_active then ': ' || btrim(p_reason) else '' end, jsonb_build_object('key', p_key, 'active', p_active));
end $$;
revoke all on function public.set_freeze(text, boolean, text) from public, anon;
grant execute on function public.set_freeze(text, boolean, text) to authenticated;

create or replace function public._freeze_orders() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.platform_freezes where key = 'orders' and active) and not coalesce(public.is_tl_staff(), false) then
    raise exception 'Ordering is paused for a short while. Please try again later.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists orders_freeze on public.orders;
create trigger orders_freeze before insert on public.orders for each row execute function public._freeze_orders();

create or replace function public._freeze_payouts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.platform_freezes where key = 'payouts' and active) then
    raise exception 'Payouts are frozen by a super admin.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists supplier_payouts_freeze on public.supplier_payouts;
create trigger supplier_payouts_freeze before insert on public.supplier_payouts for each row execute function public._freeze_payouts();

-- Blocklist
create table if not exists public.contact_blocklist (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('phone','email')),
  value text not null,
  reason text check (char_length(reason) <= 300),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (kind, value)
);
alter table public.contact_blocklist enable row level security;
drop policy if exists "Super admin reads blocklist" on public.contact_blocklist;
create policy "Super admin reads blocklist" on public.contact_blocklist for select to authenticated using (public.is_super_admin());

-- Phones are compared by their last 9 digits, so 0911..., +251911... and 251911... are the same number.
create or replace function public._norm_phone(t text) returns text language sql immutable as $$ select right(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 9) $$;

create or replace function public.block_contact(p_kind text, p_value text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can edit the blocklist.' using errcode = '42501'; end if;
  if p_kind not in ('phone','email') then raise exception 'Choose phone or email.'; end if;
  v := case when p_kind = 'phone' then public._norm_phone(p_value) else lower(btrim(coalesce(p_value, ''))) end;
  if p_kind = 'phone' and char_length(v) < 7 then raise exception 'That phone number looks too short.'; end if;
  if p_kind = 'email' and v !~ '^[^@\s]+@[^@\s]+$' then raise exception 'That email address is not valid.'; end if;
  insert into public.contact_blocklist(kind, value, reason, created_by) values (p_kind, v, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid()) on conflict (kind, value) do nothing;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'blocklist_add', 'settings', 'Blocked a ' || p_kind || ' from ordering and quotes', jsonb_build_object('kind', p_kind));
end $$;
revoke all on function public.block_contact(text, text, text) from public, anon;
grant execute on function public.block_contact(text, text, text) to authenticated;

create or replace function public.unblock_contact(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can edit the blocklist.' using errcode = '42501'; end if;
  delete from public.contact_blocklist where id = p_id;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'blocklist_remove', 'settings', 'Removed a contact from the blocklist', '{}'::jsonb);
end $$;
revoke all on function public.unblock_contact(uuid) from public, anon;
grant execute on function public.unblock_contact(uuid) to authenticated;

create or replace function public._enforce_blocklist() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.contact_blocklist b where (b.kind = 'phone' and b.value = public._norm_phone(new.phone)) or (b.kind = 'email' and new.email is not null and b.value = lower(btrim(new.email)))) then
    raise exception 'We cannot take this request. Please contact us by phone.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists orders_blocklist on public.orders;
create trigger orders_blocklist before insert on public.orders for each row execute function public._enforce_blocklist();
drop trigger if exists quotations_blocklist on public.quotations;
create trigger quotations_blocklist before insert on public.quotations for each row execute function public._enforce_blocklist();
