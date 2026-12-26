-- Execute with psql -v ON_ERROR_STOP=1. No fixture survives this transaction.
begin;
create function pg_temp.assert_true(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; raise notice 'PASS: %',message; end $$;
create function pg_temp.rejects(statement text,message text) returns void language plpgsql as $$
declare rejected boolean:=false;
begin begin execute statement; exception when others then rejected:=true; end;
  perform pg_temp.assert_true(rejected,message);
end $$;

insert into auth.users(id,email) values
 ('b9100000-0000-0000-0000-000000000001','sched-owner@example.invalid'),
 ('b9100000-0000-0000-0000-000000000002','sched-other@example.invalid');
insert into public.businesses(id,owner_id,name) values
 ('b9200000-0000-0000-0000-000000000001','b9100000-0000-0000-0000-000000000001','Sched fixture'),
 ('b9200000-0000-0000-0000-000000000002','b9100000-0000-0000-0000-000000000002','Other owner');
insert into public.employees(id,business_id,name) values
 ('b9300000-0000-0000-0000-000000000001','b9200000-0000-0000-0000-000000000001','Andi'),
 ('b9300000-0000-0000-0000-000000000002','b9200000-0000-0000-0000-000000000001','Budi'),
 ('b9300000-0000-0000-0000-000000000003','b9200000-0000-0000-0000-000000000001','Citra'),
 ('b9300000-0000-0000-0000-000000000004','b9200000-0000-0000-0000-000000000001','Dewi'),
 ('b9300000-0000-0000-0000-000000000005','b9200000-0000-0000-0000-000000000002','Foreign');
update public.employees set is_active=false where id='b9300000-0000-0000-0000-000000000004';
insert into public.schedule_shifts(id,business_id,name) values
 ('b9400000-0000-0000-0000-000000000001','b9200000-0000-0000-0000-000000000001','Pagi'),
 ('b9400000-0000-0000-0000-000000000002','b9200000-0000-0000-0000-000000000001','Siang'),
 ('b9400000-0000-0000-0000-000000000003','b9200000-0000-0000-0000-000000000002','Pagi');

set local role authenticated;
select set_config('request.jwt.claim.sub','b9100000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"b9100000-0000-0000-0000-000000000001","role":"authenticated"}',true);

select pg_temp.assert_true((select count(*)=2 from public.schedule_shifts),'owner only sees own shifts');
select pg_temp.rejects($$insert into public.schedule_shifts(business_id,name) values('b9200000-0000-0000-0000-000000000001',' pagi ')$$,'duplicate shift name is rejected (case/space-insensitive)');
select pg_temp.rejects($$insert into public.schedule_shifts(business_id,name) values('b9200000-0000-0000-0000-000000000002','Malam')$$,'owner cannot add shift to foreign branch');

insert into public.schedule_assignments(id,business_id,work_date,shift_id,employee_id) values
 ('b9500000-0000-0000-0000-000000000001','b9200000-0000-0000-0000-000000000001','2026-12-28','b9400000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000001');
select pg_temp.assert_true((select count(*)=1 from public.schedule_assignments),'owner can assign');
select pg_temp.rejects($$insert into public.schedule_assignments(business_id,work_date,shift_id,employee_id) values
 ('b9200000-0000-0000-0000-000000000001','2026-12-28','b9400000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000001')$$,'same person twice in same shift/date is rejected');
-- Same person in two shifts on one day is allowed.
insert into public.schedule_assignments(id,business_id,work_date,shift_id,employee_id) values
 ('b9500000-0000-0000-0000-000000000002','b9200000-0000-0000-0000-000000000001','2026-12-28','b9400000-0000-0000-0000-000000000002','b9300000-0000-0000-0000-000000000001');
select pg_temp.assert_true((select count(*)=2 from public.schedule_assignments),'one person may take several shifts a day');
select pg_temp.rejects($$insert into public.schedule_assignments(business_id,work_date,shift_id,employee_id) values
 ('b9200000-0000-0000-0000-000000000001','2026-12-29','b9400000-0000-0000-0000-000000000003','b9300000-0000-0000-0000-000000000001')$$,'shift from another branch is rejected');
select pg_temp.rejects($$insert into public.schedule_assignments(business_id,work_date,shift_id,employee_id) values
 ('b9200000-0000-0000-0000-000000000001','2026-12-29','b9400000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000005')$$,'employee from another branch is rejected');
select pg_temp.rejects($$update public.schedule_assignments set employee_id='b9300000-0000-0000-0000-000000000002' where id='b9500000-0000-0000-0000-000000000001'$$,'owner cannot update assignment directly');

-- Replace keeps history.
select pg_temp.assert_true((select (public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000002','Sakit')->>'overlap')::boolean=false),'replace reports no overlap');
select pg_temp.assert_true((select employee_id='b9300000-0000-0000-0000-000000000002' and original_employee_id='b9300000-0000-0000-0000-000000000001' and change_reason='Sakit'
  from public.schedule_assignments where id='b9500000-0000-0000-0000-000000000001'),'replace stores original and reason');
select public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000003','Izin');
select pg_temp.assert_true((select original_employee_id='b9300000-0000-0000-0000-000000000001' and employee_id='b9300000-0000-0000-0000-000000000003'
  from public.schedule_assignments where id='b9500000-0000-0000-0000-000000000001'),'second replace keeps the very first employee as original');
select public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000001',null);
select pg_temp.assert_true((select original_employee_id is null and change_reason is null and employee_id='b9300000-0000-0000-0000-000000000001'
  from public.schedule_assignments where id='b9500000-0000-0000-0000-000000000001'),'returning to the original clears the replaced mark');
select pg_temp.assert_true((select (public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000002','b9300000-0000-0000-0000-000000000002',null)->>'overlap')::boolean=false),'replacement without another shift has no overlap');
select pg_temp.assert_true((select (public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000002',null)->>'overlap')::boolean),'replacement already working another shift that day reports overlap (warn only)');
select pg_temp.rejects($$select public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000002',null)$$,'replacing with the same employee is rejected');
select pg_temp.rejects($$select public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000004',null)$$,'inactive replacement is rejected');
select pg_temp.rejects($$select public.admin_replace_schedule('b9200000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000005',null)$$,'foreign-branch replacement is rejected');
select pg_temp.rejects($$select public.admin_replace_schedule('b9200000-0000-0000-0000-000000000002','b9500000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000005',null)$$,'foreign branch is rejected');

-- Other owner sees nothing.
select set_config('request.jwt.claim.sub','b9100000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"b9100000-0000-0000-0000-000000000002","role":"authenticated"}',true);
select pg_temp.assert_true((select count(*)=0 from public.schedule_assignments),'other owner cannot read assignments');
select pg_temp.assert_true((select count(*)=1 from public.schedule_shifts),'other owner only sees own shifts');

reset role;
-- Deleting an employee removes their assignments; deleting a shift removes its assignments.
delete from public.employees where id='b9300000-0000-0000-0000-000000000002';
select pg_temp.assert_true((select count(*)=0 from public.schedule_assignments where business_id='b9200000-0000-0000-0000-000000000001'),'deleting an employee cascades their assignments');
insert into public.schedule_assignments(business_id,work_date,shift_id,employee_id) values
 ('b9200000-0000-0000-0000-000000000001','2026-12-30','b9400000-0000-0000-0000-000000000001','b9300000-0000-0000-0000-000000000003');
delete from public.schedule_shifts where id='b9400000-0000-0000-0000-000000000001';
select pg_temp.assert_true((select count(*)=0 from public.schedule_assignments where business_id='b9200000-0000-0000-0000-000000000001'),'deleting a shift cascades its assignments');
rollback;
