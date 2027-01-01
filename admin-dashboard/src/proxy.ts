import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isSupervisorAllowedPath } from '@/lib/platform-account'

// Menyegarkan cookie sesi dan mengarahkan pengguna yang belum masuk atau tidak berwenang.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  // getClaims() memverifikasi JWT secara lokal (JWKS di-cache) bila project memakai
  // asymmetric signing keys, jadi tidak ada round-trip ke Supabase Auth tiap navigasi.
  const { data } = await supabase.auth.getClaims()
  const user = data?.claims
  const pathname = request.nextUrl.pathname

  if (!user && (pathname.startsWith('/dashboard') || pathname.startsWith('/platform'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }

  const appMeta = (user?.app_metadata && typeof user.app_metadata === 'object' ? user.app_metadata : null) as
    | { platform_role?: unknown; account_status?: unknown }
    | null

  if (user && appMeta?.platform_role === 'supervisor') {
    if (appMeta.account_status === 'inactive') {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = '?message=' + encodeURIComponent('Akun Supervisor Anda sedang dinonaktifkan oleh Owner.')
      return NextResponse.redirect(url)
    }
    if (pathname.startsWith('/platform') || (pathname.startsWith('/dashboard') && !isSupervisorAllowedPath(pathname))) {
      const url = request.nextUrl.clone()
      url.pathname = '/dashboard/products'
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  return response
}

export const config = {
  matcher: ['/dashboard/:path*', '/platform/:path*', '/login', '/reset-password'],
}
