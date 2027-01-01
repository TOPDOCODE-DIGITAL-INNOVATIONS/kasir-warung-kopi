'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import SubmitButton from '@/components/SubmitButton'
import AuthCard, { authInput, authLabel, authPrimary } from '@/components/AuthCard'
import { requestPasswordReset, type ForgotState } from './actions'

const initial: ForgotState = { status: 'idle', message: '' }

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestPasswordReset, initial)
  return (
    <AuthCard title="Atur ulang password" subtitle="Masukkan email akun Anda untuk menerima tautan reset password."
      footer={<Link href="/login" className="font-semibold text-blue-700 hover:underline">Kembali ke halaman masuk</Link>}>
      {state.status === 'success' ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-[13.5px] text-emerald-900">{state.message}</p>
      ) : (
        <form action={action} className="space-y-4" aria-busy={pending}>
          <div>
            <label htmlFor="email" className={authLabel}>Email akun</label>
            <input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.email} className={authInput} placeholder="nama@usaha.com" />
          </div>
          {state.status === 'error' && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">{state.message}</p>}
          <SubmitButton pending={pending} pendingLabel="Mengirim tautan..." className={authPrimary}>Kirim tautan reset</SubmitButton>
        </form>
      )}
    </AuthCard>
  )
}
