'use server'

import { assertWritable } from '@/lib/billing/owner-billing'
import { revalidatePath } from 'next/cache'
import { unstable_rethrow } from 'next/navigation'
import { requireBusinessContext } from '@/lib/business-context'
import { validDate, validateReason, validateShiftName } from './domain'
import type { ScheduleActionResult } from './types'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Jadwal juga dipakai sebagai estimasi hari masuk di halaman Gaji.
const refresh = () => { revalidatePath('/dashboard/schedule'); revalidatePath('/dashboard/payroll') }

function fail(error: unknown, fallback: string): ScheduleActionResult {
  unstable_rethrow(error)
  return { success: false, message: error instanceof Error ? error.message : fallback }
}

const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
function uuid(value: string, message: string) { if (!UUID_RE.test(value)) throw new Error(message); return value }

/** Tambah atau ubah nama shift. `id` kosong = shift baru. */
export async function saveShift(form: FormData): Promise<ScheduleActionResult> {
  try {
    await assertWritable()
    const business = field(form, 'business_id'), id = field(form, 'id'), name = validateShiftName(form.get('name'))
    const { supabase } = await requireBusinessContext(business)
    if (id) {
      const { data, error } = await supabase.from('schedule_shifts').update({ name }).eq('id', uuid(id, 'Shift tidak valid.')).eq('business_id', business).select('id')
      if (error) throw new Error(error.code === '23505' ? 'Nama shift sudah dipakai.' : 'Shift belum berhasil diubah.')
      if (!data?.length) throw new Error('Shift tidak ditemukan di cabang aktif. Muat ulang halaman.')
    } else {
      const { data: last } = await supabase.from('schedule_shifts').select('sort_order').eq('business_id', business)
        .order('sort_order', { ascending: false }).limit(1)
      const { error } = await supabase.from('schedule_shifts').insert({ business_id: business, name, sort_order: (last?.[0]?.sort_order ?? -1) + 1 })
      if (error) throw new Error(error.code === '23505' ? 'Nama shift sudah dipakai.' : 'Shift belum berhasil ditambahkan.')
    }
    refresh()
    return { success: true, message: id ? 'Shift diperbarui.' : 'Shift ditambahkan.' }
  } catch (error) { return fail(error, 'Shift belum berhasil disimpan.') }
}

/** Hapus shift beserta seluruh penugasannya. */
export async function deleteShift(form: FormData): Promise<ScheduleActionResult> {
  try {
    await assertWritable()
    const business = field(form, 'business_id'), id = uuid(field(form, 'id'), 'Shift tidak valid.')
    const { supabase } = await requireBusinessContext(business)
    const { error } = await supabase.from('schedule_shifts').delete().eq('id', id).eq('business_id', business)
    if (error) throw new Error('Shift belum berhasil dihapus.')
    refresh()
    return { success: true, message: 'Shift dan jadwalnya dihapus.' }
  } catch (error) { return fail(error, 'Shift belum berhasil dihapus.') }
}

/** Jadwalkan pegawai pada satu shift di satu tanggal. Bentrok antar-shift hanya diberi peringatan. */
export async function assignSchedule(form: FormData): Promise<ScheduleActionResult> {
  try {
    await assertWritable()
    const business = field(form, 'business_id'), date = field(form, 'work_date')
    const shift = uuid(field(form, 'shift_id'), 'Shift tidak valid.'), employee = uuid(field(form, 'employee_id'), 'Pilih pegawai terlebih dahulu.')
    if (!validDate(date)) throw new Error('Tanggal tidak valid.')
    const { supabase } = await requireBusinessContext(business)
    const { data: emp } = await supabase.from('employees').select('name,is_active').eq('id', employee).eq('business_id', business).maybeSingle()
    if (!emp) throw new Error('Pegawai tidak ditemukan di cabang aktif.')
    if (!emp.is_active) throw new Error(`${emp.name} sudah nonaktif.`)
    const { error } = await supabase.from('schedule_assignments').insert({ business_id: business, work_date: date, shift_id: shift, employee_id: employee })
    if (error) throw new Error(error.code === '23505' ? `${emp.name} sudah terjadwal di shift ini.` : 'Jadwal belum berhasil disimpan.')
    const { count } = await supabase.from('schedule_assignments').select('id', { count: 'exact', head: true })
      .eq('business_id', business).eq('work_date', date).eq('employee_id', employee)
    refresh()
    return { success: true, message: count && count > 1 ? `${emp.name} dijadwalkan. Perhatian: ia juga bertugas di shift lain pada hari ini.` : `${emp.name} dijadwalkan.` }
  } catch (error) { return fail(error, 'Jadwal belum berhasil disimpan.') }
}

export async function removeSchedule(form: FormData): Promise<ScheduleActionResult> {
  try {
    await assertWritable()
    const business = field(form, 'business_id'), id = uuid(field(form, 'id'), 'Jadwal tidak valid.')
    const { supabase } = await requireBusinessContext(business)
    const { error } = await supabase.from('schedule_assignments').delete().eq('id', id).eq('business_id', business)
    if (error) throw new Error('Jadwal belum berhasil dihapus.')
    refresh()
    return { success: true, message: 'Jadwal dihapus.' }
  } catch (error) { return fail(error, 'Jadwal belum berhasil dihapus.') }
}

/** Ganti pegawai pada penugasan (mis. sakit); pegawai awal dan alasannya tersimpan. */
export async function replaceSchedule(form: FormData): Promise<ScheduleActionResult> {
  try {
    await assertWritable()
    const business = field(form, 'business_id'), id = uuid(field(form, 'id'), 'Jadwal tidak valid.')
    const employee = uuid(field(form, 'employee_id'), 'Pilih pegawai pengganti.'), reason = validateReason(form.get('reason'))
    const { supabase } = await requireBusinessContext(business)
    const { data, error } = await supabase.rpc('admin_replace_schedule', { p_business: business, p_assignment: id, p_employee: employee, p_reason: reason })
    if (error) throw new Error(error.message)
    refresh()
    return { success: true, message: data?.overlap ? 'Pegawai diganti. Perhatian: pengganti juga bertugas di shift lain pada hari ini.' : 'Pegawai diganti.' }
  } catch (error) { return fail(error, 'Pegawai belum berhasil diganti.') }
}
