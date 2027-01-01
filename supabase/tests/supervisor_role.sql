-- Verifikasi isolasi data privat & hak akses operasional role Supervisor di level RLS Postgres.
begin;

create or replace function pg_temp.assert_true(cond boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', msg; end if;
  raise notice 'PASS: %', msg;
end $$;

create or replace function pg_temp.rejects(stmt text, msg text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL (expected error): %', msg;
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS: % (%)', msg, sqlerrm;
end $$;

insert into auth.users(id, email, raw_app_meta_data) values
  ('c1000000-0000-0000-0000-000000000001', 'owner-sup-test@test.local', '{"platform_role":"owner","account_status":"active"}'::jsonb),
  ('c1000000-0000-0000-0000-000000000002', 'sup-test@test.local', '{"platform_role":"supervisor","account_status":"active"}'::jsonb);

insert into public.businesses(id, owner_id, name, sync_token) values
  ('c2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Cabang Ditugaskan', 'secret-token-assigned'),
  ('c2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'Cabang Lain', 'secret-token-other');

insert into public.business_supervisors(owner_id, business_id, supervisor_id, supervisor_name, supervisor_email, is_active) values
  ('c1000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'Siti Supervisor', 'sup-test@test.local', true);

insert into public.employees(id, business_id, name, job_title, base_salary) values
  ('c3000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Budi', 'Barista', 3500000),
  ('c3000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000001', 'Ani', 'Kasir', 3200000);

insert into public.transactions(business_id, id, created_at, grand_total, status) values
  ('c2000000-0000-0000-0000-000000000001', 'TX-PRIV-1', now(), 50000, 'completed');

insert into public.expenses(business_id, id, scope, date, category, amount) values
  ('c2000000-0000-0000-0000-000000000001', 'EXP-PRIV-1', 'daily', '2027-01-01', 'Gas', 20000);

insert into public.schedule_shifts(id, business_id, name) values
  ('c4000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Pagi');

-- Simulasikan sesi Supervisor aktif
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-000000000002","email":"sup-test@test.local","app_metadata":{"platform_role":"supervisor","account_status":"active"},"user_metadata":{"name":"Siti Supervisor"}}', true);

-- 1. Data privat Owner HARUS 0 baris
select pg_temp.assert_true((select count(*) = 0 from public.businesses), 'supervisor cannot read raw businesses table (sync_token protected)');
select pg_temp.assert_true((select count(*) = 0 from public.employees), 'supervisor cannot read raw employees table (base_salary protected)');
select pg_temp.assert_true((select count(*) = 0 from public.transactions), 'supervisor cannot read transactions (omzet protected)');
select pg_temp.assert_true((select count(*) = 0 from public.expenses), 'supervisor cannot read expenses');
select pg_temp.assert_true((select count(*) = 0 from public.salary_payments), 'supervisor cannot read salary_payments');
select pg_temp.assert_true((select count(*) = 0 from public.manual_summaries), 'supervisor cannot read manual_summaries');

-- 2. RPC aman hanya menampilkan cabang yang ditugaskan
select pg_temp.assert_true((select count(*) = 1 from public.accessible_businesses() where id = 'c2000000-0000-0000-0000-000000000001'), 'supervisor sees only assigned branch');
select pg_temp.assert_true((select count(*) = 2 from public.schedule_branch_employees('c2000000-0000-0000-0000-000000000001')), 'supervisor reads schedule employees without salary');
select pg_temp.assert_true((select count(*) = 0 from public.schedule_branch_employees('c2000000-0000-0000-0000-000000000002')), 'supervisor cannot read unassigned branch employees');

-- 3. Supervisor bisa kelola jadwal di cabang yang ditugaskan dan ditolak di cabang lain
insert into public.schedule_assignments(id, business_id, work_date, shift_id, employee_id) values
  ('c5000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', '2027-01-02', 'c4000000-0000-0000-0000-000000000001', 'c3000000-0000-0000-0000-000000000001');
select pg_temp.assert_true((select count(*) = 1 from public.schedule_assignments), 'supervisor can insert schedule assignment');
select public.admin_replace_schedule('c2000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'c3000000-0000-0000-0000-000000000002', 'Sakit');
select pg_temp.assert_true((select employee_id = 'c3000000-0000-0000-0000-000000000002' from public.schedule_assignments where id = 'c5000000-0000-0000-0000-000000000001'), 'supervisor can replace schedule');
select pg_temp.rejects($$insert into public.schedule_shifts(business_id, name) values ('c2000000-0000-0000-0000-000000000002', 'Malam')$$, 'supervisor cannot add shift to unassigned branch');

-- 4. Supervisor bisa kelola supplier milik Owner cabang yang ditugaskan
insert into public.suppliers(owner_id, name) values ('c1000000-0000-0000-0000-000000000001', 'Supplier Kopi');
select pg_temp.assert_true((select count(*) = 1 from public.suppliers where name = 'Supplier Kopi'), 'supervisor can manage owner suppliers');

-- 5. Supervisor bisa update pos_config cabang yang ditugaskan, ditolak di cabang lain
select pg_temp.assert_true(public.update_branch_pos_config('c2000000-0000-0000-0000-000000000001', null, '{"products":[],"categories":[],"cashiers":[],"settings":{}}'::jsonb), 'supervisor can update pos_config on assigned branch');
select pg_temp.rejects($$select public.update_branch_pos_config('c2000000-0000-0000-0000-000000000002', null, '{}'::jsonb)$$, 'supervisor cannot update pos_config on unassigned branch');

rollback;
