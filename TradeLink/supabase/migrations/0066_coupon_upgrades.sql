-- 0066: coupon upgrades. A coupon can now allow several uses per customer and be limited to new or returning customers.
-- Safe to run more than once. Existing coupons keep working exactly as before (one use per phone, everyone).
alter table public.coupons
  add column if not exists per_customer int not null default 1,
  add column if not exists audience text not null default 'all';
alter table public.coupons drop constraint if exists coupons_reach_check;
alter table public.coupons add constraint coupons_reach_check check (per_customer between 1 and 100 and audience in ('all','new','returning'));

create or replace function public.save_coupon(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_sup uuid := public.my_supplier_id(); v_staff boolean := coalesce(public.has_permission('marketing.manage'), false);
  v_id uuid := nullif(p->>'id', '')::uuid; old public.coupons%rowtype;
  v_code text := upper(btrim(coalesce(p->>'code', ''))); v_name text := nullif(btrim(coalesce(p->>'name', '')), '');
  v_type text := coalesce(nullif(p->>'discount_type', ''), 'percent');
  v_pct numeric := nullif(p->>'percent', '')::numeric; v_amt numeric := nullif(p->>'amount', '')::numeric;
  v_min numeric := nullif(p->>'min_order', '')::numeric; v_cap numeric := nullif(p->>'max_discount', '')::numeric; v_uses int := nullif(p->>'max_uses', '')::int;
  v_per int := coalesce(nullif(p->>'per_customer', '')::int, 1); v_aud text := coalesce(nullif(p->>'audience', ''), 'all');
  v_starts timestamptz := nullif(p->>'starts_at', '')::timestamptz; v_ends timestamptz := nullif(p->>'ends_at', '')::timestamptz;
  v_owner text;
begin
  if auth.uid() is null or (v_sup is null and not v_staff) then raise exception 'You do not have permission to manage coupons.'; end if;
  v_owner := case when v_sup is not null then 'supplier' else 'store' end;
  if v_code !~ '^[A-Z0-9_-]{4,20}$' then raise exception 'A code is 4 to 20 letters, numbers, - or _.'; end if;
  if char_length(coalesce(v_name, '')) > 80 then raise exception 'The note is 80 characters at most.'; end if;
  if v_type not in ('percent','fixed') then raise exception 'Choose percentage or fixed amount.'; end if;
  if v_type = 'percent' then
    if v_pct is null or v_pct < 1 or v_pct > 90 then raise exception 'The discount must be between 1 and 90 percent.'; end if; v_amt := null;
  else
    if v_amt is null or v_amt <= 0 or v_amt > 100000000 then raise exception 'Enter the amount taken off the order.'; end if; v_pct := null;
  end if;
  if v_min is not null and (v_min <= 0 or v_min > 1000000000) then raise exception 'The minimum order must be more than zero.'; end if;
  if v_cap is not null and (v_cap <= 0 or v_cap > 1000000000) then raise exception 'The maximum discount must be more than zero.'; end if;
  if v_uses is not null and v_uses <= 0 then raise exception 'The usage limit must be at least 1.'; end if;
  if v_per < 1 or v_per > 100 then raise exception 'Uses per customer must be between 1 and 100.'; end if;
  if v_aud not in ('all','new','returning') then raise exception 'Choose who the coupon is for.'; end if;
  if v_ends is not null and v_ends <= now() then raise exception 'The end must be in the future.'; end if;
  if v_ends is not null and v_starts is not null and v_ends <= v_starts then raise exception 'The end must be after the start.'; end if;

  if v_id is null then
    if exists (select 1 from public.coupons where code = v_code) then raise exception 'That code already exists.'; end if;
    insert into public.coupons (code, name, discount_type, percent, amount, min_order, max_discount, max_uses, per_customer, audience, starts_at, ends_at, owner, supplier_id, approval, active, created_by)
    values (v_code, v_name, v_type, v_pct, v_amt, v_min, v_cap, v_uses, v_per, v_aud, v_starts, v_ends, v_owner, v_sup,
            case when v_owner = 'supplier' then 'draft' else 'approved' end, true, auth.uid()) returning id into v_id;
    if v_owner = 'store' then perform public.write_activity('coupon_created', 'marketing', 'Created coupon ' || v_code, jsonb_build_object('coupon_id', v_id)); end if;
  else
    select * into old from public.coupons where id = v_id for update;
    if old.id is null then raise exception 'Coupon not found.'; end if;
    if old.owner = 'supplier' and (old.supplier_id is distinct from v_sup or old.approval <> 'draft') then raise exception 'Only your own draft coupon can be edited.'; end if;
    if old.owner = 'store' and not v_staff then raise exception 'You can only edit your own coupons.'; end if;
    if exists (select 1 from public.coupon_redemptions where coupon_id = v_id) then raise exception 'This coupon has been used, so it can no longer be edited. Pause it and create a new one.'; end if;
    if exists (select 1 from public.coupons where code = v_code and id <> v_id) then raise exception 'That code already exists.'; end if;
    update public.coupons set code = v_code, name = v_name, discount_type = v_type, percent = v_pct, amount = v_amt, min_order = v_min, max_discount = v_cap,
           max_uses = v_uses, per_customer = v_per, audience = v_aud, starts_at = v_starts, ends_at = v_ends where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.apply_coupon(p_quote_number text, p_phone text, p_code text) returns numeric
language plpgsql security definer set search_path = public as $$
declare v_q public.quotations%rowtype; v_c public.coupons%rowtype; v_phone text; v_key text; v_used int; v_note text; v_mine int; v_prior int;
begin
  v_phone := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
  select * into v_q from public.quotations where quote_number = btrim(coalesce(p_quote_number, '')) and phone = v_phone;
  if v_q.id is null or v_q.status <> 'new' or v_q.created_at < now() - interval '2 hours' then raise exception 'We could not apply the coupon to this request.'; end if;
  if v_q.coupon_code is not null then raise exception 'A coupon is already applied to this request.'; end if;
  select * into v_c from public.coupons where code = upper(btrim(coalesce(p_code, ''))) for update;
  if v_c.id is null or not v_c.active or v_c.approval <> 'approved' then raise exception 'That coupon code is not valid.'; end if;
  if v_c.starts_at is not null and v_c.starts_at > now() then raise exception 'That coupon is not active yet.'; end if;
  if v_c.ends_at is not null and v_c.ends_at <= now() then raise exception 'That coupon has expired.'; end if;
  if v_c.supplier_id is not null and not exists (
       select 1 from public.quotation_items qi join public.products p on p.id = qi.product_id where qi.quotation_id = v_q.id and p.supplier_id = v_c.supplier_id) then
    raise exception 'That coupon is for another store''s products.';
  end if;
  v_key := right(regexp_replace(v_phone, '[^0-9]', '', 'g'), 9);
  select count(*) into v_used from public.coupon_redemptions r join public.quotations q on q.id = r.quotation_id where r.coupon_id = v_c.id and q.status <> 'rejected';
  if v_c.max_uses is not null and v_used >= v_c.max_uses then raise exception 'That coupon has been fully used.'; end if;
  select count(*) into v_mine from public.coupon_redemptions r join public.quotations q on q.id = r.quotation_id where r.coupon_id = v_c.id and r.phone_key = v_key and q.status <> 'rejected';
  if v_mine >= coalesce(v_c.per_customer, 1) then
    raise exception '%', case when coalesce(v_c.per_customer, 1) = 1 then 'This phone number has already used that coupon.' else 'You have used that coupon the most times it allows.' end;
  end if;
  if coalesce(v_c.audience, 'all') <> 'all' then
    select count(*) into v_prior from public.orders o where right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 9) = v_key and o.status <> 'cancelled';
    if v_c.audience = 'new' and v_prior > 0 then raise exception 'That coupon is for new customers only.'; end if;
    if v_c.audience = 'returning' and v_prior = 0 then raise exception 'That coupon is for returning customers only.'; end if;
  end if;
  insert into public.coupon_redemptions (coupon_id, quotation_id, phone_key, percent) values (v_c.id, v_q.id, v_key, coalesce(v_c.percent, 0));
  perform set_config('app.workflow_rpc', 'on', true);
  update public.quotations set coupon_code = v_c.code, discount_percent = coalesce(v_c.percent, 0) where id = v_q.id;
  perform public.reprice_quote(v_q.id);
  select coupon_note into v_note from public.quotations where id = v_q.id;
  if v_note is not null then raise exception '%', v_note; end if;     -- the transaction is undone: the code is not used up
  return coalesce(v_c.percent, v_c.amount);
end $$;

revoke execute on function public.apply_coupon(text, text, text) from public;
grant execute on function public.apply_coupon(text, text, text) to anon, authenticated;
