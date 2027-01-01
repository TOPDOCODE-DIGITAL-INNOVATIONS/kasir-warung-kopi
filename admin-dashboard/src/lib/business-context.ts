import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/utils/supabase/server'
import { platformAccount } from './platform-account'

export const BUSINESS_COOKIE = 'kasir_active_business'
// An empty account must never fall back to an unfiltered query.
export const EMPTY_BUSINESS_ID = '00000000-0000-0000-0000-000000000000'

type BranchSummary = { id: string; name: string }
type SessionUser = Pick<User, 'id' | 'email' | 'app_metadata' | 'user_metadata'>

const BRANCH_CACHE_TTL_MS = 30_000
const BRANCH_CACHE_MAX_ENTRIES = 500
const branchCache = new Map<string, { businesses: BranchSummary[]; expiresAt: number }>()

/** Bersihkan cache daftar cabang setelah owner menambah, mengubah, atau menghapus cabang. */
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

async function fetchOwnedBusinesses(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<BranchSummary[]> {
  const businesses: BranchSummary[] = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from('businesses').select('id,name')
      .eq('owner_id', userId).order('created_at').order('id').range(from, from + 499)
    if (error) throw new Error('Gagal memuat cabang. Silakan muat ulang halaman.')
    businesses.push(...data)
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

  const businesses = readCachedBranches(user.id) ?? await fetchOwnedBusinesses(supabase, user.id)
  const preferred = cookieStore.get(BUSINESS_COOKIE)?.value
  // Cookies are a preference, never authorization. Recheck ownership on every request.
  const businessId = businesses.find(b => b.id === preferred)?.id ?? businesses[0]?.id ?? null
  return { supabase, user, account, businesses, businessId }
})

export async function requireBusinessContext(expectedId?: string) {
  const context = await getBusinessContext()
  // Untuk operasi tulis, pastikan kepemilikan cabang selalu diperiksa segar dari DB bila cache dipakai.
  const businesses = await fetchOwnedBusinesses(context.supabase, context.user.id)
  const preferred = (await cookies()).get(BUSINESS_COOKIE)?.value
  const businessId = businesses.find(b => b.id === preferred)?.id ?? businesses[0]?.id ?? null
  if (!businessId) throw new Error('Buat cabang terlebih dahulu.')
  if (expectedId !== undefined && expectedId !== businessId) {
    throw new Error('Cabang aktif sudah berubah. Muat ulang halaman sebelum mencoba lagi.')
  }
  return { ...context, businesses, businessId }
}

export async function setBusinessCookie(businessId: string) {
  (await cookies()).set(BUSINESS_COOKIE, businessId, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: '/', maxAge: 60 * 60 * 24 * 365,
  })
}
