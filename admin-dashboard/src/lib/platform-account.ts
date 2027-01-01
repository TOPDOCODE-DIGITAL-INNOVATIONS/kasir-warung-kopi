import type { User } from '@supabase/supabase-js'

export type PlatformRole = 'owner' | 'supervisor' | 'super_admin'
export type AccountStatus = 'active' | 'inactive'

export const SUPERVISOR_ALLOWED_PATHS = [
  '/dashboard/products',
  '/dashboard/suppliers',
  '/dashboard/users',
  '/dashboard/schedule',
  '/dashboard/sync',
] as const

export function isSupervisorAllowedPath(pathname: string): boolean {
  return SUPERVISOR_ALLOWED_PATHS.some(
    (allowed) => pathname === allowed || pathname.startsWith(allowed + '/')
  )
}

// user_metadata is intentionally never consulted for authorization.
// Missing fields retain legacy owner access during an additive DB/app rollout.
// An explicit unknown value fails closed instead of becoming an owner/admin.
export function platformAccount(user: Pick<User, 'app_metadata'>): {
  role: PlatformRole; status: AccountStatus
} {
  const role: unknown = user.app_metadata?.platform_role ?? 'owner'
  const status: unknown = user.app_metadata?.account_status ?? 'active'
  if (role !== 'owner' && role !== 'supervisor' && role !== 'super_admin') {
    throw new Error('Role akun platform tidak valid. Hubungi pengelola.')
  }
  if (status !== 'active' && status !== 'inactive') {
    throw new Error('Status akun platform tidak valid. Hubungi pengelola.')
  }
  return { role, status }
}

export function platformRoleLabel(role: PlatformRole) {
  if (role === 'super_admin') return 'Super Admin'
  if (role === 'supervisor') return 'Supervisor'
  return 'Owner'
}

export function platformLandingPath(user: Pick<User, 'app_metadata'>) {
  const { role } = platformAccount(user)
  if (role === 'super_admin') return '/platform'
  if (role === 'supervisor') return '/dashboard/products'
  return '/dashboard'
}
