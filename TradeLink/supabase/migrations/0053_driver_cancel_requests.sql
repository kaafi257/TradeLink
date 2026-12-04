-- 0053: a driver REQUESTS to cancel a delivery; an admin approves or declines.
-- Additive: one new table (no direct access, RLS on with no policies), four new functions, and one existing function
-- (driver_fail, same signature) changed so a driver can no longer fail a delivery by themselves.
--
-- While a request is waiting the delivery stays exactly as it is (assigned or on the way) and the driver can still finish it.
-- Approve  -> the delivery becomes Failed (the existing state), the order returns to Ready so it can be reassigned or retried.
-- Decline  -> the delivery continues. The driver is told.
-- Office staff who can assign deliveries keep failing a delivery directly (ops_fail_delivery, or driver_fail for them).

create table if not exists public.delivery_cancel_requests (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  requested_by uuid not null references public.profiles(id),
  category text not null check (category in ('customer_unreachable', 'wrong_address', 'customer_refused', 'driver_problem', 'other')),
  reason text not null check (char_length(reason) between 3 and 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 300),
  created_at timestamptz not null default now()
);
create unique index if not exists delivery_cancel_one_pending on public.delivery_cancel_requests (delivery_id) where status = 'pending';
create index if not exists delivery_cancel_status_idx on public.delivery_cancel_requests (status, created_at desc);
alter table public.delivery_cancel_requests enable row level security;
-- No policies on purpose: nobody reads or writes this table directly. Everything goes through the functions below.

-- 1. The driver asks.
create or replace function public.driver_request_cancel(p_delivery uuid, p_reason text, p_category text default 'other') returns void
language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries%rowtype; v_no text; v_why text := btrim(coalesce(p_reason, '')); v_cat text := coalesce(nullif(btrim(p_category), ''), 'other');
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  v_d := (select d from public.deliveries d where d.id = p_delivery and d.assigned_to = auth.uid() and d.status in ('assigned', 'in_transit'));
  if v_d.id is null then raise exception 'This delivery is not yours to cancel.'; end if;
  if char_length(v_why) < 3 then raise exception 'Tell us why it could not be delivered.'; end if;
  if v_cat not in ('customer_unreachable', 'wrong_address', 'customer_refused', 'driver_problem', 'other') then raise exception 'Choose a reason type.'; end if;
  if exists (select 1 from public.delivery_cancel_requests where delivery_id = p_delivery and status = 'pending') then
    raise exception 'You already asked to cancel this delivery. Wait for the team to answer.';
  end if;
  insert into public.delivery_cancel_requests (delivery_id, requested_by, category, reason) values (p_delivery, auth.uid(), v_cat, left(v_why, 300));
  v_no := (select order_number from public.orders where id = v_d.order_id);
  perform public.write_activity('delivery_cancel_requested', 'delivery', 'Driver asked to cancel the delivery for order ' || coalesce(v_no, ''), jsonb_build_object('delivery_id', p_delivery, 'order_id', v_d.order_id));
  perform public.notify_managers('delivery_cancel_request', 'Driver asks to cancel a delivery', 'Order ' || coalesce(v_no, '') || ': ' || left(v_why, 160), '/admin/deliveries');
end $$;
revoke execute on function public.driver_request_cancel(uuid, text, text) from public, anon;
grant execute on function public.driver_request_cancel(uuid, text, text) to authenticated;

-- 2. driver_fail (same signature): office staff who can assign deliveries keep the old direct behaviour; a driver's call becomes a request.
create or replace function public.driver_fail(p_delivery uuid, p_reason text, p_category text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if not coalesce(public.has_permission('deliveries.assign'), false) then
    perform public.driver_request_cancel(p_delivery, p_reason, p_category);
    return;
  end if;
  if not exists (select 1 from public.deliveries where id = p_delivery and assigned_to = auth.uid() and status in ('assigned', 'in_transit')) then raise exception 'This delivery is not yours to cancel.'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Tell us why it could not be delivered.'; end if;
  if coalesce(p_category, 'other') not in ('customer_unreachable', 'wrong_address', 'customer_refused', 'driver_problem', 'other') then raise exception 'Choose a reason type.'; end if;
  perform public.update_delivery(p_delivery, 'failed', left(btrim(p_reason), 300));
  insert into public.delivery_progress (delivery_id, fail_category) values (p_delivery, coalesce(p_category, 'other'))
  on conflict (delivery_id) do update set fail_category = excluded.fail_category, updated_at = now();
  perform public.notify_managers('delivery_failed', 'Delivery could not be completed', left(btrim(p_reason), 200), '/admin/deliveries');
end $$;

-- 3. The driver sees the state of their own requests (waiting, or answered in the last 3 days).
create or replace function public.driver_my_cancel_requests() returns table (delivery_id uuid, status text, decision_note text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  return query
  select r.delivery_id, r.status, r.decision_note, r.created_at from public.delivery_cancel_requests r
  where r.requested_by = auth.uid() and (r.status = 'pending' or r.decided_at > now() - interval '3 days') order by r.created_at desc;
end $$;
revoke execute on function public.driver_my_cancel_requests() from public, anon;
grant execute on function public.driver_my_cancel_requests() to authenticated;

-- 4. Admin: the waiting requests.
create or replace function public.ops_cancel_requests() returns table (id uuid, delivery_id uuid, order_number text, customer_name text, driver_name text, category text, reason text, delivery_status text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.has_permission('deliveries.assign'), false) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return query
  select r.id, r.delivery_id, o.order_number, o.customer_name, coalesce(nullif(btrim(p.full_name), ''), p.email), r.category, r.reason, d.status, r.created_at
  from public.delivery_cancel_requests r
  join public.deliveries d on d.id = r.delivery_id
  join public.orders o on o.id = d.order_id
  left join public.profiles p on p.id = r.requested_by
  where r.status = 'pending' and d.status in ('assigned', 'in_transit') order by r.created_at;
end $$;
revoke execute on function public.ops_cancel_requests() from public, anon;
grant execute on function public.ops_cancel_requests() to authenticated;

-- 5. Admin: approve or decline.
create or replace function public.ops_decide_cancel_request(p_request uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_r public.delivery_cancel_requests%rowtype; v_d public.deliveries%rowtype; v_no text; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not coalesce(public.has_permission('deliveries.assign'), false) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if v_note is not null and char_length(v_note) > 300 then raise exception 'The note is too long (300 characters max).'; end if;
  select * into v_r from public.delivery_cancel_requests where id = p_request for update;
  if not found then raise exception 'Request not found.'; end if;
  if v_r.status <> 'pending' then raise exception 'This request was already answered.'; end if;
  v_d := (select d from public.deliveries d where d.id = v_r.delivery_id);
  v_no := (select order_number from public.orders where id = v_d.order_id);
  if p_approve then
    if v_d.status not in ('assigned', 'in_transit') then raise exception 'This delivery is already %. Nothing to cancel.', v_d.status; end if;
    perform public.update_delivery(v_r.delivery_id, 'failed', v_r.reason);
    insert into public.delivery_progress (delivery_id, fail_category) values (v_r.delivery_id, v_r.category)
    on conflict (delivery_id) do update set fail_category = excluded.fail_category, updated_at = now();
  end if;
  update public.delivery_cancel_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = p_request;
  perform public.write_activity(case when p_approve then 'delivery_cancel_approved' else 'delivery_cancel_declined' end, 'delivery',
    case when p_approve then 'Approved' else 'Declined' end || ' the driver''s request to cancel the delivery for order ' || coalesce(v_no, ''), jsonb_build_object('delivery_id', v_r.delivery_id, 'request_id', p_request));
  perform public.notify(v_r.requested_by, 'delivery_cancel_answer', case when p_approve then 'Cancellation approved' else 'Cancellation declined' end,
    'Order ' || coalesce(v_no, '') || case when p_approve then ': the delivery was cancelled.' else ': please continue the delivery.' end || coalesce(' ' || v_note, ''), '/admin/deliveries');
end $$;
revoke execute on function public.ops_decide_cancel_request(uuid, boolean, text) from public, anon;
grant execute on function public.ops_decide_cancel_request(uuid, boolean, text) to authenticated;
