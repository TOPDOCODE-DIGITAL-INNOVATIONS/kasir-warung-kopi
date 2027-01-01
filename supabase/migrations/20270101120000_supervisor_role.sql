-- Role Supervisor Dashboard: akun operasional yang dibuat oleh Owner dan ditugaskan ke
-- satu atau beberapa cabang tertentu.
-- Supervisor dapat mengelola: Produk & Stok (termasuk HPP & opname), Supplier (tanpa riwayat
-- transaksi/nominal pembelian), User Kasir (POS, non-Owner), Jadwal Staff (tanpa nominal gaji),
-- dan Status Sinkronisasi.
-- Data privat Owner tetap tertutup penuh di level RLS: businesses.sync_token, employees.base_salary,
-- transactions, expenses, manual_summaries, capital_entries, salary_payments, dan billing.
-- Additive: tidak mengubah data atau kebijakan Owner yang sudah ada.
begin;

-- ---------------------------------------------------------------------------
-- Penugasan Supervisor ke cabang tertentu milik Owner.
-- ---------------------------------------------------------------------------
create table public.business_supervisors (
  id               uuid        primary key default gen_random_uuid(),
  owner_id         uuid        not null references auth.users(id) on delete cascade,
  business_id      uuid        not null,
  supervisor_id    uuid        not null references auth.users(id) on delete cascade,
  supervisor_name  text        not null check (length(btrim(supervisor_name)) between 1 and 100),
  supervisor_email text        not null check (length(btrim(supervisor_email)) between 3 and 254),
  is_active        boolean     not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (business_id, owner_id) references public.businesses(id, owner_id) on delete cascade,
  unique (business_id, supervisor_id)
);

create index business_supervisors_supervisor_idx on public.business_supervisors(supervisor_id, is_active);
create index business_supervisors_owner_idx on public.business_supervisors(owner_id, supervisor_id);

alter table public.business_supervisors enable row level security;

create policy "owner all business_supervisors" on public.business_supervisors
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "supervisor read own memberships" on public.business_supervisors
  for select to authenticated
  using (supervisor_id = (select auth.uid()) and is_active = true);

revoke all on public.business_supervisors from anon, authenticated;
grant select, insert, update, delete on public.business_supervisors to authenticated;
grant select, insert, update, delete on public.business_supervisors to service_role;

-- ---------------------------------------------------------------------------
-- Helper otorisasi cabang (security definer, search_path kosong agar bebas rekursi RLS).
-- ---------------------------------------------------------------------------
create or replace function public.is_branch_supervisor(p_business uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and p_business is not null
    and coalesce(auth.jwt()->'app_metadata'->>'platform_role', '') = 'supervisor'
    and coalesce(auth.jwt()->'app_metadata'->>'account_status', 'active') = 'active'
    and exists (
      select 1
      from public.business_supervisors bs
      where bs.business_id = p_business
        and bs.supervisor_id = auth.uid()
        and bs.is_active = true
    );
$$;

create or replace function public.is_owner_of_supervisor(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and p_owner is not null
    and coalesce(auth.jwt()->'app_metadata'->>'platform_role', '') = 'supervisor'
    and coalesce(auth.jwt()->'app_metadata'->>'account_status', 'active') = 'active'
    and exists (
      select 1
      from public.business_supervisors bs
      where bs.owner_id = p_owner
        and bs.supervisor_id = auth.uid()
        and bs.is_active = true
    );
$$;

create or replace function public.branch_owner_id(p_business uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.owner_id
  from public.businesses b
  where b.id = p_business
    and (
      b.owner_id = auth.uid()
      or public.is_branch_supervisor(b.id)
    )
  limit 1;
$$;

create or replace function public.can_manage_branch(p_business uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.branch_owner_id(p_business) is not null;
$$;

revoke all on function public.is_branch_supervisor(uuid) from public, anon;
revoke all on function public.is_owner_of_supervisor(uuid) from public, anon;
revoke all on function public.branch_owner_id(uuid) from public, anon;
revoke all on function public.can_manage_branch(uuid) from public, anon;
grant execute on function public.is_branch_supervisor(uuid) to authenticated;
grant execute on function public.is_owner_of_supervisor(uuid) to authenticated;
grant execute on function public.branch_owner_id(uuid) to authenticated;
grant execute on function public.can_manage_branch(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RPC aman untuk data cabang & daftar pegawai jadwal:
-- * accessible_businesses() TIDAK pernah mengembalikan sync_token.
-- * schedule_branch_employees() TIDAK pernah mengembalikan base_salary / catatan gaji.
-- * update_branch_pos_config() menyimpan pos_config dengan optimistic locking.
-- ---------------------------------------------------------------------------
create or replace function public.accessible_businesses()
returns table (
  id uuid,
  name text,
  owner_id uuid,
  last_synced_at timestamptz,
  last_device_code text,
  pos_config_updated_at timestamptz,
  pos_config jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.name, b.owner_id, b.last_synced_at, b.last_device_code, b.pos_config_updated_at, b.pos_config
  from public.businesses b
  where b.owner_id = auth.uid()
     or public.is_branch_supervisor(b.id)
  order by b.created_at, b.id;
$$;

create or replace function public.update_branch_pos_config(
  p_business uuid,
  p_expected_version timestamptz,
  p_config jsonb,
  p_updated_at timestamptz default clock_timestamp()
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_id uuid;
begin
  if not public.can_manage_branch(p_business) then
    raise exception 'Cabang tidak dapat diakses.';
  end if;
  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    raise exception 'Konfigurasi kasir tidak valid.';
  end if;

  update public.businesses
  set pos_config = p_config,
      pos_config_updated_at = coalesce(p_updated_at, clock_timestamp())
  where id = p_business
    and pos_config_updated_at is not distinct from p_expected_version
  returning id into updated_id;

  return updated_id is not null;
end $$;

create or replace function public.schedule_branch_employees(p_business uuid)
returns table (
  id uuid,
  name text,
  job_title text,
  is_active boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.name, e.job_title, e.is_active
  from public.employees e
  where e.business_id = p_business
    and public.can_manage_branch(p_business)
  order by e.name;
$$;

revoke all on function public.accessible_businesses() from public, anon;
revoke all on function public.update_branch_pos_config(uuid, timestamptz, jsonb, timestamptz) from public, anon;
revoke all on function public.schedule_branch_employees(uuid) from public, anon;
grant execute on function public.accessible_businesses() to authenticated;
grant execute on function public.update_branch_pos_config(uuid, timestamptz, jsonb, timestamptz) to authenticated;
grant execute on function public.schedule_branch_employees(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Kebijakan RLS operasional untuk Supervisor (terbatas pada cabang yang ditugaskan).
-- Tabel finansial & privat TIDAK ditambah policy apa pun.
-- ---------------------------------------------------------------------------
create policy "supervisor manage products" on public.products
  for all to authenticated
  using (public.is_branch_supervisor(business_id))
  with check (public.is_branch_supervisor(business_id) and owner_id = public.branch_owner_id(business_id));

create policy "supervisor manage item_units" on public.item_units
  for all to authenticated
  using (exists (
    select 1 from public.products p
    where p.inventory_id = product_id and public.is_branch_supervisor(p.business_id)
  ))
  with check (exists (
    select 1 from public.products p
    where p.inventory_id = product_id and public.is_branch_supervisor(p.business_id) and owner_id = p.owner_id
  ));

create policy "supervisor read recipes" on public.recipes
  for select to authenticated
  using (public.is_branch_supervisor(business_id));

create policy "supervisor manage suppliers" on public.suppliers
  for all to authenticated
  using (public.is_owner_of_supervisor(owner_id))
  with check (public.is_owner_of_supervisor(owner_id));

create policy "supervisor read stock adjustments" on public.stock_adjustments
  for select to authenticated
  using (public.is_branch_supervisor(business_id));

create policy "supervisor read stock lines" on public.stock_adjustment_lines
  for select to authenticated
  using (public.is_branch_supervisor(business_id));

create policy "supervisor all schedule_shifts" on public.schedule_shifts
  for all to authenticated
  using (public.is_branch_supervisor(business_id))
  with check (public.is_branch_supervisor(business_id));

create policy "supervisor read schedule_assignments" on public.schedule_assignments
  for select to authenticated
  using (public.is_branch_supervisor(business_id));

create policy "supervisor insert schedule_assignments" on public.schedule_assignments
  for insert to authenticated
  with check (public.is_branch_supervisor(business_id));

create policy "supervisor delete schedule_assignments" on public.schedule_assignments
  for delete to authenticated
  using (public.is_branch_supervisor(business_id));

create policy "supervisor read sync_events" on public.sync_events
  for select to authenticated
  using (public.is_branch_supervisor(business_id));

create policy "supervisor upload product photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
    and public.is_branch_supervisor(((storage.foldername(name))[2])::uuid)
    and (storage.foldername(name))[1] = public.branch_owner_id(((storage.foldername(name))[2])::uuid)::text
  );

create policy "supervisor read product photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'product-images'
    and array_length(storage.foldername(name), 1) >= 2
    and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
    and public.is_branch_supervisor(((storage.foldername(name))[2])::uuid)
  );

-- ---------------------------------------------------------------------------
-- Perbarui RPC operasional agar menerima Owner maupun Supervisor aktif cabang.
-- ---------------------------------------------------------------------------
create or replace function public.admin_record_stock(
  p_business uuid,
  p_operation uuid,
  p_lines jsonb,
  p_note text default ''
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  owner uuid := public.branch_owner_id(p_business);
  payload jsonb;
  previous public.stock_adjustments;
  item jsonb;
  p public.products;
  qty numeric;
  after_qty numeric;
  mode text;
  reason text;
  stamp timestamptz := clock_timestamp();
begin
  if actor is null or owner is null then raise exception 'Cabang tidak dapat diakses.'; end if;
  if p_operation is null or jsonb_typeof(p_lines) <> 'array' or p_lines is null then raise exception 'Data perubahan stok tidak valid.'; end if;
  if jsonb_array_length(p_lines) not between 1 and 1000 or length(coalesce(p_note, '')) > 500 then raise exception 'Isi 1 sampai 1000 produk dan catatan maksimal 500 karakter.'; end if;
  payload := jsonb_build_object('lines', p_lines, 'note', coalesce(p_note, ''));
  perform pg_advisory_xact_lock(hashtextextended(p_operation::text, 0));
  select * into previous from public.stock_adjustments where id = p_operation;
  if found then
    if previous.owner_id <> owner or previous.business_id <> p_business or previous.request <> payload then raise exception 'Identitas operasi sudah digunakan dengan data berbeda.'; end if;
    return jsonb_build_object('id', p_operation, 'replayed', true);
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x group by x->>'product_id' having count(*) > 1) then raise exception 'Satu produk hanya boleh muncul sekali dalam satu opname.'; end if;
  perform 1 from public.products where business_id = p_business and owner_id = owner
    and inventory_id in (select (x->>'product_id')::uuid from jsonb_array_elements(p_lines) x) order by inventory_id for update;
  insert into public.stock_adjustments(id, business_id, owner_id, created_by, created_by_name, note, request)
    values(p_operation, p_business, owner, actor, left(coalesce(auth.jwt()->'user_metadata'->>'name', auth.jwt()->>'email', 'Owner'), 150), coalesce(p_note, ''), payload);
  for item in select value from jsonb_array_elements(p_lines) loop
    select * into p from public.products where inventory_id = (item->>'product_id')::uuid and business_id = p_business and owner_id = owner;
    if not found or not p.is_active then raise exception 'Produk tidak ditemukan pada cabang aktif.'; end if;
    if p.stock < 0 then raise exception '%: pelacakan stok tidak aktif.', p.name; end if;
    if p.raw #>> '{_inventory,pending}' is not null then raise exception '%: selesaikan pembelian tertunda terlebih dahulu.', p.name; end if;
    if nullif(item->>'version', '') is null or p.updated_at is distinct from (item->>'version')::timestamptz then raise exception '% sudah berubah. Muat ulang sebelum menyimpan.', p.name; end if;
    mode := item->>'mode';
    reason := btrim(coalesce(item->>'reason', ''));
    if mode is null or mode not in ('count', 'usage', 'damage', 'addition') or length(reason) > 500 then raise exception 'Jenis pencatatan atau alasan tidak valid.'; end if;
    if mode <> 'count' and reason = '' then raise exception 'Alasan wajib diisi untuk pemakaian, kerusakan, atau penambahan.'; end if;
    qty := inventory_private.admin_number(item->>'quantity', 'Jumlah', mode <> 'count');
    after_qty := case mode when 'count' then qty when 'addition' then p.stock + qty else p.stock - qty end;
    if after_qty < 0 or after_qty > 999999999 then raise exception '%: stok akhir di luar batas yang diperbolehkan.', p.name; end if;
    insert into public.stock_adjustment_lines(adjustment_id, business_id, owner_id, product_id, product_name, unit_code, mode, quantity, before_stock, after_stock, reason)
      select p_operation, p_business, owner, p.inventory_id, p.name, u.code, mode, qty, p.stock, after_qty, coalesce(nullif(reason, ''), 'Hitung fisik') from public.units u where u.id = p.base_unit_id;
    update public.products set stock = after_qty, stock_updated_at = stamp where inventory_id = p.inventory_id;
  end loop;
  return jsonb_build_object('id', p_operation, 'replayed', false);
end $$;

create or replace function public.admin_replace_schedule(
  p_business uuid, p_assignment uuid, p_employee uuid, p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.schedule_assignments;
  emp public.employees;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  other_shifts integer;
  origin uuid;
begin
  if not public.can_manage_branch(p_business) then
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

commit;
