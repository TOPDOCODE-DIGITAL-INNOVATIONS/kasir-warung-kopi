import { Notice, PageHeader } from '@/components/ui'
import { EMPTY_BUSINESS_ID, getBusinessContext } from '@/lib/business-context'
import { dayKey } from '@/lib/format'
import ScheduleClient from './ScheduleClient'
import { addDays, resolveRange, type Assignment, type ScheduleEmployee, type Shift } from './domain'

type Search = { v?: string | string[]; d?: string | string[] }

export default async function SchedulePage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams
  const { supabase, businessId, businesses, isSupervisor } = await getBusinessContext()
  const scoped = businessId ?? EMPTY_BUSINESS_ID
  const today = dayKey(new Date())
  const range = resolveRange(sp.v, sp.d, today)
  const prevWeekFrom = range.mode === 'week' ? addDays(range.from, -7) : null
  const prevWeekTo = range.mode === 'week' ? addDays(range.to, -7) : null

  const [shiftRes, empRes, asgRes, prevAsgRes] = await Promise.all([
    supabase.from('schedule_shifts').select('id, name, sort_order, is_active').eq('business_id', scoped)
      .order('sort_order').order('created_at').limit(100),
    isSupervisor
      ? supabase.rpc('schedule_branch_employees', { p_business: scoped })
      : supabase.from('employees').select('id, name, job_title, is_active').eq('business_id', scoped).order('name').limit(1000),
    supabase.from('schedule_assignments').select('id, work_date, shift_id, employee_id, original_employee_id, change_reason')
      .eq('business_id', scoped).gte('work_date', range.from).lte('work_date', range.to).limit(5000),
    prevWeekFrom && prevWeekTo
      ? supabase.from('schedule_assignments').select('id, work_date, shift_id, employee_id, original_employee_id, change_reason')
          .eq('business_id', scoped).gte('work_date', prevWeekFrom).lte('work_date', prevWeekTo).limit(2000)
      : Promise.resolve({ data: [], error: null }),
  ])
  const loadError = shiftRes.error || empRes.error || asgRes.error
    ? 'Gagal memuat jadwal. Pastikan migration terbaru (staff_schedule) sudah dijalankan.' : null
  const bizName = businesses.find(b => b.id === businessId)?.name ?? 'Belum ada cabang'

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Usaha & Tim"
        title="Jadwal Staff"
        description={
          <>
            <span className="font-medium text-gray-700">{bizName}</span> · geser ke minggu atau bulan depan untuk mengisi jadwal lebih awal, susun draft sepuasnya, lalu klik <strong>Simpan Jadwal</strong> sekali.
          </>
        }
      />
      {loadError && <Notice tone="error">{loadError}</Notice>}
      <ScheduleClient
        key={`${businessId ?? 'none'}-${range.mode}-${range.anchor}`}
        businessId={businessId ?? ''}
        isSupervisor={isSupervisor}
        range={range}
        today={today}
        shifts={(shiftRes.data ?? []) as Shift[]}
        employees={(empRes.data ?? []) as ScheduleEmployee[]}
        assignments={(asgRes.data ?? []) as Assignment[]}
        previousWeekAssignments={(prevAsgRes.data ?? []) as Assignment[]}
      />
    </div>
  )
}
