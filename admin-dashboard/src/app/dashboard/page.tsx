import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getBusinessContext } from '@/lib/business-context'
import { pickBusinessId } from '@/lib/business-filter'
import { dayKey } from '@/lib/format'
import { bookPeriod, formatRange, type BookRule } from '@/lib/book-period'
import { EdHeader, ed } from '@/components/editorial'
import DashboardClient from './DashboardClient'
import OverviewFilters from './OverviewFilters'
import { resolveOverviewRange } from './overview-domain'
import { getOverviewData } from './actions'

type Params = { b?: string | string[]; from?: string | string[]; to?: string | string[] }
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const { supabase, businesses, isSupervisor } = await getBusinessContext()
  if (isSupervisor) redirect('/dashboard/products')
  const businessId = pickBusinessId(params.b)
  const today = dayKey(new Date())
  // "Semua cabang" memakai aturan tutup buku cabang pertama, sama seperti halaman laporan.
  const ruleBusiness = businessId ?? businesses[0]?.id
  const { data: rules } = ruleBusiness
    ? await supabase.from('book_period_rules').select('start_day, effective_from').eq('business_id', ruleBusiness)
    : { data: null }
  const period = bookPeriod((rules ?? []) as BookRule[], today)
  const range = resolveOverviewRange(first(params.from), first(params.to), period)
  if (!businesses.length) return (
    <section className={`${ed.card} mx-auto max-w-xl px-6 py-14 text-center`}>
      <p className={ed.label}>Langkah pertama</p>
      <h1 className="mt-2 font-sans text-[22px] font-semibold tracking-[-0.015em] text-ink">Selamat datang di KasirKu</h1>
      <p className="mx-auto mt-2 max-w-sm text-[13px] text-muted">Belum ada cabang usaha. Buat cabang dulu untuk mendapatkan token sync kasir.</p>
      <Link href="/dashboard/businesses" className={`${ed.btnSolid} mt-6`}>Buat cabang</Link>
    </section>
  )
  let data: Awaited<ReturnType<typeof getOverviewData>> | null = null
  let error: string | null = null
  try { data = await getOverviewData(range, businessId) }
  catch (cause) { error = cause instanceof Error ? cause.message : 'Gagal memuat Overview.' }
  const branch = businessId ? businesses.find(b => b.id === businessId)?.name ?? 'Cabang terpilih' : 'Semua cabang'
  return (
    <div className="space-y-4">
      <EdHeader title="Overview" meta={<>{branch} · {formatRange(range.start, range.end)} · data kasir yang sudah tersinkron</>} />
      <OverviewFilters key={`${businessId}-${range.start}-${range.end}`} businesses={businesses} businessId={businessId} range={range} period={period} today={today} notice={range.error} />
      {error && <p role="alert" className={`${ed.card} px-4 py-3 text-[13px] text-negative`}>{error}</p>}
      {data && <DashboardClient summary={data} range={range} showBusiness={!businessId && businesses.length > 1} />}
    </div>
  )
}
