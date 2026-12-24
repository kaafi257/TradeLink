-- 0115: platform default commission and sign-in history for the super admin. ADDITIVE and safe to run twice. Run it yourself in the SQL editor.
--  1. A default commission rate. New suppliers that arrive with no rate (0) get it. Existing suppliers and past sales are NOT changed
--     unless the super admin presses "Apply to suppliers with no rate", and even then only future sales use it (each sale keeps the rate it was made at).
--  2. login_activity(): last sign-in per account, for the super admin only.

create table if not exists public.platform_commission (
  id boolean primary key default true check (id),
  rate numeric(5,2) not null default 0 check (rate between 0 and 100),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.platform_commission(id, rate) values (true, 0) on conflict (id) do nothing;
alter table public.platform_commission enable row level security;
drop policy if exists "Super admin reads default commission" on public.platform_commission;
create policy "Super admin reads default commission" on public.platform_commission for select to authenticated using (public.is_super_admin());

create or replace function public.set_default_commission(p_rate numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can change the default commission.' using errcode = '42501'; end if;
  if p_rate is null or p_rate < 0 or p_rate > 100 then raise exception 'The rate must be between 0 and 100.'; end if;
  update public.platform_commission set rate = round(p_rate, 2), updated_by = auth.uid(), updated_at = now() where id;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'default_commission', 'settings', 'Set the default commission to ' || round(p_rate, 2) || '%', jsonb_build_object('rate', round(p_rate, 2)));
end $$;
revoke all on function public.set_default_commission(numeric) from public, anon;
grant execute on function public.set_default_commission(numeric) to authenticated;

create or replace function public.apply_default_commission() returns integer
language plpgsql security definer set search_path = public as $$
declare v_rate numeric; v_n integer;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can do this.' using errcode = '42501'; end if;
  select rate into v_rate from public.platform_commission where id;
  if coalesce(v_rate, 0) <= 0 then raise exception 'Set a default rate above 0 first.'; end if;
  update public.suppliers set fee_rate = v_rate where coalesce(fee_rate, 0) = 0;
  get diagnostics v_n = row_count;
  insert into public.activity_logs(actor_id, actor_name, action, entity_type, description, metadata)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), 'default_commission_apply', 'settings', 'Applied the default commission (' || v_rate || '%) to ' || v_n || ' suppliers with no rate', jsonb_build_object('rate', v_rate, 'count', v_n));
  return v_n;
end $$;
revoke all on function public.apply_default_commission() from public, anon;
grant execute on function public.apply_default_commission() to authenticated;

create or replace function public._default_commission_on_new_supplier() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_rate numeric;
begin
  if coalesce(new.fee_rate, 0) = 0 then
    select rate into v_rate from public.platform_commission where id;
    if coalesce(v_rate, 0) > 0 then new.fee_rate := v_rate; end if;
  end if;
  return new;
end $$;
drop trigger if exists suppliers_default_commission on public.suppliers;
create trigger suppliers_default_commission before insert on public.suppliers for each row execute function public._default_commission_on_new_supplier();

create or replace function public.login_activity() returns table (id uuid, full_name text, email text, role text, active boolean, last_sign_in_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can see sign-in history.' using errcode = '42501'; end if;
  return query select p.id, p.full_name, p.email, p.role::text, p.active, u.last_sign_in_at, p.created_at
    from public.profiles p left join auth.users u on u.id = p.id order by u.last_sign_in_at desc nulls last limit 200;
end $$;
revoke all on function public.login_activity() from public, anon;
grant execute on function public.login_activity() to authenticated;
