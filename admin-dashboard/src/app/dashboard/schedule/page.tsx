import { ChevronLeft, ChevronRight } from 'lucide-react'
import LoadingLink from '@/components/LoadingLink'
import { Notice, PageHeader, ui } from '@/components/ui'
import { EMPTY_BUSINESS_ID, getBusinessContext } from '@/lib/business-context'
import { dayKey } from '@/lib/format'
import ScheduleClient from './ScheduleClient'
import { nextAnchor, prevAnchor, rangeLabel, resolveRange, type Assignment, type ScheduleEmployee, type Shift } from './domain'

type Search = { v?: string | string[]; d?: string | string[] }

export default async function SchedulePage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams
  const { supabase, businessId, businesses } = await getBusinessContext()
  const scoped = businessId ?? EMPTY_BUSINESS_ID
  const today = dayKey(new Date())
  const range = resolveRange(sp.v, sp.d, today)

  const [shiftRes, empRes, asgRes] = await Promise.all([
    supabase.from('schedule_shifts').select('id, name, sort_order, is_active').eq('business_id', scoped)
      .order('sort_order').order('created_at').limit(100),
    supabase.from('employees').select('id, name, job_title, is_active').eq('business_id', scoped).order('name').limit(1000),
    supabase.from('schedule_assignments').select('id, work_date, shift_id, employee_id, original_employee_id, change_reason')
      .eq('business_id', scoped).gte('work_date', range.from).lte('work_date', range.to).limit(5000),
  ])
  const loadError = shiftRes.error || empRes.error || asgRes.error
    ? 'Gagal memuat jadwal. Pastikan migration terbaru (staff_schedule) sudah dijalankan.' : null
  const bizName = businesses.find(b => b.id === businessId)?.name ?? 'Belum ada cabang'
  const href = (v: string, d: string) => `/dashboard/schedule?${new URLSearchParams({ v, d })}`
  const isCurrentRange = range.days.includes(today)

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Usaha & Tim" title="Jadwal Staff"
        description={<><span className="font-medium text-gray-700">{bizName}</span> · susun jadwal sepuasnya tanpa menunggu, lalu tekan <strong>Simpan Jadwal</strong> sekali untuk menerapkan ke database &amp; kasir.</>}
        actions={
          <nav aria-label="Atur tampilan jadwal" className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-xl border border-gray-200 bg-white p-0.5 shadow-xs">
              <LoadingLink href={href('week', range.mode === 'week' ? range.anchor : today)} aria-current={range.mode === 'week' ? 'page' : undefined}
                className={'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ' + (range.mode === 'week' ? 'bg-espresso-900 text-white shadow-xs' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900')}>Minggu</LoadingLink>
              <LoadingLink href={href('month', range.mode === 'month' ? range.anchor : today.slice(0, 7))} aria-current={range.mode === 'month' ? 'page' : undefined}
                className={'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ' + (range.mode === 'month' ? 'bg-espresso-900 text-white shadow-xs' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900')}>Bulan</LoadingLink>
            </div>
            {!isCurrentRange && (
              <LoadingLink href={href(range.mode, range.mode === 'month' ? today.slice(0, 7) : today)} className={ui.btnSecondary + ' px-3 py-2 text-xs'}>Hari ini</LoadingLink>
            )}
            <div className="inline-flex items-center rounded-xl border border-gray-200 bg-white shadow-xs">
              <LoadingLink href={href(range.mode, prevAnchor(range))} aria-label="Sebelumnya" className="rounded-l-xl p-2 text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"><ChevronLeft className="h-4 w-4" /></LoadingLink>
              <span className="min-w-36 px-2 text-center text-xs font-semibold text-gray-800 sm:min-w-44 sm:text-sm">{rangeLabel(range)}</span>
              <LoadingLink href={href(range.mode, nextAnchor(range))} aria-label="Berikutnya" className="rounded-r-xl p-2 text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"><ChevronRight className="h-4 w-4" /></LoadingLink>
            </div>
          </nav>
        } />
      {loadError && <Notice tone="error">{loadError}</Notice>}
      <ScheduleClient key={`${businessId ?? 'none'}-${range.mode}-${range.anchor}`} businessId={businessId ?? ''} days={range.days} today={today}
        shifts={(shiftRes.data ?? []) as Shift[]} employees={(empRes.data ?? []) as ScheduleEmployee[]}
        assignments={(asgRes.data ?? []) as Assignment[]} />
    </div>
  )
}
