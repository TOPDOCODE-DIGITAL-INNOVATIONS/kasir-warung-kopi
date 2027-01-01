import Link from 'next/link'
import { login } from './actions'
import SubmitButton from '@/components/SubmitButton'
import { safeNextPath } from '@/lib/auth-flow'
import AuthCard, { GoogleSignIn, authInput, authLabel, authPrimary } from '@/components/AuthCard'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ message?: string; next?: string }> }) {
  const { message, next: rawNext } = await searchParams
  const next = safeNextPath(rawNext)
  return (
    <AuthCard title="Masuk ke KasirKu" subtitle={next === '/kasir-connect' ? 'Masuk untuk menghubungkan perangkat kasir.' : 'Gunakan akun Owner atau Supervisor Anda.'}
      footer={<>Belum punya akun?{' '}<Link href="/register" className="font-semibold text-blue-700 hover:underline">Daftar gratis 14 hari</Link></>}>
      <GoogleSignIn next={next} />
      <form className="space-y-4">
        {next && <input type="hidden" name="next" value={next} />}
        <div>
          <label className={authLabel} htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className={authInput} placeholder="nama@usaha.com" />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="block text-xs font-medium text-gray-700" htmlFor="password">Password</label>
            <Link href="/forgot-password" className="text-xs font-medium text-blue-700 hover:underline">Lupa password?</Link>
          </div>
          <input id="password" name="password" type="password" autoComplete="current-password" required className={authInput} placeholder="Masukkan password" />
        </div>
        {message && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">{message}</p>}
        <SubmitButton pendingLabel="Sedang masuk..." formAction={login} className={authPrimary}>Masuk</SubmitButton>
      </form>
    </AuthCard>
  )
}
