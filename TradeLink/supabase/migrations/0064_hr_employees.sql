-- 0064: Staff & HR, Phase 1: employee records, departments, positions, employment history, HR audit log.
-- ADDITIVE and re-runnable. No existing table, order, sales, payment, payout, delivery or stock function is changed.
-- Not included yet (later phases): commission, payroll, attendance, leave, tasks.
--
-- Rules (confirmed by the owner):
--  * Only the Owner/CEO (and a super admin, who already counts as owner everywhere) registers, activates, changes or ends an employee.
--  * Only the owner changes a staff member's role or switches a staff account on or off (one existing rule is tightened, see section 7).
--  * Drivers can have employee records. Their driver pay (driver_pay_rules, driver_payouts) is NOT touched.
--  * Supplier/shop accounts can never be employees.
--  * Nothing is ever deleted: people leave by status (resigned, terminated, archived). History and audit rows cannot be edited or removed.
--  * Nobody writes these tables from the browser. Every change goes through the functions below, which check the owner again.

-- 1. Helper: is the signed-in person the owner (or a super admin)?
create or replace function public.hr_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and coalesce(public.current_user_role() = 'owner', false)
$$;
revoke all on function public.hr_is_owner() from public, anon;
grant execute on function public.hr_is_owner() to authenticated;

-- 2. Tables
create table if not exists public.hr_departments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (char_length(description) <= 300),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists hr_departments_name_uq on public.hr_departments (lower(btrim(name)));

create table if not exists public.hr_job_positions (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.hr_departments(id),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  description text check (char_length(description) <= 300),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists hr_job_positions_title_uq on public.hr_job_positions (department_id, lower(btrim(title)));

-- Employee numbers come from a sequence, so a number is never used twice, even if a record is later archived.
create sequence if not exists public.hr_employee_seq;

create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  employee_number text not null unique default ('EMP-' || lpad(nextval('public.hr_employee_seq')::text, 4, '0')),
  profile_id uuid unique references public.profiles(id),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone text check (phone ~ '^\+?[0-9]{7,15}$'),
  email text check (char_length(email) <= 160 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  department_id uuid references public.hr_departments(id),
  position_id uuid references public.hr_job_positions(id),
  manager_id uuid references public.hr_employees(id),               -- empty means the person reports directly to the Owner/CEO
  joining_date date check (joining_date between date '2000-01-01' and date '2100-01-01'),
  status text not null default 'draft' check (status in ('draft', 'invited', 'active', 'suspended', 'on_leave', 'resigned', 'terminated', 'archived')),
  status_reason text check (char_length(status_reason) <= 300),
  activated_at timestamptz,
  activated_by uuid references public.profiles(id),
  ended_on date,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (manager_id is distinct from id),
  check (status not in ('active', 'suspended', 'on_leave') or (department_id is not null and position_id is not null and joining_date is not null))
);
create index if not exists hr_employees_status_idx on public.hr_employees (status);
create index if not exists hr_employees_department_idx on public.hr_employees (department_id);
create index if not exists hr_employees_position_idx on public.hr_employees (position_id);
create index if not exists hr_employees_manager_idx on public.hr_employees (manager_id);

-- Emergency contact: owner only (never visible to the employee list or other staff).
create table if not exists public.hr_employee_private (
  employee_id uuid primary key references public.hr_employees(id),
  emergency_name text check (char_length(emergency_name) <= 120),
  emergency_phone text check (emergency_phone ~ '^\+?[0-9]{7,15}$'),
  updated_at timestamptz not null default now()
);

-- Every change of department, position, manager or status, with its effective date and reason.
create table if not exists public.hr_employment_history (
  id bigint generated always as identity primary key,
  employee_id uuid not null references public.hr_employees(id),
  department_id uuid references public.hr_departments(id),
  position_id uuid references public.hr_job_positions(id),
  manager_id uuid references public.hr_employees(id),
  status text not null,
  effective_from date not null,
  reason text check (char_length(reason) <= 300),
  changed_by uuid references public.profiles(id),
  changed_at timestamptz not null default now()
);
create index if not exists hr_history_employee_idx on public.hr_employment_history (employee_id, changed_at desc);

-- Who did what. Separate from the general activity log on purpose: managers can read that one, HR details stay owner-only.
create table if not exists public.hr_audit_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles(id),
  actor_name text,
  action text not null,
  entity text not null,
  entity_id uuid,
  summary text not null,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists hr_audit_at_idx on public.hr_audit_logs (at desc);

-- History and audit rows can never be changed or deleted (same helper the driver-payout audit tables use).
drop trigger if exists hr_history_permanent on public.hr_employment_history;
create trigger hr_history_permanent before update or delete on public.hr_employment_history for each row execute function public.audit_rows_are_permanent();
drop trigger if exists hr_history_no_truncate on public.hr_employment_history;
create trigger hr_history_no_truncate before truncate on public.hr_employment_history for each statement execute function public.audit_rows_are_permanent();
drop trigger if exists hr_audit_permanent on public.hr_audit_logs;
create trigger hr_audit_permanent before update or delete on public.hr_audit_logs for each row execute function public.audit_rows_are_permanent();
drop trigger if exists hr_audit_no_truncate on public.hr_audit_logs;
create trigger hr_audit_no_truncate before truncate on public.hr_audit_logs for each statement execute function public.audit_rows_are_permanent();

-- 3. Access: row level security on, nothing writable from the browser, reads limited.
alter table public.hr_departments enable row level security;
alter table public.hr_job_positions enable row level security;
alter table public.hr_employees enable row level security;
alter table public.hr_employee_private enable row level security;
alter table public.hr_employment_history enable row level security;
alter table public.hr_audit_logs enable row level security;
revoke all on public.hr_departments, public.hr_job_positions, public.hr_employees, public.hr_employee_private, public.hr_employment_history, public.hr_audit_logs from anon, authenticated, public;
revoke all on sequence public.hr_employee_seq from anon, authenticated, public;
grant select on public.hr_departments, public.hr_job_positions, public.hr_employees, public.hr_employment_history to authenticated;

drop policy if exists "Owner reads departments" on public.hr_departments;
create policy "Owner reads departments" on public.hr_departments for select to authenticated using (public.hr_is_owner());
drop policy if exists "Owner reads positions" on public.hr_job_positions;
create policy "Owner reads positions" on public.hr_job_positions for select to authenticated using (public.hr_is_owner());
drop policy if exists "Owner or the employee reads the record" on public.hr_employees;
create policy "Owner or the employee reads the record" on public.hr_employees for select to authenticated
  using (public.hr_is_owner() or (profile_id is not null and profile_id = auth.uid()));
drop policy if exists "Owner or the employee reads own history" on public.hr_employment_history;
create policy "Owner or the employee reads own history" on public.hr_employment_history for select to authenticated
  using (public.hr_is_owner() or exists (select 1 from public.hr_employees e where e.id = employee_id and e.profile_id = auth.uid()));
-- hr_employee_private and hr_audit_logs: no policy for anyone. The owner reads them only through hr_employee_detail().

-- 4. Internal helpers (not callable from the browser)
create or replace function public._hr_audit(p_action text, p_entity text, p_id uuid, p_summary text, p_detail jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.hr_audit_logs (actor_id, actor_name, action, entity, entity_id, summary, detail)
  values (auth.uid(), (select coalesce(nullif(btrim(full_name), ''), email) from public.profiles where id = auth.uid()), p_action, p_entity, p_id, p_summary, coalesce(p_detail, '{}'::jsonb));
end $$;
revoke all on function public._hr_audit(text, text, uuid, text, jsonb) from public, anon, authenticated;

create or replace function public._hr_history(p_emp uuid, p_reason text, p_effective date default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.hr_employment_history (employee_id, department_id, position_id, manager_id, status, effective_from, reason, changed_by)
  select e.id, e.department_id, e.position_id, e.manager_id, e.status, coalesce(p_effective, current_date), left(nullif(btrim(coalesce(p_reason, '')), ''), 300), auth.uid()
    from public.hr_employees e where e.id = p_emp;
end $$;
revoke all on function public._hr_history(uuid, text, date) from public, anon, authenticated;

create or replace function public._hr_need_owner() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.hr_is_owner() then raise exception 'Only the owner can do this.' using errcode = '42501'; end if;
end $$;
revoke all on function public._hr_need_owner() from public, anon, authenticated;

create or replace function public._hr_phone(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := regexp_replace(coalesce(p, ''), '[\s\-()]', '', 'g');
begin
  if v = '' then return null; end if;
  if v !~ '^\+?[0-9]{7,15}$' then raise exception 'Enter a valid phone number (digits only, 7 to 15, an optional + at the start).'; end if;
  return v;
end $$;
revoke all on function public._hr_phone(text) from public, anon, authenticated;

-- 5. Departments and positions
create or replace function public.hr_save_department(p_id uuid, p_name text, p_description text default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_name text := btrim(coalesce(p_name, '')); v_desc text := left(nullif(btrim(coalesce(p_description, '')), ''), 300);
begin
  perform public._hr_need_owner();
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'The department name must be 2 to 80 characters.'; end if;
  if exists (select 1 from public.hr_departments where lower(btrim(name)) = lower(v_name) and id is distinct from p_id) then raise exception 'A department with this name already exists.'; end if;
  if p_id is null then
    insert into public.hr_departments (name, description, active, created_by) values (v_name, v_desc, coalesce(p_active, true), auth.uid()) returning id into v_id;
    perform public._hr_audit('department_created', 'department', v_id, 'Created department ' || v_name);
  else
    if not coalesce(p_active, true) and exists (select 1 from public.hr_employees where department_id = p_id and status in ('active', 'suspended', 'on_leave')) then
      raise exception 'People still work in this department. Move them first.';
    end if;
    update public.hr_departments set name = v_name, description = v_desc, active = coalesce(p_active, true) where id = p_id;
    if not found then raise exception 'Department not found.'; end if;
    perform public._hr_audit('department_updated', 'department', p_id, 'Updated department ' || v_name, jsonb_build_object('active', coalesce(p_active, true)));
  end if;
  return v_id;
end $$;

create or replace function public.hr_save_position(p_id uuid, p_department uuid, p_title text, p_description text default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_title text := btrim(coalesce(p_title, '')); v_desc text := left(nullif(btrim(coalesce(p_description, '')), ''), 300);
begin
  perform public._hr_need_owner();
  if char_length(v_title) < 2 or char_length(v_title) > 80 then raise exception 'The position title must be 2 to 80 characters.'; end if;
  if not exists (select 1 from public.hr_departments where id = p_department and active) then raise exception 'Choose an active department.'; end if;
  if exists (select 1 from public.hr_job_positions where department_id = p_department and lower(btrim(title)) = lower(v_title) and id is distinct from p_id) then raise exception 'This department already has a position with this title.'; end if;
  if p_id is null then
    insert into public.hr_job_positions (department_id, title, description, active, created_by) values (p_department, v_title, v_desc, coalesce(p_active, true), auth.uid()) returning id into v_id;
    perform public._hr_audit('position_created', 'position', v_id, 'Created position ' || v_title);
  else
    if not coalesce(p_active, true) and exists (select 1 from public.hr_employees where position_id = p_id and status in ('active', 'suspended', 'on_leave')) then
      raise exception 'People still hold this position. Move them first.';
    end if;
    if exists (select 1 from public.hr_employees where position_id = p_id and department_id is distinct from p_department) then
      raise exception 'People already hold this position. It cannot move to another department.';
    end if;
    update public.hr_job_positions set department_id = p_department, title = v_title, description = v_desc, active = coalesce(p_active, true) where id = p_id;
    if not found then raise exception 'Position not found.'; end if;
    perform public._hr_audit('position_updated', 'position', p_id, 'Updated position ' || v_title, jsonb_build_object('active', coalesce(p_active, true)));
  end if;
  return v_id;
end $$;

-- One click for the owner: the departments and positions suggested in the specification. Safe to repeat. Commission is NOT set here.
create or replace function public.hr_add_suggested_structure() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; v_dep uuid; v_added int := 0; v_n int;
begin
  perform public._hr_need_owner();
  for r in select * from (values
    ('Management', 'Direction, oversight, coordination.', array['General Manager']),
    ('Finance', 'Records, authorized payment recording, payroll preparation.', array['Finance Manager', 'Accountant', 'Cashier']),
    ('Sales', 'Customer acquisition, sales follow-up, eligible sales attribution.', array['Sales Manager', 'Sales Officer']),
    ('Operations', 'Order processing and operational coordination.', array['Operations Manager', 'Order Officer']),
    ('Logistics', 'Driver coordination and delivery monitoring.', array['Delivery Manager', 'Delivery Coordinator', 'Driver']),
    ('Customer Service', 'Customer enquiries and complaint resolution.', array['Customer Support Officer']),
    ('Marketing', 'Campaigns, promotions, content and lead generation.', array['Marketing Manager', 'Marketing/Content Officer']),
    ('Warehouse', 'Stock handling and inventory accuracy.', array['Warehouse Manager', 'Storekeeper', 'Inventory Officer']),
    ('HR', 'Employee records, attendance, leave administration.', array['HR Officer'])
  ) as s(dep, descr, positions) loop
    select id into v_dep from public.hr_departments where lower(btrim(name)) = lower(r.dep);
    if v_dep is null then
      insert into public.hr_departments (name, description, created_by) values (r.dep, r.descr, auth.uid()) returning id into v_dep;
      v_added := v_added + 1;
    end if;
    insert into public.hr_job_positions (department_id, title, created_by)
    select v_dep, t, auth.uid() from unnest(r.positions) t
     where not exists (select 1 from public.hr_job_positions p where p.department_id = v_dep and lower(btrim(p.title)) = lower(t));
    get diagnostics v_n = row_count;
    v_added := v_added + v_n;
  end loop;
  perform public._hr_audit('structure_suggested', 'department', null, 'Added the suggested departments and positions', jsonb_build_object('added', v_added));
  return v_added;
end $$;

-- 6. Employees
-- Checks shared by register and update. Returns nothing; raises a plain message when something is wrong.
create or replace function public._hr_check_assignment(p_emp uuid, p_department uuid, p_position uuid, p_manager uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_up uuid := p_manager; v_n int := 0;
begin
  if p_position is not null and p_department is null then raise exception 'Choose the department of this position.'; end if;
  if p_department is not null and not exists (select 1 from public.hr_departments where id = p_department) then raise exception 'Department not found.'; end if;
  if p_position is not null and not exists (select 1 from public.hr_job_positions where id = p_position and department_id = p_department) then
    raise exception 'This position does not belong to the chosen department.';
  end if;
  if p_manager is not null then
    if p_manager = p_emp then raise exception 'A person cannot be their own manager.'; end if;
    if not exists (select 1 from public.hr_employees where id = p_manager and status in ('active', 'suspended', 'on_leave')) then
      raise exception 'The manager must be a current employee.';
    end if;
    -- no loops: walk up from the manager; reaching this employee again means a loop
    while v_up is not null and v_n < 50 loop
      if v_up = p_emp then raise exception 'That choice would make a reporting loop.'; end if;
      v_up := (select manager_id from public.hr_employees where id = v_up);
      v_n := v_n + 1;
    end loop;
  end if;
end $$;
revoke all on function public._hr_check_assignment(uuid, uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.hr_register_employee(
  p_name text, p_phone text default null, p_email text default null, p_department uuid default null, p_position uuid default null,
  p_manager uuid default null, p_joining date default null, p_profile uuid default null, p_emergency_name text default null, p_emergency_phone text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, '')); v_email text := nullif(lower(btrim(coalesce(p_email, ''))), ''); v_role text;
begin
  perform public._hr_need_owner();
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Enter the full name (2 to 120 characters).'; end if;
  if v_email is not null and (char_length(v_email) > 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Enter a valid email address.'; end if;
  if p_department is not null and not exists (select 1 from public.hr_departments where id = p_department and active) then raise exception 'Choose an active department.'; end if;
  if p_position is not null and not exists (select 1 from public.hr_job_positions where id = p_position and active) then raise exception 'Choose an active position.'; end if;
  perform public._hr_check_assignment(null, p_department, p_position, p_manager);
  if p_profile is not null then
    v_role := (select role::text from public.profiles where id = p_profile);
    if v_role is null then raise exception 'That account does not exist.'; end if;
    if v_role = 'supplier' then raise exception 'Supplier accounts cannot be employees.'; end if;
    if exists (select 1 from public.hr_employees where profile_id = p_profile) then raise exception 'That account already belongs to another employee record.'; end if;
  end if;
  insert into public.hr_employees (profile_id, full_name, phone, email, department_id, position_id, manager_id, joining_date, status, created_by)
  values (p_profile, v_name, public._hr_phone(p_phone), v_email, p_department, p_position, p_manager, p_joining, 'draft', auth.uid()) returning id into v_id;
  if nullif(btrim(coalesce(p_emergency_name, '')), '') is not null or nullif(btrim(coalesce(p_emergency_phone, '')), '') is not null then
    insert into public.hr_employee_private (employee_id, emergency_name, emergency_phone)
    values (v_id, left(nullif(btrim(coalesce(p_emergency_name, '')), ''), 120), public._hr_phone(p_emergency_phone));
  end if;
  perform public._hr_history(v_id, 'Registered', p_joining);
  perform public._hr_audit('employee_registered', 'employee', v_id, 'Registered ' || v_name || ' (draft)');
  return v_id;
end $$;

create or replace function public.hr_update_employee(
  p_id uuid, p_name text, p_phone text default null, p_email text default null, p_department uuid default null, p_position uuid default null,
  p_manager uuid default null, p_joining date default null, p_emergency_name text default null, p_emergency_phone text default null,
  p_reason text default null, p_effective date default null
) returns void
language plpgsql security definer set search_path = public as $$
declare e public.hr_employees%rowtype; v_name text := btrim(coalesce(p_name, '')); v_email text := nullif(lower(btrim(coalesce(p_email, ''))), ''); v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_moved boolean;
begin
  perform public._hr_need_owner();
  select * into e from public.hr_employees where id = p_id for update;
  if not found then raise exception 'Employee not found.'; end if;
  if e.status in ('resigned', 'terminated', 'archived') then raise exception 'This employee record is closed and cannot be changed.'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Enter the full name (2 to 120 characters).'; end if;
  if v_email is not null and (char_length(v_email) > 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Enter a valid email address.'; end if;
  if v_reason is not null and char_length(v_reason) > 300 then raise exception 'The reason is too long (300 characters max).'; end if;
  if p_department is distinct from e.department_id and p_department is not null and not exists (select 1 from public.hr_departments where id = p_department and active) then raise exception 'Choose an active department.'; end if;
  if p_position is distinct from e.position_id and p_position is not null and not exists (select 1 from public.hr_job_positions where id = p_position and active) then raise exception 'Choose an active position.'; end if;
  -- the manager is re-checked only when it changes, so a person whose manager has since left can still be edited
  perform public._hr_check_assignment(p_id, p_department, p_position, case when p_manager is distinct from e.manager_id then p_manager else null end);
  if p_manager is not null and p_manager is not distinct from e.manager_id and p_manager = p_id then raise exception 'A person cannot be their own manager.'; end if;
  if e.status in ('active', 'suspended', 'on_leave') and (p_department is null or p_position is null or p_joining is null) then
    raise exception 'A current employee needs a department, a position and a joining date.';
  end if;
  v_moved := (p_department is distinct from e.department_id) or (p_position is distinct from e.position_id) or (p_manager is distinct from e.manager_id);
  if v_moved and e.status <> 'draft' and (v_reason is null or char_length(v_reason) < 3) then raise exception 'Give a reason for the change of department, position or manager (3 characters or more).'; end if;
  update public.hr_employees set full_name = v_name, phone = public._hr_phone(p_phone), email = v_email, department_id = p_department, position_id = p_position,
         manager_id = p_manager, joining_date = p_joining, updated_at = now() where id = p_id;
  if nullif(btrim(coalesce(p_emergency_name, '')), '') is not null or nullif(btrim(coalesce(p_emergency_phone, '')), '') is not null then
    insert into public.hr_employee_private (employee_id, emergency_name, emergency_phone)
    values (p_id, left(nullif(btrim(coalesce(p_emergency_name, '')), ''), 120), public._hr_phone(p_emergency_phone))
    on conflict (employee_id) do update set emergency_name = excluded.emergency_name, emergency_phone = excluded.emergency_phone, updated_at = now();
  else
    delete from public.hr_employee_private where employee_id = p_id;
  end if;
  if v_moved then perform public._hr_history(p_id, coalesce(v_reason, 'Updated'), p_effective); end if;
  perform public._hr_audit('employee_updated', 'employee', p_id, 'Updated ' || v_name || case when v_moved then ' (department, position or manager changed)' else '' end);
end $$;

-- Link an existing login account to an employee (one account per employee, one employee per account).
create or replace function public.hr_link_account(p_employee uuid, p_profile uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e public.hr_employees%rowtype; v_role text;
begin
  perform public._hr_need_owner();
  select * into e from public.hr_employees where id = p_employee for update;
  if not found then raise exception 'Employee not found.'; end if;
  if e.status in ('resigned', 'terminated', 'archived') then raise exception 'This employee record is closed.'; end if;
  if e.profile_id is not null then raise exception 'This employee already has a linked account.'; end if;
  v_role := (select role::text from public.profiles where id = p_profile);
  if v_role is null then raise exception 'That account does not exist.'; end if;
  if v_role = 'supplier' then raise exception 'Supplier accounts cannot be employees.'; end if;
  if exists (select 1 from public.hr_employees where profile_id = p_profile) then raise exception 'That account already belongs to another employee record.'; end if;
  if e.status = 'suspended' and v_role in ('owner', 'super_admin') then raise exception 'An owner account cannot be linked to a suspended employee.'; end if;
  update public.hr_employees set profile_id = p_profile, updated_at = now() where id = p_employee;
  -- the login follows the employment: off while suspended, on while active
  if e.status = 'suspended' then update public.profiles set active = false where id = p_profile and active;
  elsif e.status in ('active', 'on_leave') then update public.profiles set active = true where id = p_profile and not active; end if;
  perform public._hr_audit('account_linked', 'employee', p_employee, 'Linked a login account to ' || e.full_name);
end $$;

-- Activate, suspend, resume, resign, terminate or archive. The linked account is switched on or off with it.
create or replace function public.hr_set_employee_status(p_id uuid, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e public.hr_employees%rowtype; v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_role text; v_ok boolean;
begin
  perform public._hr_need_owner();
  if p_status not in ('active', 'suspended', 'resigned', 'terminated', 'archived') then raise exception 'That status cannot be set here.'; end if;
  if v_reason is not null and char_length(v_reason) > 300 then raise exception 'The reason is too long (300 characters max).'; end if;
  select * into e from public.hr_employees where id = p_id for update;
  if not found then raise exception 'Employee not found.'; end if;
  v_ok := case e.status
    when 'draft' then p_status in ('active', 'archived')
    when 'invited' then p_status in ('active', 'archived')
    when 'active' then p_status in ('suspended', 'resigned', 'terminated')
    when 'on_leave' then p_status in ('active', 'suspended', 'resigned', 'terminated')
    when 'suspended' then p_status in ('active', 'resigned', 'terminated')
    when 'resigned' then p_status = 'archived'
    when 'terminated' then p_status = 'archived'
    else false end;
  if not v_ok then raise exception 'An employee who is % cannot become %.', replace(e.status, '_', ' '), p_status; end if;
  if p_status in ('suspended', 'resigned', 'terminated') and (v_reason is null or char_length(v_reason) < 3) then raise exception 'Give a reason (3 characters or more).'; end if;
  if p_status = 'active' and e.status in ('draft', 'invited') and (e.department_id is null or e.position_id is null or e.joining_date is null) then
    raise exception 'Set the department, position and joining date before activating.';
  end if;
  if p_status = 'active' and e.status in ('draft', 'invited') and not (exists (select 1 from public.hr_departments where id = e.department_id and active) and exists (select 1 from public.hr_job_positions where id = e.position_id and active)) then
    raise exception 'The department or position is switched off. Choose active ones first.';
  end if;
  if e.profile_id is not null then
    v_role := (select role::text from public.profiles where id = e.profile_id);
    if p_status in ('suspended', 'resigned', 'terminated') then
      if e.profile_id = auth.uid() then raise exception 'You cannot switch off your own account.'; end if;
      if v_role in ('owner', 'super_admin') then raise exception 'An owner account cannot be switched off from here.'; end if;
      update public.profiles set active = false where id = e.profile_id and active;
    elsif p_status = 'active' then
      update public.profiles set active = true where id = e.profile_id and not active;
    end if;
  end if;
  update public.hr_employees set status = p_status, status_reason = v_reason, updated_at = now(),
         activated_at = case when p_status = 'active' and activated_at is null then now() else activated_at end,
         activated_by = case when p_status = 'active' and activated_by is null then auth.uid() else activated_by end,
         ended_on = case when p_status in ('resigned', 'terminated') then current_date else ended_on end
   where id = p_id;
  perform public._hr_history(p_id, coalesce(v_reason, initcap(p_status)), null);
  perform public._hr_audit('employee_' || p_status, 'employee', p_id, e.full_name || ': ' || replace(e.status, '_', ' ') || ' to ' || p_status, jsonb_build_object('reason', v_reason, 'account_changed', e.profile_id is not null));
  if p_status = 'active' and e.status in ('draft', 'invited') and e.profile_id is not null then
    perform public.notify(e.profile_id, 'hr_activated', 'Your employee record is active', null, '/admin');
  end if;
end $$;

-- 7. Only the owner changes a role or switches an account on or off. (Until now a manager could too.)
--    Everything else in this function is exactly what 0048b already had. auth.uid() is null in the SQL editor and for the service role, so they stay allowed.
create or replace function public.protect_profile_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (old.role::text = 'super_admin' or new.role::text = 'super_admin') and not public.is_super_admin() then
    raise exception 'Only a super admin can change a super admin account.';
  end if;
  if new.role::text = 'supplier' and old.role::text <> 'supplier' and exists (select 1 from public.hr_employees where profile_id = new.id) then
    raise exception 'This account belongs to an employee, so it cannot become a supplier account.';
  end if;
  if auth.uid() is null or public.current_user_role() = 'owner' then
    return new;
  end if;
  if new.role is distinct from old.role or new.active is distinct from old.active then
    raise exception 'Only the owner can change a role or switch an account on or off.';
  end if;
  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'Profile id and email cannot be changed here.';
  end if;
  if old.role in ('owner', 'manager') then
    raise exception 'Only an owner can change an owner or manager account.';
  end if;
  if new.role is distinct from old.role and new.role in ('owner', 'manager') then
    raise exception 'Only an owner can grant the owner or manager role.';
  end if;
  return new;
end;
$$;

-- 8. Reading, for the owner's screens
create or replace function public.hr_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._hr_need_owner();
  return jsonb_build_object(
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'description', d.description, 'active', d.active,
        'positions', (select count(*) from public.hr_job_positions p where p.department_id = d.id),
        'people', (select count(*) from public.hr_employees e where e.department_id = d.id and e.status in ('active', 'suspended', 'on_leave'))) order by d.name) from public.hr_departments d), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'department_id', p.department_id, 'department', d.name, 'title', p.title, 'description', p.description, 'active', p.active,
        'people', (select count(*) from public.hr_employees e where e.position_id = p.id and e.status in ('active', 'suspended', 'on_leave'))) order by d.name, p.title)
        from public.hr_job_positions p join public.hr_departments d on d.id = p.department_id), '[]'::jsonb),
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'number', e.employee_number, 'name', e.full_name, 'phone', e.phone, 'email', e.email,
        'department_id', e.department_id, 'department', d.name, 'position_id', e.position_id, 'position', p.title, 'manager_id', e.manager_id, 'manager', m.full_name,
        'joining_date', e.joining_date, 'status', e.status, 'profile_id', e.profile_id, 'account_role', pr.role, 'account_active', pr.active) order by e.employee_number)
        from public.hr_employees e left join public.hr_departments d on d.id = e.department_id left join public.hr_job_positions p on p.id = e.position_id
        left join public.hr_employees m on m.id = e.manager_id left join public.profiles pr on pr.id = e.profile_id), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', coalesce(nullif(btrim(pr.full_name), ''), pr.email), 'email', pr.email, 'role', pr.role) order by pr.full_name)
        from public.profiles pr where pr.role::text <> 'supplier' and not exists (select 1 from public.hr_employees e where e.profile_id = pr.id)), '[]'::jsonb));
end $$;

create or replace function public.hr_employee_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public._hr_need_owner();
  select jsonb_build_object('id', e.id, 'number', e.employee_number, 'name', e.full_name, 'phone', e.phone, 'email', e.email, 'status', e.status, 'status_reason', e.status_reason,
      'department_id', e.department_id, 'position_id', e.position_id, 'manager_id', e.manager_id, 'joining_date', e.joining_date, 'ended_on', e.ended_on, 'profile_id', e.profile_id,
      'emergency_name', x.emergency_name, 'emergency_phone', x.emergency_phone,
      'history', coalesce((select jsonb_agg(jsonb_build_object('at', h.changed_at, 'effective_from', h.effective_from, 'status', h.status, 'reason', h.reason,
          'department', d.name, 'position', p.title, 'manager', m.full_name, 'by', coalesce(nullif(btrim(a.full_name), ''), a.email)) order by h.id desc)
          from public.hr_employment_history h left join public.hr_departments d on d.id = h.department_id left join public.hr_job_positions p on p.id = h.position_id
          left join public.hr_employees m on m.id = h.manager_id left join public.profiles a on a.id = h.changed_by where h.employee_id = e.id), '[]'::jsonb),
      'audit', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'by', l.actor_name, 'summary', l.summary) order by l.id desc)
          from (select * from public.hr_audit_logs where entity = 'employee' and entity_id = e.id order by id desc limit 30) l), '[]'::jsonb))
    into v from public.hr_employees e left join public.hr_employee_private x on x.employee_id = e.id where e.id = p_id;
  if v is null then raise exception 'Employee not found.'; end if;
  return v;
end $$;

create or replace function public.hr_audit_recent(p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._hr_need_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'by', l.actor_name, 'action', l.action, 'summary', l.summary) order by l.id desc)
    from (select * from public.hr_audit_logs order by id desc limit least(greatest(coalesce(p_limit, 100), 1), 300)) l), '[]'::jsonb);
end $$;

-- 9. Who may call what: signed-in users only; each function checks the owner again inside.
do $$
declare f text;
begin
  foreach f in array array[
    'hr_save_department(uuid, text, text, boolean)', 'hr_save_position(uuid, uuid, text, text, boolean)', 'hr_add_suggested_structure()',
    'hr_register_employee(text, text, text, uuid, uuid, uuid, date, uuid, text, text)',
    'hr_update_employee(uuid, text, text, text, uuid, uuid, uuid, date, text, text, text, date)',
    'hr_link_account(uuid, uuid)', 'hr_set_employee_status(uuid, text, text)', 'hr_overview()', 'hr_employee_detail(uuid)', 'hr_audit_recent(integer)'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
