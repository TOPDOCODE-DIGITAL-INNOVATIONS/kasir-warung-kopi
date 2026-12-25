-- Jadwal staff: shift per cabang + penugasan per tanggal. Hanya informasi (tidak mengunci
-- login kasir, tidak menghitung gaji). Diatur Owner dari dashboard; kasir hanya membaca
-- lewat tarikan sync (service role), jadi tidak ada kebijakan untuk token sync.
-- Additive: tidak mengubah data yang sudah ada.
begin;

create table public.schedule_shifts (
  id          uuid        primary key default gen_random_uuid(),
  business_id uuid        not null references public.businesses(id) on delete cascade,
  name        text        not null check (length(btrim(name)) between 1 and 40),
  sort_order  integer     not null default 0,
  is_active   boolean     not null default true,
  created_at  timestamptz not null default now(),
  unique (business_id, id)
);
create unique index schedule_shifts_name_idx on public.schedule_shifts(business_id, lower(btrim(name)));

-- Satu baris = satu pegawai pada satu shift di satu tanggal.
create table public.schedule_assignments (
  id                   uuid        primary key default gen_random_uuid(),
  business_id          uuid        not null references public.businesses(id) on delete cascade,
  work_date            date        not null,
  shift_id             uuid        not null,
  employee_id          uuid        not null,
  -- Terisi hanya jika penugasan pernah diganti: pegawai awal & alasannya.
  original_employee_id uuid        references public.employees(id) on delete set null,
  change_reason        text        check (change_reason is null or length(change_reason) <= 200),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (business_id, shift_id) references public.schedule_shifts(business_id, id) on delete cascade,
  foreign key (business_id, employee_id) references public.employees(business_id, id) on delete cascade,
  unique (business_id, work_date, shift_id, employee_id)
);
create index schedule_assignments_date_idx on public.schedule_assignments(business_id, work_date);

alter table public.schedule_shifts enable row level security;
alter table public.schedule_assignments enable row level security;

create policy "owner all schedule_shifts" on public.schedule_shifts
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));

create policy "owner read schedule_assignments" on public.schedule_assignments
  for select to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "owner insert schedule_assignments" on public.schedule_assignments
  for insert to authenticated
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "owner delete schedule_assignments" on public.schedule_assignments
  for delete to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));

revoke all on public.schedule_shifts, public.schedule_assignments from anon, authenticated;
grant select, insert, update, delete on public.schedule_shifts to authenticated;
-- Penggantian pegawai hanya lewat admin_replace_schedule agar riwayatnya selalu tercatat.
grant select, insert, delete on public.schedule_assignments to authenticated;
grant select, insert, update, delete on public.schedule_shifts, public.schedule_assignments to service_role;

-- ---------------------------------------------------------------------------
-- Ganti pegawai pada satu penugasan. Pegawai awal dipertahankan lewat penggantian
-- berulang; mengembalikan ke pegawai awal menghapus tanda "diganti".
-- ---------------------------------------------------------------------------
create function public.admin_replace_schedule(
  p_business uuid, p_assignment uuid, p_employee uuid, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  cur public.schedule_assignments;
  emp public.employees;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  other_shifts integer;
  origin uuid;
begin
  if owner is null or not exists (select 1 from public.businesses where id = p_business and owner_id = owner) then
    raise exception 'Cabang tidak dapat diakses.';
  end if;
  if length(coalesce(clean_reason, '')) > 200 then raise exception 'Alasan maksimal 200 karakter.'; end if;

  select * into cur from public.schedule_assignments where id = p_assignment and business_id = p_business for update;
  if not found then raise exception 'Jadwal tidak ditemukan. Muat ulang halaman.'; end if;
  select * into emp from public.employees where id = p_employee and business_id = p_business;
  if not found then raise exception 'Pegawai pengganti tidak ditemukan pada cabang aktif.'; end if;
  if not emp.is_active then raise exception '% sudah nonaktif.', emp.name; end if;
  if emp.id = cur.employee_id then raise exception 'Pegawai pengganti sama dengan yang sudah dijadwalkan.'; end if;
  if exists (select 1 from public.schedule_assignments where business_id = p_business and work_date = cur.work_date
             and shift_id = cur.shift_id and employee_id = p_employee) then
    raise exception '% sudah terjadwal di shift ini.', emp.name;
  end if;

  origin := coalesce(cur.original_employee_id, cur.employee_id);
  if p_employee = origin then
    update public.schedule_assignments set employee_id = p_employee, original_employee_id = null,
      change_reason = null, updated_at = now() where id = p_assignment;
  else
    update public.schedule_assignments set employee_id = p_employee, original_employee_id = origin,
      change_reason = clean_reason, updated_at = now() where id = p_assignment;
  end if;

  select count(*) into other_shifts from public.schedule_assignments
    where business_id = p_business and work_date = cur.work_date and employee_id = p_employee and id <> p_assignment;
  return jsonb_build_object('id', p_assignment, 'overlap', other_shifts > 0);
end $$;

revoke all on function public.admin_replace_schedule(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.admin_replace_schedule(uuid, uuid, uuid, text) to authenticated;

commit;
