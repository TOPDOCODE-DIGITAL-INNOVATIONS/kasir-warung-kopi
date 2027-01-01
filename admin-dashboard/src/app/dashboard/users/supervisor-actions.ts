'use server'

import { revalidatePath } from 'next/cache'
import { unstable_rethrow } from 'next/navigation'
import { assertWritable } from '@/lib/billing/owner-billing'
import { getBusinessContext, invalidateBusinessCache, requireOwnerContext } from '@/lib/business-context'
import { createAdminClient } from '@/utils/supabase/admin'
import type { UserActionResult } from './types'

export type DashboardSupervisorRow = {
  supervisorId: string
  name: string
  email: string
  isActive: boolean
  branchIds: string[]
  createdAt: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function fail(error: unknown, fallback: string): UserActionResult {
  unstable_rethrow(error)
  return { success: false, message: error instanceof Error ? error.message : fallback }
}

function parseBranchIds(form: FormData, ownedIds: Set<string>): string[] {
  const ids = [...new Set(form.getAll('branch_ids').map((v) => String(v).trim()).filter(Boolean))]
  if (!ids.length) throw new Error('Pilih minimal satu cabang untuk Supervisor.')
  for (const id of ids) {
    if (!UUID_RE.test(id) || !ownedIds.has(id)) {
      throw new Error('Ada cabang yang tidak valid atau bukan milik Anda.')
    }
  }
  return ids
}

export async function getDashboardSupervisors(): Promise<DashboardSupervisorRow[]> {
  const { supabase, user, account } = await getBusinessContext()
  if (account.role !== 'owner') return []
  const { data, error } = await supabase
    .from('business_supervisors')
    .select('supervisor_id, business_id, supervisor_name, supervisor_email, is_active, created_at')
    .eq('owner_id', user.id)
    .order('created_at', { ascending: true })
  if (error) return []

  const grouped = new Map<string, DashboardSupervisorRow>()
  for (const row of data ?? []) {
    const existing = grouped.get(row.supervisor_id)
    if (existing) {
      existing.branchIds.push(row.business_id)
      if (row.is_active) existing.isActive = true
    } else {
      grouped.set(row.supervisor_id, {
        supervisorId: row.supervisor_id,
        name: row.supervisor_name,
        email: row.supervisor_email,
        isActive: row.is_active,
        branchIds: [row.business_id],
        createdAt: row.created_at,
      })
    }
  }
  return [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'))
}

/** Owner membuat akun login Supervisor Dashboard baru untuk cabang yang dipilih. */
export async function createDashboardSupervisor(form: FormData): Promise<UserActionResult> {
  try {
    await assertWritable()
    const { supabase, user, businesses } = await requireOwnerContext()
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di server.')
    }

    const name = String(form.get('name') ?? '').trim()
    const email = String(form.get('email') ?? '').trim().toLowerCase()
    const password = String(form.get('password') ?? '')
    if (!name || name.length > 100) throw new Error('Nama Supervisor wajib diisi (maksimal 100 karakter).')
    if (!EMAIL_RE.test(email) || email.length > 254) throw new Error('Format email tidak valid.')
    if (password.length < 8 || password.length > 128) throw new Error('Password wajib 8–128 karakter.')

    const branchIds = parseBranchIds(form, new Set(businesses.map((b) => b.id)))
    const admin = createAdminClient()

    const { data: created, error: authError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
      app_metadata: { platform_role: 'supervisor', account_status: 'active' },
    })
    if (authError || !created.user) {
      const msg = authError?.message?.toLowerCase() ?? ''
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        throw new Error('Email tersebut sudah terdaftar. Gunakan alamat email lain untuk akun Supervisor.')
      }
      if (msg.includes('invalid api key') || authError?.status === 401) {
        throw new Error('Gagal membuat akun: SUPABASE_SERVICE_ROLE_KEY di server tidak valid untuk project Supabase aktif.')
      }
      throw new Error(authError?.message || 'Akun Supervisor belum berhasil dibuat.')
    }

    const supervisorId = created.user.id
    const rows = branchIds.map((businessId) => ({
      owner_id: user.id,
      business_id: businessId,
      supervisor_id: supervisorId,
      supervisor_name: name,
      supervisor_email: email,
      is_active: true,
    }))
    const { error: insertError } = await supabase.from('business_supervisors').insert(rows)
    if (insertError) {
      await admin.auth.admin.deleteUser(supervisorId).catch(() => undefined)
      throw new Error('Penugasan cabang Supervisor gagal disimpan. Silakan coba kembali.')
    }

    invalidateBusinessCache(supervisorId)
    revalidatePath('/dashboard/users')
    return {
      success: true,
      message: `Akun Supervisor ${name} (${email}) berhasil dibuat. Ia sudah dapat login di halaman Masuk.`,
    }
  } catch (error) {
    return fail(error, 'Akun Supervisor belum berhasil dibuat.')
  }
}

/** Owner mengubah nama, cabang penugasan, status aktif, atau password Supervisor. */
export async function updateDashboardSupervisor(form: FormData): Promise<UserActionResult> {
  try {
    await assertWritable()
    const { supabase, user, businesses } = await requireOwnerContext()
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di server.')
    }

    const supervisorId = String(form.get('supervisor_id') ?? '').trim()
    if (!UUID_RE.test(supervisorId)) throw new Error('Akun Supervisor tidak valid.')
    const name = String(form.get('name') ?? '').trim()
    if (!name || name.length > 100) throw new Error('Nama Supervisor wajib diisi (maksimal 100 karakter).')
    const password = String(form.get('password') ?? '')
    if (password && (password.length < 8 || password.length > 128)) {
      throw new Error('Password baru wajib 8–128 karakter.')
    }
    const isActive = form.get('is_active') !== 'false'
    const branchIds = parseBranchIds(form, new Set(businesses.map((b) => b.id)))

    const { data: existing, error: readErr } = await supabase
      .from('business_supervisors')
      .select('id, business_id, supervisor_email')
      .eq('owner_id', user.id)
      .eq('supervisor_id', supervisorId)
    if (readErr || !existing?.length) {
      throw new Error('Akun Supervisor tidak ditemukan pada akun Anda.')
    }
    const email = existing[0].supervisor_email

    const admin = createAdminClient()
    const { error: authErr } = await admin.auth.admin.updateUserById(supervisorId, {
      ...(password ? { password } : {}),
      user_metadata: { name },
      app_metadata: { platform_role: 'supervisor', account_status: isActive ? 'active' : 'inactive' },
    })
    if (authErr) {
      if (authErr.message?.toLowerCase().includes('invalid api key') || authErr.status === 401) {
        throw new Error('Gagal memperbarui akun: SUPABASE_SERVICE_ROLE_KEY tidak valid untuk project Supabase aktif.')
      }
      throw new Error(authErr.message || 'Profil akun Supervisor belum berhasil diperbarui.')
    }

    const selectedSet = new Set(branchIds)
    const toRemove = existing.filter((r) => !selectedSet.has(r.business_id)).map((r) => r.id)
    if (toRemove.length) {
      const { error: delErr } = await supabase
        .from('business_supervisors')
        .delete()
        .eq('owner_id', user.id)
        .in('id', toRemove)
      if (delErr) throw new Error('Sebagian penugasan cabang belum berhasil diperbarui.')
    }

    const now = new Date().toISOString()
    const upsertRows = branchIds.map((businessId) => ({
      owner_id: user.id,
      business_id: businessId,
      supervisor_id: supervisorId,
      supervisor_name: name,
      supervisor_email: email,
      is_active: isActive,
      updated_at: now,
    }))
    const { error: upsertErr } = await supabase
      .from('business_supervisors')
      .upsert(upsertRows, { onConflict: 'business_id,supervisor_id' })
    if (upsertErr) throw new Error('Penugasan cabang Supervisor belum berhasil disimpan.')

    invalidateBusinessCache(supervisorId)
    revalidatePath('/dashboard/users')
    return {
      success: true,
      message: password
        ? `Akun Supervisor ${name} dan password barunya berhasil diperbarui.`
        : `Akun Supervisor ${name} berhasil diperbarui.`,
    }
  } catch (error) {
    return fail(error, 'Akun Supervisor belum berhasil diperbarui.')
  }
}

/** Owner mencabut akses & menghapus akun Supervisor Dashboard. */
export async function deleteDashboardSupervisor(form: FormData): Promise<UserActionResult> {
  try {
    await assertWritable()
    const { supabase, user } = await requireOwnerContext()
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di server.')
    }

    const supervisorId = String(form.get('supervisor_id') ?? '').trim()
    if (!UUID_RE.test(supervisorId)) throw new Error('Akun Supervisor tidak valid.')

    const { data: existing, error: readErr } = await supabase
      .from('business_supervisors')
      .select('id, supervisor_name')
      .eq('owner_id', user.id)
      .eq('supervisor_id', supervisorId)
    if (readErr || !existing?.length) {
      throw new Error('Akun Supervisor tidak ditemukan pada akun Anda.')
    }
    const name = existing[0].supervisor_name

    const { error: delErr } = await supabase
      .from('business_supervisors')
      .delete()
      .eq('owner_id', user.id)
      .eq('supervisor_id', supervisorId)
    if (delErr) throw new Error('Akses Supervisor belum berhasil dihapus.')

    const admin = createAdminClient()
    const { data: remaining } = await admin
      .from('business_supervisors')
      .select('id')
      .eq('supervisor_id', supervisorId)
      .limit(1)
    if (!remaining?.length) {
      const { data: authUser } = await admin.auth.admin.getUserById(supervisorId)
      if (authUser?.user?.app_metadata?.platform_role === 'supervisor') {
        await admin.auth.admin.deleteUser(supervisorId).catch(() => undefined)
      }
    }

    invalidateBusinessCache(supervisorId)
    revalidatePath('/dashboard/users')
    return { success: true, message: `Akun Supervisor ${name} berhasil dihapus.` }
  } catch (error) {
    return fail(error, 'Akun Supervisor belum berhasil dihapus.')
  }
}
