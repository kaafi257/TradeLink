-- Staff & HR Phase 1 SQL tests: owner-only registration, activation and suspension, history, audit, privacy, security.
-- Run against a COPY of the schema (local Postgres or a staging Supabase project), never production. One rolled-back transaction.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/hr_phase1.test.sql
\set QUIET on
\pset tuples_only on
begin;
\o /dev/null
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);

-- act as a user: role authenticated + their id. t.as_anon() acts as a guest. t.root() goes back to the owner of the DB.
create function t.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('role', 'authenticated', true); end $$;
create function t.as_anon() returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', '', true); perform set_config('role', 'anon', true); end $$;
create function t.root() returns void language plpgsql as $$ begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claim.sub', '', true); end $$;
grant usage on schema t to public;
grant all on all tables in schema t to public;
grant execute on all functions in schema t to public;
grant usage on all sequences in schema t to public;

-- expect_ok / expect_err run one statement and record whether it behaved as expected
create function t.ok(p_name text, p_sql text) returns void language plpgsql as $$
begin
  begin execute p_sql; insert into t.results (name, ok) values (p_name, true);
  exception when others then insert into t.results (name, ok, detail) values (p_name, false, 'unexpected error: ' || sqlerrm); end;
end $$;
create function t.err(p_name text, p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; insert into t.results (name, ok, detail) values (p_name, false, 'expected an error but it succeeded');
  exception when others then
    insert into t.results (name, ok, detail) values (p_name, sqlerrm ilike '%' || p_like || '%', case when sqlerrm ilike '%' || p_like || '%' then null else 'wrong error: ' || sqlerrm end);
  end;
end $$;
create function t.check(p_name text, p_cond boolean) returns void language plpgsql as $$ begin insert into t.results (name, ok) values (p_name, coalesce(p_cond, false)); end $$;



-- ---------- fixtures (as superuser) ----------
select set_config('t.owner', gen_random_uuid()::text, true), set_config('t.sa', gen_random_uuid()::text, true), set_config('t.mgr', gen_random_uuid()::text, true),
       set_config('t.fin', gen_random_uuid()::text, true), set_config('t.drv', gen_random_uuid()::text, true), set_config('t.sup', gen_random_uuid()::text, true),
       set_config('t.emp', gen_random_uuid()::text, true), set_config('t.lone', gen_random_uuid()::text, true);
create function t.u(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;
insert into auth.users (id, email) select t.u(k), k || '@test.local' from unnest(array['owner','sa','mgr','fin','drv','sup','emp','lone']) k;
insert into public.profiles (id, email, full_name, role, active)
select t.u(k), k || '@test.local', initcap(k), r::public.app_role, true
from (values ('owner','owner'), ('sa','super_admin'), ('mgr','manager'), ('fin','finance'), ('drv','delivery'), ('sup','supplier'), ('emp','sales'), ('lone','staff')) v(k, r)
on conflict (id) do update set role = excluded.role, active = true, full_name = excluded.full_name;
create function t.n(q text) returns bigint language plpgsql security definer as $$ declare v bigint; begin execute q into v; return v; end $$;
create function t.ov() returns jsonb language sql security definer as $$ select public.hr_overview() $$;

-- ---------- A. the owner builds the structure ----------
select t.as_user(t.u('owner'));
select t.ok('owner: adds a department', $q$ select public.hr_save_department(null, 'Sales', 'Selling') $q$);
select t.root();
select set_config('t.dep', (select id::text from public.hr_departments where name = 'Sales'), true);
select t.as_user(t.u('owner'));
select t.ok('owner: adds a position', $q$ select public.hr_save_position(null, current_setting('t.dep')::uuid, 'Sales Officer', 'Sells') $q$);
select t.err('owner: a duplicate department name is refused (any letter case)', $q$ select public.hr_save_department(null, ' sales ') $q$, 'already exists');
select t.err('owner: a one-letter department name is refused', $q$ select public.hr_save_department(null, 'A') $q$, 'department name');
select t.err('owner: a duplicate position in the same department is refused', $q$ select public.hr_save_position(null, current_setting('t.dep')::uuid, 'sales officer') $q$, 'already has a position');
select t.root();
select set_config('t.pos', (select id::text from public.hr_job_positions where title = 'Sales Officer'), true);
select t.as_user(t.u('owner'));
select t.check('owner: the suggested structure adds departments and positions', public.hr_add_suggested_structure() > 20);
select t.check('owner: running the suggested structure again adds nothing', public.hr_add_suggested_structure() = 0);
select t.root();
select t.check('the existing Sales department was reused, not duplicated', (select count(*) from public.hr_departments where lower(name) = 'sales') = 1);
select t.check('the Driver position exists in Logistics', exists (select 1 from public.hr_job_positions p join public.hr_departments d on d.id = p.department_id where d.name = 'Logistics' and p.title = 'Driver'));

-- ---------- B. registration is owner-only ----------
select t.as_user(t.u('mgr'));
select t.err('manager: cannot register an employee', $q$ select public.hr_register_employee('Abebe Kebede') $q$, 'Only the owner');
select t.err('manager: cannot add a department', $q$ select public.hr_save_department(null, 'Secret') $q$, 'Only the owner');
select t.err('manager: cannot read the HR overview', $q$ select public.hr_overview() $q$, 'Only the owner');
select t.as_user(t.u('fin'));
select t.err('finance: cannot register an employee', $q$ select public.hr_register_employee('Abebe Kebede') $q$, 'Only the owner');
select t.as_anon();
select t.err('guest: cannot register an employee', $q$ select public.hr_register_employee('Abebe Kebede') $q$, 'permission denied');
select t.err('guest: cannot read the overview', $q$ select public.hr_overview() $q$, 'permission denied');
select t.as_user(t.u('owner'));
select t.err('owner: a very short name is refused', $q$ select public.hr_register_employee('A') $q$, 'full name');
select t.err('owner: a bad email is refused', $q$ select public.hr_register_employee('Abebe Kebede', null, 'nope') $q$, 'email');
select t.err('owner: a bad phone is refused', $q$ select public.hr_register_employee('Abebe Kebede', '12ab') $q$, 'phone');
select t.err('owner: a supplier account cannot be an employee', $q$ select public.hr_register_employee('Shop Person', null, null, null, null, null, null, t.u('sup')) $q$, 'Supplier accounts');
select t.err('owner: an unknown account is refused', $q$ select public.hr_register_employee('Ghost', null, null, null, null, null, null, gen_random_uuid()) $q$, 'does not exist');
select t.err('owner: a position from another department is refused', $q$ select public.hr_register_employee('Abebe Kebede', null, null, (select id from public.hr_departments where name = 'Finance'), current_setting('t.pos')::uuid) $q$, 'does not belong');
select t.ok('owner: registers an employee with an account', $q$ select set_config('t.e1', public.hr_register_employee('Abebe Kebede', '+251 91 123 4567', 'Abebe@Test.local', current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, null, date '2026-12-01', t.u('emp'), 'Mother', '0911000000')::text, true) $q$);
select t.err('owner: the same account cannot be used for a second employee', $q$ select public.hr_register_employee('Copy Cat', null, null, null, null, null, null, t.u('emp')) $q$, 'already belongs');
select t.ok('owner: registers a driver as an employee', $q$ select set_config('t.e2', public.hr_register_employee('Dawit Driver', '0922000000', null, (select id from public.hr_departments where name = 'Logistics'), (select p.id from public.hr_job_positions p join public.hr_departments d on d.id = p.department_id where d.name = 'Logistics' and p.title = 'Driver'), null, date '2026-12-02', t.u('drv'))::text, true) $q$);
select t.root();
select t.check('new employees start as draft', (select status from public.hr_employees where id = current_setting('t.e1')::uuid) = 'draft');
select t.check('employee numbers look like EMP-0001 and are unique', (select employee_number from public.hr_employees where id = current_setting('t.e1')::uuid) ~ '^EMP-[0-9]{4}$' and (select count(distinct employee_number) from public.hr_employees) = 2);
select t.check('the phone and email were cleaned up', (select phone = '+251911234567' and email = 'abebe@test.local' from public.hr_employees where id = current_setting('t.e1')::uuid));
select t.check('registering wrote a history row and an audit row', (select count(*) from public.hr_employment_history where employee_id = current_setting('t.e1')::uuid) = 1 and (select count(*) from public.hr_audit_logs where action = 'employee_registered') = 2);
select t.check('registering did not switch any account on or off', (select active from public.profiles where id = t.u('emp')));

-- ---------- C. activation, suspension, ending ----------
select t.as_user(t.u('mgr'));
select t.err('manager: cannot activate', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'active') $q$, 'Only the owner');
select t.as_user(t.u('owner'));
select t.err('owner: cannot jump from draft to resigned', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'resigned', 'left') $q$, 'cannot become');
select t.err('owner: an unknown status is refused', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'banana') $q$, 'cannot be set');
select t.ok('owner: activates the employee', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'active') $q$);
select t.root();
select t.check('activation stored who and when', (select activated_at is not null and activated_by = t.u('owner') from public.hr_employees where id = current_setting('t.e1')::uuid));
select t.check('the employee was told', t.n($$select count(*) from public.notifications where kind = 'hr_activated' and user_id = '$$ || t.u('emp') || $$'$$) = 1);
select t.as_user(t.u('owner'));
select t.err('owner: suspending needs a reason', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'suspended') $q$, 'reason');
select t.ok('owner: suspends the employee', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'suspended', 'Under review') $q$);
select t.root();
select t.check('suspension switched the linked account off', not (select active from public.profiles where id = t.u('emp')));
select t.check('suspension kept every record', (select count(*) from public.hr_employees) = 2);
select t.as_user(t.u('owner'));
select t.ok('owner: resumes the employee', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'active') $q$);
select t.root();
select t.check('resuming switched the account back on', (select active from public.profiles where id = t.u('emp')));
select t.as_user(t.u('owner'));
select t.ok('owner: ends the employment (resigned)', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'resigned', 'Moved city') $q$);
select t.err('owner: a resigned record cannot be reopened', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'active') $q$, 'cannot become');
select t.err('owner: a closed record cannot be edited', $q$ select public.hr_update_employee(current_setting('t.e1')::uuid, 'New Name') $q$, 'closed');
select t.ok('owner: archives the resigned record', $q$ select public.hr_set_employee_status(current_setting('t.e1')::uuid, 'archived') $q$);
select t.root();
select t.check('resigning switched the account off and set the end date', not (select active from public.profiles where id = t.u('emp')) and (select ended_on is not null from public.hr_employees where id = current_setting('t.e1')::uuid));
select t.check('status changes wrote history', (select count(*) from public.hr_employment_history where employee_id = current_setting('t.e1')::uuid) = 6);
-- an owner account cannot be switched off through HR, and nobody can switch off their own
select t.as_user(t.u('owner'));
select t.ok('owner: registers an employee record for the owner account', $q$ select set_config('t.eo', public.hr_register_employee('The Owner', null, null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, null, date '2026-01-01', t.u('owner'))::text, true) $q$);
select t.ok('owner: activates their own record', $q$ select public.hr_set_employee_status(current_setting('t.eo')::uuid, 'active') $q$);
select t.err('owner: cannot switch off their own account', $q$ select public.hr_set_employee_status(current_setting('t.eo')::uuid, 'suspended', 'test') $q$, 'own account');
select t.as_user(t.u('sa'));
select t.ok('super admin: is treated as the owner (can register)', $q$ select public.hr_register_employee('Registered By Super') $q$);
select t.ok('super admin: can read the overview', $q$ select public.hr_overview() $q$);

-- ---------- D. changes of position, manager and loops ----------
select t.as_user(t.u('owner'));
select t.ok('owner: activates the driver employee', $q$ select public.hr_set_employee_status(current_setting('t.e2')::uuid, 'active') $q$);
select t.ok('owner: registers a second person', $q$ select set_config('t.e3', public.hr_register_employee('Selam Sales', null, null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, null, date '2026-12-03')::text, true) $q$);
select t.err('owner: a draft cannot be a manager', $q$ select public.hr_update_employee(current_setting('t.e2')::uuid, 'Dawit Driver', '0922000000', null, (select department_id from public.hr_employees where id = current_setting('t.e2')::uuid), (select position_id from public.hr_employees where id = current_setting('t.e2')::uuid), current_setting('t.e3')::uuid, date '2026-12-02') $q$, 'current employee');
select t.ok('owner: activates the second person', $q$ select public.hr_set_employee_status(current_setting('t.e3')::uuid, 'active') $q$);
select t.err('owner: moving a person needs a reason', $q$ select public.hr_update_employee(current_setting('t.e2')::uuid, 'Dawit Driver', '0922000000', null, (select department_id from public.hr_employees where id = current_setting('t.e2')::uuid), (select position_id from public.hr_employees where id = current_setting('t.e2')::uuid), current_setting('t.e3')::uuid, date '2026-12-02') $q$, 'reason');
select t.ok('owner: sets a manager with a reason', $q$ select public.hr_update_employee(current_setting('t.e2')::uuid, 'Dawit Driver', '0922000000', null, (select department_id from public.hr_employees where id = current_setting('t.e2')::uuid), (select position_id from public.hr_employees where id = current_setting('t.e2')::uuid), current_setting('t.e3')::uuid, date '2026-12-02', null, null, 'Reports to Selam', date '2026-12-05') $q$);
select t.err('owner: a reporting loop is refused', $q$ select public.hr_update_employee(current_setting('t.e3')::uuid, 'Selam Sales', null, null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, current_setting('t.e2')::uuid, date '2026-12-03', null, null, 'Loop?') $q$, 'loop');
select t.err('owner: nobody is their own manager', $q$ select public.hr_update_employee(current_setting('t.e3')::uuid, 'Selam Sales', null, null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, current_setting('t.e3')::uuid, date '2026-12-03', null, null, 'Self') $q$, 'own manager');
select t.err('owner: a current employee cannot lose the position', $q$ select public.hr_update_employee(current_setting('t.e3')::uuid, 'Selam Sales', null, null, null, null, null, date '2026-12-03', null, null, 'Remove') $q$, 'needs a department');
select t.root();
select t.check('the change was recorded with its effective date', exists (select 1 from public.hr_employment_history where employee_id = current_setting('t.e2')::uuid and manager_id = current_setting('t.e3')::uuid and effective_from = date '2026-12-05' and reason = 'Reports to Selam'));
select t.as_user(t.u('owner'));
select t.err('owner: a department with people cannot be switched off', $q$ select public.hr_save_department(current_setting('t.dep')::uuid, 'Sales', null, false) $q$, 'still work');
select t.err('owner: a position held by people cannot be switched off', $q$ select public.hr_save_position(current_setting('t.pos')::uuid, current_setting('t.dep')::uuid, 'Sales Officer', null, false) $q$, 'still hold');
select t.ok('owner: links a login account to an employee without one', $q$ select public.hr_link_account(current_setting('t.e3')::uuid, t.u('lone')) $q$);
select t.err('owner: a second link on the same employee is refused', $q$ select public.hr_link_account(current_setting('t.e3')::uuid, t.u('mgr')) $q$, 'already has');

-- ---------- E. what each person can read ----------
select t.as_user(t.u('mgr'));
select t.check('manager: sees no employee rows', (select count(*) from public.hr_employees) = 0);
select t.check('manager: sees no departments', (select count(*) from public.hr_departments) = 0);
select t.err('manager: cannot read the private table', $q$ select * from public.hr_employee_private $q$, 'permission denied');
select t.err('manager: cannot read the HR audit log', $q$ select * from public.hr_audit_logs $q$, 'permission denied');
select t.err('manager: cannot call the detail function', $q$ select public.hr_employee_detail(current_setting('t.e3')::uuid) $q$, 'Only the owner');
select t.as_user(t.u('lone'));
select t.check('an employee sees only their own record', (select count(*) from public.hr_employees) = 1 and (select id from public.hr_employees) = current_setting('t.e3')::uuid);
select t.check('an employee sees only their own history', (select count(*) from public.hr_employment_history) = (select count(*) from public.hr_employment_history where employee_id = current_setting('t.e3')::uuid) and (select count(*) from public.hr_employment_history) > 0);
select t.err('an employee cannot read the private table', $q$ select * from public.hr_employee_private $q$, 'permission denied');
select t.as_anon();
select t.err('a guest cannot read employees', $q$ select * from public.hr_employees $q$, 'permission denied');
select t.as_user(t.u('owner'));
select t.check('owner: the detail view shows the emergency contact', (select public.hr_employee_detail(current_setting('t.e1')::uuid) ->> 'emergency_name') = 'Mother');
select t.check('owner: the overview lists employees, positions, departments and free accounts', (select jsonb_array_length(public.hr_overview() -> 'employees') >= 4 and jsonb_array_length(public.hr_overview() -> 'positions') > 15 and jsonb_array_length(public.hr_overview() -> 'accounts') >= 1));
select t.check('owner: the account list never offers supplier accounts', not exists (select 1 from jsonb_array_elements(public.hr_overview() -> 'accounts') a where a ->> 'role' = 'supplier'));
select t.check('owner: the audit view shows recent actions', jsonb_array_length(public.hr_audit_recent(10)) = 10);

-- ---------- F. nobody can write the tables directly, nothing can be changed or deleted ----------
select t.as_user(t.u('owner'));
select t.err('owner: cannot insert an employee directly', $q$ insert into public.hr_employees (full_name) values ('Direct') $q$, 'permission denied');
select t.err('owner: cannot update an employee directly', $q$ update public.hr_employees set status = 'active' $q$, 'permission denied');
select t.err('owner: cannot delete an employee directly', $q$ delete from public.hr_employees $q$, 'permission denied');
select t.err('owner: cannot write the audit log directly', $q$ insert into public.hr_audit_logs (action, entity, summary) values ('x', 'y', 'z') $q$, 'permission denied');
select t.root();
select t.err('history rows cannot be edited even by the database owner', $q$ update public.hr_employment_history set reason = 'changed' $q$, 'cannot be changed');
select t.err('history rows cannot be deleted', $q$ delete from public.hr_employment_history $q$, 'cannot be changed');
select t.err('audit rows cannot be edited', $q$ update public.hr_audit_logs set summary = 'changed' $q$, 'cannot be changed');
select t.err('audit rows cannot be deleted', $q$ delete from public.hr_audit_logs $q$, 'cannot be changed');
select t.err('the audit log cannot be emptied', $q$ truncate public.hr_audit_logs $q$, 'cannot be changed');
select t.as_user(t.u('mgr'));
select t.err('manager: internal audit helper is not callable', $q$ select public._hr_audit('a', 'b', null, 'c') $q$, 'permission denied');
select t.err('manager: internal history helper is not callable', $q$ select public._hr_history(current_setting('t.e3')::uuid, 'x') $q$, 'permission denied');

-- ---------- G. staff accounts: only the owner changes a role or switches an account ----------
select t.root();
select t.ok('fixture: a staff account is switched off', $q$ update public.profiles set active = false where id = t.u('lone') $q$);
select t.as_user(t.u('mgr'));
select t.err('manager: cannot change a staff role', $q$ update public.profiles set role = 'inventory' where id = t.u('lone') $q$, 'Only the owner');
select t.err('manager: cannot switch a staff account on', $q$ update public.profiles set active = true where id = t.u('lone') $q$, 'Only the owner');
select t.err('manager: cannot switch a staff account off', $q$ update public.profiles set active = false where id = t.u('fin') $q$, 'Only the owner');
select t.ok('manager: can still correct a staff name', $q$ update public.profiles set full_name = 'Lone Worker' where id = t.u('lone') $q$);
select t.root();
select t.check('the staff name changed and the role and status did not', (select full_name = 'Lone Worker' and role::text = 'staff' and not active from public.profiles where id = t.u('lone')));
select t.as_user(t.u('owner'));
select t.ok('owner: can still change a role', $q$ update public.profiles set role = 'inventory' where id = t.u('lone') $q$);
select t.ok('owner: can still switch an account on', $q$ update public.profiles set active = true where id = t.u('lone') $q$);
select t.ok('owner: can still switch an account off', $q$ update public.profiles set active = false where id = t.u('lone') $q$);
select t.as_user(t.u('sa'));
select t.ok('super admin: can still change a role', $q$ update public.profiles set role = 'staff' where id = t.u('lone') $q$);
select t.root();
select t.ok('service role and SQL editor can still change profiles', $q$ update public.profiles set active = true where id = t.u('lone') $q$);


-- ---------- D2. review fixes ----------
select t.as_user(t.u('owner'));
select t.ok('owner: registers a person with no account yet', $q$ select set_config('t.e4', public.hr_register_employee('Hana Helper', null, null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, null, date '2026-12-04')::text, true) $q$);
select t.ok('owner: activates them', $q$ select public.hr_set_employee_status(current_setting('t.e4')::uuid, 'active') $q$);
select t.ok('owner: suspends them', $q$ select public.hr_set_employee_status(current_setting('t.e4')::uuid, 'suspended', 'Checking') $q$);
select t.ok('owner: links a live account to the suspended person', $q$ select public.hr_link_account(current_setting('t.e4')::uuid, t.u('fin')) $q$);
select t.root();
select t.check('the linked login was switched off with the suspension', not (select active from public.profiles where id = t.u('fin')));
select t.as_user(t.u('owner'));
select t.ok('owner: resumes them; the login comes back on', $q$ select public.hr_set_employee_status(current_setting('t.e4')::uuid, 'active') $q$);
select t.root();
select t.check('resuming switched the login on', (select active from public.profiles where id = t.u('fin')));
select t.err('a linked employee account cannot become a supplier account', $q$ update public.profiles set role = 'supplier' where id = t.u('fin') $q$, 'belongs to an employee');
-- a manager who has left must not block editing their reports
select t.as_user(t.u('owner'));
select t.ok('owner: Selam becomes the manager of Hana', $q$ select public.hr_update_employee(current_setting('t.e4')::uuid, 'Hana Helper', null, null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, current_setting('t.e3')::uuid, date '2026-12-04', null, null, 'Team') $q$);
select t.ok('owner: Selam is moved to resigned', $q$ select public.hr_set_employee_status(current_setting('t.e3')::uuid, 'resigned', 'Left') $q$);
select t.ok('owner: Hana can still be edited after her manager left', $q$ select public.hr_update_employee(current_setting('t.e4')::uuid, 'Hana Helper', '0933000000', null, current_setting('t.dep')::uuid, current_setting('t.pos')::uuid, current_setting('t.e3')::uuid, date '2026-12-04') $q$);
select t.err('owner: a NEW manager must still be a current employee', $q$ select public.hr_update_employee(current_setting('t.e2')::uuid, 'Dawit Driver', '0922000000', null, (select department_id from public.hr_employees where id = current_setting('t.e2')::uuid), (select position_id from public.hr_employees where id = current_setting('t.e2')::uuid), current_setting('t.e1')::uuid, date '2026-12-02', null, null, 'x') $q$, 'current employee');

-- ---------- H. security and compatibility ----------
select t.check('security: row level security is on for every HR table', (select bool_and(relrowsecurity) from pg_class where relnamespace = 'public'::regnamespace and relname in ('hr_departments','hr_job_positions','hr_employees','hr_employee_private','hr_employment_history','hr_audit_logs')) and (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'hr\_%' and relkind = 'r') = 6);
select t.check('security: every HR function runs as its owner with a fixed search path', (select bool_and(prosecdef and exists (select 1 from unnest(proconfig) c where c like 'search_path=%')) from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'hr\_%' or proname like '\_hr\_%') and proname <> '_hr_phone'));
select t.check('security: no HR function can be called by a guest', not exists (select 1 from pg_proc p where pronamespace = 'public'::regnamespace and (proname like 'hr\_%' or proname like '\_hr\_%') and has_function_privilege('anon', p.oid, 'execute')));
select t.check('security: money is not involved (no money columns in the HR tables)', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name like 'hr\_%' and data_type in ('numeric', 'real', 'double precision', 'money')));
select t.check('compat: orders, sales and delivery functions are still present', (select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('record_sale', 'assign_delivery', 'place_order', 'driver_complete', 'record_payout')) = 5);
select t.check('compat: the permission check still works', (select public.has_permission('orders.cancel') from (select t.as_user(t.u('owner'))) x));

-- ---------- report ----------
select t.root();
\o
select format('%s  %s%s', case when ok then 'PASS' else 'FAIL' end, name, coalesce('   <- ' || detail, '')) as result from t.results order by n;
select format('%s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as summary from t.results;
do $$ begin if exists (select 1 from t.results where not ok) then raise exception 'HR Phase 1 SQL tests FAILED'; end if; end $$;
rollback;
