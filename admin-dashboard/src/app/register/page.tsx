'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { register, type RegisterState } from './actions'
import AuthCard, { GoogleSignIn, authInput, authLabel, authPrimary } from '@/components/AuthCard'
import LoadingSpinner from '@/components/LoadingSpinner'

const initialState: RegisterState = { status: 'idle', message: '' }

export default function RegisterPage() {
  const [state, formAction, pending] = useActionState(register, initialState)

  return (
    <AuthCard
      title="Buat akun Owner"
      subtitle="Coba gratis 14 hari tanpa kartu kredit untuk semua cabang usaha Anda."
      footer={<>Sudah punya akun?{' '}<Link href="/login" className="font-semibold text-blue-700 hover:underline">Masuk</Link></>}
    >
      {state.status === 'success' ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-[13.5px] text-emerald-900">
          {state.message}
        </p>
      ) : (
        <>
          <GoogleSignIn />
          <form action={formAction} className="space-y-4" aria-busy={pending}>
            <div>
              <label htmlFor="name" className={authLabel}>Nama lengkap</label>
              <input id="name" name="name" type="text" autoComplete="name" required maxLength={100}
                defaultValue={state.values?.name} className={authInput} placeholder="Nama Anda" />
            </div>
            <div>
              <label htmlFor="email" className={authLabel}>Email</label>
              <input id="email" name="email" type="email" autoComplete="email" required maxLength={254}
                defaultValue={state.values?.email} className={authInput} placeholder="nama@usaha.com" />
            </div>
            <div>
              <label htmlFor="password" className={authLabel}>Password</label>
              <input id="password" name="password" type="password" autoComplete="new-password" required
                minLength={8} maxLength={128} aria-describedby="password-help" className={authInput} placeholder="Minimal 8 karakter" />
              <p id="password-help" className="mt-1.5 text-xs text-gray-500">Minimal 8 karakter.</p>
            </div>
            <div>
              <label htmlFor="confirmPassword" className={authLabel}>Konfirmasi password</label>
              <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required
                minLength={8} maxLength={128} className={authInput} placeholder="Ulangi password" />
            </div>

            {state.status === 'error' && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">
                {state.message}
              </p>
            )}
            <button type="submit" disabled={pending} className={`${authPrimary} inline-flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60`}>
              {pending && <LoadingSpinner />}{pending ? 'Mendaftarkan akun...' : 'Daftar akun'}
            </button>
          </form>
          <p className="mt-4 text-center text-xs text-gray-500">
            Dengan mendaftar, Anda menyetujui <Link href="/terms" className="underline hover:text-gray-900">Syarat &amp; Ketentuan</Link> dan <Link href="/privacy" className="underline hover:text-gray-900">Kebijakan Privasi</Link>.
          </p>
        </>
      )}
    </AuthCard>
  )
}
