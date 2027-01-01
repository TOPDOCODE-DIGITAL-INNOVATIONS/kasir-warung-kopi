import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/utils/supabase/server'
import { platformAccount, type PlatformRole } from './platform-account'

export const BUSINESS_COOKIE = 'kasir_active_business'
// An empty account must never fall back to an unfiltered query.
export const EMPTY_BUSINESS_ID = '00000000-0000-0000-0000-000000000000'

export type BranchSummary = { id: string; name: string; ownerId: string }
type SessionUser = Pick<User, 'id' | 'email' | 'app_metadata' | 'user_metadata'>

const BRANCH_CACHE_TTL_MS = 30_000
const BRANCH_CACHE_MAX_ENTRIES = 500
const branchCache = new Map<string, { businesses: BranchSummary[]; expiresAt: number }>()

/** Bersihkan cache daftar cabang setelah owner menambah, mengubah, atau menghapus cabang/supervisor. */
export function invalidateBusinessCache(userId?: string) {
  if (userId) branchCache.delete(userId)
  else branchCache.clear()
}

function readCachedBranches(userId: string): BranchSummary[] | null {
  const entry = branchCache.get(userId)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    branchCache.delete(userId)
    return null
  }
  return entry.businesses
}

function writeCachedBranches(userId: string, businesses: BranchSummary[]) {
  if (branchCache.size >= BRANCH_CACHE_MAX_ENTRIES && !branchCache.has(userId)) {
    const oldest = branchCache.keys().next().value
    if (oldest) branchCache.delete(oldest)
  }
  branchCache.set(userId, { businesses, expiresAt: Date.now() + BRANCH_CACHE_TTL_MS })
}

async function resolveSessionUser(supabase: Awaited<ReturnType<typeof createClient>>): Promise<SessionUser | null> {
  // Verifikasi JWT lokal lewat JWKS (~1 ms, tanpa roundtrip jaringan ke Supabase Auth).
  // Query database berikutnya tetap mengirim JWT ini dan dijaga RLS Postgres.
  const { data: claimsData } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  if (claims && typeof claims.sub === 'string' && claims.sub) {
    return {
      id: claims.sub,
      email: typeof claims.email === 'string' ? claims.email : undefined,
      app_metadata: (claims.app_metadata && typeof claims.app_metadata === 'object' ? claims.app_metadata : {}) as User['app_metadata'],
      user_metadata: (claims.user_metadata && typeof claims.user_metadata === 'object' ? claims.user_metadata : {}) as User['user_metadata'],
    }
  }
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

async function fetchAccessibleBusinesses(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  role: PlatformRole
): Promise<BranchSummary[]> {
  if (role === 'supervisor') {
    const { data, error } = await supabase.rpc('accessible_businesses')
    if (error) throw new Error('Gagal memuat cabang yang ditugaskan. Silakan muat ulang halaman.')
    const businesses = ((data ?? []) as { id: string; name: string; owner_id: string }[]).map((b) => ({
      id: b.id,
      name: b.name,
      ownerId: b.owner_id,
    }))
    writeCachedBranches(userId, businesses)
    return businesses
  }

  const businesses: BranchSummary[] = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from('businesses').select('id,name,owner_id')
      .eq('owner_id', userId).order('created_at').order('id').range(from, from + 499)
    if (error) throw new Error('Gagal memuat cabang. Silakan muat ulang halaman.')
    for (const row of data) businesses.push({ id: row.id, name: row.name, ownerId: row.owner_id ?? userId })
    if (data.length < 500) break
  }
  writeCachedBranches(userId, businesses)
  return businesses
}

export const getBusinessContext = cache(async () => {
  const [supabase, cookieStore] = await Promise.all([createClient(), cookies()])
  const user = await resolveSessionUser(supabase)
  if (!user) redirect('/login')
  const account = platformAccount(user)
  if (account.status !== 'active') {
    redirect('/login?message=' + encodeURIComponent('Akun Anda sedang dinonaktifkan. Hubungi pengelola.'))
  }

  const businesses = readCachedBranches(user.id) ?? await fetchAccessibleBusinesses(supabase, user.id, account.role)
  const preferred = cookieStore.get(BUSINESS_COOKIE)?.value
  // Cookies are a preference, never authorization. Recheck access on every request.
  const activeBranch = businesses.find(b => b.id === preferred) ?? businesses[0] ?? null
  const businessId = activeBranch?.id ?? null
  const ownerId = account.role === 'owner' ? user.id : activeBranch?.ownerId ?? null
  const isSupervisor = account.role === 'supervisor'
  return { supabase, user, account, businesses, businessId, ownerId, isSupervisor }
})

export async function requireBusinessContext(expectedId?: string) {
  const context = await getBusinessContext()
  // Untuk operasi tulis, pastikan akses cabang selalu diperiksa segar dari DB.
  const businesses = await fetchAccessibleBusinesses(context.supabase, context.user.id, context.account.role)
  const preferred = (await cookies()).get(BUSINESS_COOKIE)?.value
  const activeBranch = businesses.find(b => b.id === preferred) ?? businesses[0] ?? null
  const businessId = activeBranch?.id ?? null
  const ownerId = context.account.role === 'owner' ? context.user.id : activeBranch?.ownerId ?? null
  if (!businessId || !ownerId) throw new Error(context.isSupervisor ? 'Belum ada cabang yang ditugaskan kepada Anda.' : 'Buat cabang terlebih dahulu.')
  if (expectedId !== undefined && expectedId !== businessId) {
    throw new Error('Cabang aktif sudah berubah. Muat ulang halaman sebelum mencoba lagi.')
  }
  return { ...context, businesses, businessId, ownerId }
}

/** Khusus halaman & server action milik Owner (menolak Supervisor). */
export async function requireOwnerContext(expectedId?: string) {
  const context = await requireBusinessContext(expectedId)
  if (context.account.role !== 'owner') {
    throw new Error('Halaman atau tindakan ini hanya tersedia untuk Owner.')
  }
  return context
}

export async function setBusinessCookie(businessId: string) {
  (await cookies()).set(BUSINESS_COOKIE, businessId, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: '/', maxAge: 60 * 60 * 24 * 365,
  })
}
