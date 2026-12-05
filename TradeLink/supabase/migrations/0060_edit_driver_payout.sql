-- Edit the amount of a driver payout record. Payout rows are permanent, so an edit cancels the old record (with the reason) and saves a new one with the
-- corrected amount, in one step. Both stay in the history. The new amount can never be more than the driver is owed. Owner only. Additive.
create or replace function public.ops_edit_payout(p_payout uuid, p_amount numeric, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.driver_payouts%rowtype; v_owed numeric; v_id uuid; v_name text;
begin
  if auth.uid() is null or not public.has_permission('payouts.manage') then raise exception 'Only the owner can edit a payout record.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Write why the amount is changed.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the correct amount.'; end if;
  select * into r from public.driver_payouts where id = p_payout;
  if not found then raise exception 'Payout not found.'; end if;
  if exists (select 1 from public.driver_payout_voids where payout_id = p_payout) then raise exception 'This payout record is cancelled and cannot be edited.'; end if;
  if round(p_amount, 2) = round(r.amount, 2) then raise exception 'The amount is the same as before.'; end if;
  perform pg_advisory_xact_lock(hashtext('payout:' || r.driver::text));
  v_name := (select coalesce(nullif(btrim(full_name), ''), email) from public.profiles where id = auth.uid());
  insert into public.driver_payout_voids (payout_id, reason, voided_by, voided_by_name)
  values (p_payout, left('Amount corrected from ' || r.amount || ' to ' || round(p_amount, 2) || ' ETB: ' || btrim(p_reason), 300), auth.uid(), v_name);
  v_owed := (select coalesce(sum(dp.driver_fee), 0) from public.deliveries d join public.delivery_progress dp on dp.delivery_id = d.id where d.assigned_to = r.driver and d.status = 'delivered')
          - (select coalesce(sum(p.amount), 0) from public.driver_payouts p where p.driver = r.driver and not exists (select 1 from public.driver_payout_voids v where v.payout_id = p.id));
  if round(p_amount, 2) > round(v_owed, 2) then raise exception 'This is more than the driver is owed (% ETB).', round(greatest(v_owed, 0), 2); end if;
  insert into public.driver_payouts (driver, amount, method, reference, paid_on, period_from, period_to, note, recorded_by, recorded_by_name)
  values (r.driver, round(p_amount, 2), r.method, r.reference, r.paid_on, r.period_from, r.period_to,
          left('Corrected from ' || r.amount || ' ETB: ' || btrim(p_reason), 300), auth.uid(), v_name) returning id into v_id;
  perform public.write_activity('driver_payout_edited', 'payouts', 'A payout amount was corrected', jsonb_build_object('old_payout_id', p_payout, 'new_payout_id', v_id, 'driver', r.driver));
  perform public.notify(r.driver, 'driver_payout', 'Payment corrected', 'A payment record was corrected to ' || round(p_amount, 2) || ' ETB.', '/admin/deliveries');
  return v_id;
end $$;
revoke execute on function public.ops_edit_payout(uuid, numeric, text) from public, anon;
grant execute on function public.ops_edit_payout(uuid, numeric, text) to authenticated;
