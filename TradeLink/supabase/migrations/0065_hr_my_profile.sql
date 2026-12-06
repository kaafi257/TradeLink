-- Staff & HR: "My profile". Lets a signed-in employee read ONLY their own employee record.
-- Run once in the Supabase SQL editor (after 0064). Additive and safe to run twice. Nothing existing is changed.
-- It returns nothing for anyone without a linked employee record. It never shows reasons for changes, who made them, other people's records or the audit log.

create or replace function public.hr_my_profile() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select jsonb_build_object(
      'number', e.employee_number, 'name', e.full_name, 'phone', e.phone, 'email', e.email, 'status', e.status, 'joining_date', e.joining_date, 'ended_on', e.ended_on,
      'department', d.name, 'position', p.title, 'manager', m.full_name,
      'emergency_name', x.emergency_name, 'emergency_phone', x.emergency_phone,
      'history', coalesce((select jsonb_agg(jsonb_build_object('effective_from', h.effective_from, 'status', h.status, 'department', hd.name, 'position', hp.title, 'manager', hm.full_name) order by h.id desc)
          from public.hr_employment_history h left join public.hr_departments hd on hd.id = h.department_id left join public.hr_job_positions hp on hp.id = h.position_id
          left join public.hr_employees hm on hm.id = h.manager_id where h.employee_id = e.id), '[]'::jsonb))
    into v
    from public.hr_employees e
    left join public.hr_departments d on d.id = e.department_id
    left join public.hr_job_positions p on p.id = e.position_id
    left join public.hr_employees m on m.id = e.manager_id
    left join public.hr_employee_private x on x.employee_id = e.id
   where e.profile_id = auth.uid();
  return v;   -- null when this account has no employee record
end $$;
revoke all on function public.hr_my_profile() from public, anon;
grant execute on function public.hr_my_profile() to authenticated;
