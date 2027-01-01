import type { ReactNode } from 'react'
import Link from 'next/link'
import { Coffee } from 'lucide-react'
import { signInWithGoogle } from '@/app/login/actions'
import SubmitButton from './SubmitButton'

export const authInput = 'w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 transition-colors hover:border-gray-300 focus:border-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900/10'
export const authLabel = 'mb-1.5 block text-xs font-medium text-gray-700'
export const authPrimary = 'w-full rounded-lg bg-espresso-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-espresso-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'

/** Kerangka halaman masuk, daftar, dan lupa password. */
export default function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5 text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600" aria-label="KasirKu, halaman utama">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-espresso-900 text-champagne">
              <Coffee className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-[19px] font-semibold tracking-tight">KasirKu</span>
          </Link>
          <Link href="/" className="text-xs font-medium text-gray-500 transition-colors hover:text-gray-900">Kembali ke beranda</Link>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-7 shadow-sm sm:p-8">
          <h1 className="font-sans text-[22px] font-semibold tracking-[-0.02em] text-gray-900">{title}</h1>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-gray-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
          {footer && <div className="mt-6 border-t border-gray-100 pt-5 text-center text-[13px] text-gray-500">{footer}</div>}
        </div>

        <p className="mt-5 text-center text-xs text-gray-500">
          <Link href="/terms" className="hover:text-gray-900 hover:underline">Syarat &amp; Ketentuan</Link> · <Link href="/privacy" className="hover:text-gray-900 hover:underline">Kebijakan Privasi</Link>
        </p>
      </div>
    </div>
  )
}

/** Tombol "Lanjutkan dengan Google" + pemisah. */
export function GoogleSignIn({ next }: { next?: string | null }) {
  return (
    <>
      <form action={signInWithGoogle}>
        {next && <input type="hidden" name="next" value={next} />}
        <SubmitButton pendingLabel="Mengalihkan ke Google..."
          className="w-full rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition-colors hover:border-gray-300 hover:bg-gray-50">
          <svg aria-hidden="true" viewBox="0 0 48 48" className="h-4 w-4">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
          </svg>
          Lanjutkan dengan Google
        </SubmitButton>
      </form>
      <div className="my-5 flex items-center gap-3 text-xs text-gray-400">
        <span className="h-px flex-1 bg-gray-200" />atau dengan email<span className="h-px flex-1 bg-gray-200" />
      </div>
    </>
  )
}
