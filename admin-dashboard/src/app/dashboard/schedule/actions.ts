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
    const { supabase, isSupervisor } = await requireBusinessContext(business)
    const { data: emps } = isSupervisor
      ? await supabase.rpc('schedule_branch_employees', { p_business: business })
      : await supabase.from('employees').select('id,name,is_active').eq('id', employee).eq('business_id', business)
    const emp = ((emps ?? []) as { id: string; name: string; is_active: boolean }[]).find(e => e.id === employee)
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

type BatchPayload = {
  additions?: { work_date?: unknown; shift_id?: unknown; employee_id?: unknown }[]
  removals?: unknown[]
  replacements?: { id?: unknown; employee_id?: unknown; reason?: unknown }[]
}

const MAX_BATCH_CHANGES = 500

/** Simpan banyak perubahan jadwal sekaligus (hapus, ganti, tambah) dalam satu permintaan. */
export async function saveScheduleBatch(form: FormData): Promise<ScheduleActionResult> {
  try {
    await assertWritable()
    const business = field(form, 'business_id')
    const raw = field(form, 'changes')
    if (!raw) throw new Error('Tidak ada perubahan untuk disimpan.')

    let parsed: BatchPayload
    try { parsed = JSON.parse(raw) as BatchPayload } catch { throw new Error('Format perubahan jadwal tidak valid.') }

    const rawAdditions = Array.isArray(parsed.additions) ? parsed.additions : []
    const rawRemovals = Array.isArray(parsed.removals) ? parsed.removals : []
    const rawReplacements = Array.isArray(parsed.replacements) ? parsed.replacements : []

    const total = rawAdditions.length + rawRemovals.length + rawReplacements.length
    if (total === 0) return { success: true, message: 'Tidak ada perubahan untuk disimpan.' }
    if (total > MAX_BATCH_CHANGES) throw new Error(`Maksimal ${MAX_BATCH_CHANGES} perubahan dalam sekali simpan.`)

    const removals = [...new Set(rawRemovals.map(id => uuid(String(id ?? '').trim(), 'ID jadwal tidak valid.')))]
    const replacements = rawReplacements.map(item => ({
      id: uuid(String(item?.id ?? '').trim(), 'ID jadwal yang diganti tidak valid.'),
      employee_id: uuid(String(item?.employee_id ?? '').trim(), 'Pilih pegawai pengganti.'),
      reason: validateReason(item?.reason),
    }))
    const additionMap = new Map<string, { work_date: string; shift_id: string; employee_id: string }>()
    for (const item of rawAdditions) {
      const work_date = String(item?.work_date ?? '').trim()
      if (!validDate(work_date)) throw new Error('Tanggal jadwal tidak valid.')
      const shift_id = uuid(String(item?.shift_id ?? '').trim(), 'Shift tidak valid.')
      const employee_id = uuid(String(item?.employee_id ?? '').trim(), 'Pegawai tidak valid.')
      additionMap.set(`${work_date}|${shift_id}|${employee_id}`, { work_date, shift_id, employee_id })
    }
    const additions = [...additionMap.values()]

    const { supabase, isSupervisor } = await requireBusinessContext(business)

    // Validasi pegawai & shift sebelum mulai menulis agar tidak berhenti di tengah jalan.
    const employeeIds = [...new Set([...additions.map(a => a.employee_id), ...replacements.map(r => r.employee_id)])]
    if (employeeIds.length) {
      const { data: emps, error } = isSupervisor
        ? await supabase.rpc('schedule_branch_employees', { p_business: business })
        : await supabase.from('employees').select('id, name, is_active').eq('business_id', business).in('id', employeeIds)
      if (error) throw new Error('Gagal memeriksa daftar pegawai.')
      const empMap = new Map(((emps ?? []) as { id: string; name: string; is_active: boolean }[]).map(e => [e.id, e]))
      for (const id of employeeIds) {
        const emp = empMap.get(id)
        if (!emp) throw new Error('Ada pegawai yang tidak ditemukan di cabang aktif. Muat ulang halaman.')
        if (!emp.is_active) throw new Error(`${emp.name} sudah nonaktif dan tidak dapat dijadwalkan.`)
      }
    }

    const shiftIds = [...new Set(additions.map(a => a.shift_id))]
    if (shiftIds.length) {
      const { data: existingShifts, error } = await supabase.from('schedule_shifts').select('id').eq('business_id', business).in('id', shiftIds)
      if (error) throw new Error('Gagal memeriksa daftar shift.')
      if ((existingShifts ?? []).length !== shiftIds.length) {
        throw new Error('Ada shift yang sudah dihapus. Muat ulang halaman.')
      }
    }

    // Urutan aman: hapus -> ganti -> tambah, agar tidak bentrok unique constraint dalam sel yang sama.
    if (removals.length) {
      const { error } = await supabase.from('schedule_assignments').delete().eq('business_id', business).in('id', removals)
      if (error) throw new Error('Sebagian jadwal belum berhasil dihapus.')
    }

    let hasOverlap = false
    for (const item of replacements) {
      const { data, error } = await supabase.rpc('admin_replace_schedule', {
        p_business: business, p_assignment: item.id, p_employee: item.employee_id, p_reason: item.reason,
      })
      if (error) throw new Error(error.message)
      if (data?.overlap) hasOverlap = true
    }

    if (additions.length) {
      const rows = additions.map(a => ({ business_id: business, ...a }))
      const { error } = await supabase.from('schedule_assignments')
        .upsert(rows, { onConflict: 'business_id,work_date,shift_id,employee_id', ignoreDuplicates: true })
      if (error) throw new Error('Sebagian jadwal baru belum berhasil disimpan.')

      if (!hasOverlap) {
        const affectedDates = [...new Set(additions.map(a => a.work_date))]
        const affectedEmps = [...new Set(additions.map(a => a.employee_id))]
        const { data: dayRows } = await supabase.from('schedule_assignments').select('work_date, employee_id')
          .eq('business_id', business).in('work_date', affectedDates).in('employee_id', affectedEmps)
        const counts = new Map<string, number>()
        for (const r of dayRows ?? []) {
          const k = `${r.work_date}|${r.employee_id}`
          const next = (counts.get(k) ?? 0) + 1
          if (next > 1) { hasOverlap = true; break }
          counts.set(k, next)
        }
      }
    }

    refresh()
    const summary: string[] = []
    if (additions.length) summary.push(`${additions.length} ditambahkan`)
    if (replacements.length) summary.push(`${replacements.length} diganti`)
    if (removals.length) summary.push(`${removals.length} dihapus`)
    return {
      success: true,
      message: `Jadwal disimpan (${summary.join(', ')}).${hasOverlap ? ' Perhatian: ada pegawai yang bertugas di lebih dari satu shift pada hari yang sama.' : ''}`,
    }
  } catch (error) { return fail(error, 'Perubahan jadwal belum berhasil disimpan.') }
}
