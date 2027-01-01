'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  Repeat2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import AdminModal from '@/components/AdminModal'
import { useDataTransition } from '@/components/DataLoadingContext'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Badge, EmptyState, Notice, Panel, StatCard, cx, ui } from '@/components/ui'
import { usePendingRefresh } from '@/hooks/usePendingRefresh'
import { deleteShift, saveScheduleBatch, saveShift } from './actions'
import {
  cellKey,
  computeScheduleDiff,
  copyPreviousWeekToDraft,
  dayLabel,
  dayParts,
  groupCells,
  initials,
  isDraftId,
  nextAnchor,
  overlapKeys,
  prevAnchor,
  rangeLabel,
  removeDraftAssignment,
  replaceDraftEmployee,
  switchModeAnchor,
  toggleDraftEmployee,
  validateReason,
  workDayEstimate,
  type Assignment,
  type Range,
  type ScheduleEmployee,
  type Shift,
  type ViewMode,
} from './domain'
import type { ScheduleActionResult } from './types'

const input = ui.inputBare

type Props = {
  businessId: string
  isSupervisor?: boolean
  range: Range
  today: string
  shifts: Shift[]
  employees: ScheduleEmployee[]
  assignments: Assignment[]
  previousWeekAssignments: Assignment[]
}

type Dialog =
  | { kind: 'cell'; date: string; shift: Shift }
  | { kind: 'shift'; shift: Shift | null }
  | { kind: 'deleteShift'; shift: Shift }
  | { kind: 'unsavedNav'; href: string; label: string }

const STAFF_TONES = [
  { pill: 'bg-emerald-50/90 text-emerald-900 ring-emerald-200/80', avatar: 'bg-emerald-600 text-white', bar: 'bg-emerald-500' },
  { pill: 'bg-blue-50 text-blue-900 ring-blue-200/90', avatar: 'bg-blue-600 text-white', bar: 'bg-blue-500' },
  { pill: 'bg-sky-50/90 text-sky-900 ring-sky-200/80', avatar: 'bg-sky-600 text-white', bar: 'bg-sky-500' },
  { pill: 'bg-violet-50/90 text-violet-900 ring-violet-200/80', avatar: 'bg-violet-600 text-white', bar: 'bg-violet-500' },
  { pill: 'bg-rose-50/90 text-rose-900 ring-rose-200/80', avatar: 'bg-rose-600 text-white', bar: 'bg-rose-500' },
  { pill: 'bg-teal-50/90 text-teal-900 ring-teal-200/80', avatar: 'bg-teal-600 text-white', bar: 'bg-teal-500' },
] as const

const scheduleHref = (v: ViewMode, d: string) => `/dashboard/schedule?${new URLSearchParams({ v, d })}`

export default function ScheduleClient({
  businessId,
  isSupervisor = false,
  range,
  today,
  shifts,
  employees,
  assignments,
  previousWeekAssignments,
}: Props) {
  const days = range.days
  const router = useRouter()
  const { pending: navigating, startTransition } = useDataTransition()

  const serverSig = useMemo(() => JSON.stringify(assignments), [assignments])
  const [draft, setDraft] = useState<Assignment[]>(assignments)
  const [lastSig, setLastSig] = useState(serverSig)
  if (serverSig !== lastSig) {
    setLastSig(serverSig)
    setDraft(assignments)
  }

  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [brushEmployeeId, setBrushEmployeeId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<ScheduleActionResult | null>(null)
  const { refreshing, refresh } = usePendingRefresh()

  const activeEmployees = useMemo(() => employees.filter(e => e.is_active), [employees])
  const activeShifts = useMemo(() => shifts.filter(s => s.is_active), [shifts])
  const names = useMemo(() => new Map(employees.map(e => [e.id, e.name])), [employees])
  const toneByEmployee = useMemo(
    () => new Map(employees.map((e, idx) => [e.id, STAFF_TONES[idx % STAFF_TONES.length]])),
    [employees]
  )
  const initialById = useMemo(() => new Map(assignments.map(a => [a.id, a])), [assignments])

  const cells = useMemo(() => groupCells(draft, employees), [draft, employees])
  const overlaps = useMemo(() => overlapKeys(draft), [draft])
  const estimate = useMemo(() => workDayEstimate(draft, employees), [draft, employees])
  const diff = useMemo(() => computeScheduleDiff(assignments, draft), [assignments, draft])
  const hasUnsaved = diff.totalChanges > 0
  const busy = saving || refreshing || navigating

  const isCurrentRange = days.includes(today)
  const isFutureRange = range.from > today
  const isPastRange = range.to < today

  // Peringatkan saat menutup/muat ulang tab jika masih ada perubahan belum disimpan.
  useEffect(() => {
    if (!hasUnsaved) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasUnsaved])

  // Tekan Escape untuk keluar dari Mode Isi Cepat.
  useEffect(() => {
    if (!brushEmployeeId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dialog) setBrushEmployeeId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [brushEmployeeId, dialog])

  const totalSlots = activeShifts.length * days.length
  const filledSlots = useMemo(() => {
    let count = 0
    for (const shift of activeShifts) {
      for (const d of days) {
        if ((cells.get(cellKey(d, shift.id))?.length ?? 0) > 0) count++
      }
    }
    return count
  }, [activeShifts, days, cells])
  const emptySlots = Math.max(0, totalSlots - filledSlots)
  const scheduledActiveCount = useMemo(() => {
    const activeIds = new Set(activeEmployees.map(e => e.id))
    const seen = new Set<string>()
    for (const a of draft) if (activeIds.has(a.employee_id)) seen.add(a.employee_id)
    return seen.size
  }, [activeEmployees, draft])

  const isCellDirty = (date: string, shiftId: string) => {
    const cur = cells.get(cellKey(date, shiftId)) ?? []
    const orig = assignments.filter(a => a.work_date === date && a.shift_id === shiftId)
    if (cur.length !== orig.length) return true
    const origMap = new Map(orig.map(a => [a.id, a]))
    return cur.some(a => {
      const o = origMap.get(a.id)
      return !o || o.employee_id !== a.employee_id || (o.change_reason ?? null) !== (a.change_reason ?? null)
    })
  }

  const goTo = (href: string, label: string) => {
    if (busy) return
    if (hasUnsaved) {
      setDialog({ kind: 'unsavedNav', href, label })
      return
    }
    startTransition(() => router.push(href, { scroll: false }))
  }

  const handleToggleEmployee = (date: string, shiftId: string, employeeId: string) => {
    setFlash(null)
    setDraft(prev => toggleDraftEmployee(prev, assignments, date, shiftId, employeeId))
  }

  const handleRemoveAssignment = (assignmentId: string) => {
    setFlash(null)
    setDraft(prev => removeDraftAssignment(prev, assignmentId))
  }

  const handleReplaceAssignment = (assignmentId: string, newEmployeeId: string, reason: string | null) => {
    setFlash(null)
    setDraft(prev => replaceDraftEmployee(prev, assignmentId, newEmployeeId, reason))
  }

  const handleCopyPreviousWeek = () => {
    const activeEmpIds = new Set(activeEmployees.map(e => e.id))
    const activeShiftIds = new Set(activeShifts.map(s => s.id))
    const { next, added } = copyPreviousWeekToDraft(draft, assignments, previousWeekAssignments, activeEmpIds, activeShiftIds)
    if (added === 0) {
      setFlash({ success: true, message: 'Semua pola jadwal dari minggu lalu sudah ada pada minggu ini.' })
      return
    }
    setDraft(next)
    setFlash({ success: true, message: `${added} penugasan disalin dari minggu lalu ke draft. Sesuaikan bila perlu lalu tekan Simpan Jadwal.` })
  }

  const handleDiscard = () => {
    setDraft(assignments)
    setFlash(null)
  }

  async function saveDraftToServer(): Promise<boolean> {
    if (!hasUnsaved) return true
    setSaving(true)
    setFlash(null)
    const form = new FormData()
    form.set('business_id', businessId)
    form.set('changes', JSON.stringify({
      additions: diff.additions,
      removals: diff.removals,
      replacements: diff.replacements,
    }))
    try {
      const result = await saveScheduleBatch(form)
      setFlash(result)
      if (result.success) setBrushEmployeeId(null)
      return result.success
    } catch {
      setFlash({ success: false, message: 'Perubahan jadwal belum berhasil disimpan. Silakan coba kembali.' })
      return false
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveAll() {
    if (!hasUnsaved || busy) return
    const ok = await saveDraftToServer()
    if (ok) refresh()
  }

  async function handleSaveAndNavigate(href: string) {
    const ok = await saveDraftToServer()
    if (!ok) {
      setDialog(null)
      return
    }
    setDialog(null)
    startTransition(() => router.push(href, { scroll: false }))
  }

  const doneShift = (result: ScheduleActionResult) => {
    setDialog(null)
    setFlash(result)
    refresh()
  }

  const diffParts: string[] = []
  if (diff.additions.length) diffParts.push(`+${diff.additions.length} tambah`)
  if (diff.replacements.length) diffParts.push(`${diff.replacements.length} ganti`)
  if (diff.removals.length) diffParts.push(`-${diff.removals.length} hapus`)

  const brushName = brushEmployeeId ? names.get(brushEmployeeId) : null
  const isMonth = range.mode === 'month'
  const prevUnit = isMonth ? 'Bulan lalu' : 'Minggu lalu'
  const currentUnit = isMonth ? 'Bulan ini' : 'Minggu ini'
  const nextUnit = isMonth ? 'Bulan depan' : 'Minggu depan'

  return (
    <div className={cx('space-y-5', hasUnsaved && 'pb-20')}>
      {/* Bar Navigasi Periode: Minggu / Bulan, Geser Lalu-Depan, Lompat ke Tanggal/Bulan */}
      <div className="flex flex-col gap-3 rounded-2xl border border-gray-200/70 bg-white p-3.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Switch Minggu / Bulan */}
          <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50/80 p-0.5" role="group" aria-label="Mode tampilan">
            <button
              type="button"
              disabled={busy}
              aria-pressed={!isMonth}
              onClick={() => !isMonth || goTo(scheduleHref('week', switchModeAnchor(range, 'week')), 'tampilan Minggu')}
              className={cx(
                'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all',
                !isMonth ? 'bg-espresso-900 text-white shadow-xs' : 'text-gray-600 hover:bg-white hover:text-gray-900'
              )}
            >
              Minggu
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={isMonth}
              onClick={() => isMonth || goTo(scheduleHref('month', switchModeAnchor(range, 'month')), 'tampilan Bulan')}
              className={cx(
                'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all',
                isMonth ? 'bg-espresso-900 text-white shadow-xs' : 'text-gray-600 hover:bg-white hover:text-gray-900'
              )}
            >
              Bulan
            </button>
          </div>

          {/* Label periode + badge status */}
          <div className="flex items-center gap-2 pl-1">
            <span className="text-sm font-semibold text-gray-900">{rangeLabel(range)}</span>
            {isCurrentRange && <Badge tone="gold">{currentUnit}</Badge>}
            {isFutureRange && <Badge tone="sky">Mendatang</Badge>}
            {isPastRange && <Badge tone="gray">Lampau</Badge>}
          </div>
        </div>

        {/* Kontrol Geser & Lompat Periode */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => goTo(scheduleHref(range.mode, prevAnchor(range)), prevUnit)}
            className={ui.btnSecondary + ' px-3 py-2 text-xs'}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{prevUnit}</span>
          </button>

          {!isCurrentRange && (
            <button
              type="button"
              disabled={busy}
              onClick={() => goTo(scheduleHref(range.mode, isMonth ? today.slice(0, 7) : today), currentUnit)}
              className={ui.btnGhost + ' border border-gray-200 px-3 py-2 text-xs'}
            >
              {currentUnit}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => goTo(scheduleHref(range.mode, nextAnchor(range)), nextUnit)}
            className={ui.btnDark + ' px-3 py-2 text-xs'}
          >
            <span>{nextUnit}</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {/* Lompat langsung ke minggu/bulan tertentu */}
          <label className="relative inline-flex items-center">
            <span className="sr-only">{isMonth ? 'Pilih bulan' : 'Pilih tanggal minggu'}</span>
            {isMonth ? (
              <input
                type="month"
                disabled={busy}
                value={range.anchor}
                onChange={e => e.target.value && goTo(scheduleHref('month', e.target.value), `bulan ${e.target.value}`)}
                className="rounded-xl border border-gray-200 bg-gray-50/70 px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:border-gray-300 focus:border-blue-400 focus:bg-white focus:outline-none disabled:opacity-50"
                title="Lompat ke bulan tertentu"
              />
            ) : (
              <input
                type="date"
                disabled={busy}
                value={range.from}
                onChange={e => e.target.value && goTo(scheduleHref('week', e.target.value), `minggu ${e.target.value}`)}
                className="rounded-xl border border-gray-200 bg-gray-50/70 px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:border-gray-300 focus:border-blue-400 focus:bg-white focus:outline-none disabled:opacity-50"
                title="Lompat ke tanggal / minggu tertentu"
              />
            )}
          </label>
        </div>
      </div>

      {flash && <Notice tone={flash.success ? 'success' : 'error'} role="status">{flash.message}</Notice>}

      {/* Ringkasan KPI Real-time */}
      {activeShifts.length > 0 && employees.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Slot Terisi"
            value={<>{filledSlots}<span className="text-sm font-normal text-gray-400"> / {totalSlots}</span></>}
            hint={totalSlots > 0 ? `${Math.round((filledSlots / totalSlots) * 100)}% cakupan shift · ${draft.length} penugasan` : undefined}
            icon={CalendarCheck2}
            tone="gold"
          />
          <StatCard
            label="Pegawai Terjadwal"
            value={<>{scheduledActiveCount}<span className="text-sm font-normal text-gray-400"> / {activeEmployees.length}</span></>}
            hint="Pegawai aktif yang masuk rentang ini"
            icon={UserCheck}
            tone="green"
          />
          <StatCard
            label="Slot Kosong"
            value={emptySlots}
            hint={emptySlots === 0 ? 'Semua shift sudah terisi' : 'Shift belum ada petugas'}
            icon={CalendarDays}
            tone={emptySlots === 0 ? 'green' : 'amber'}
            valueClassName={emptySlots === 0 ? 'text-emerald-700' : 'text-amber-700'}
          />
          <StatCard
            label="Shift Ganda"
            value={overlaps.size}
            hint={overlaps.size === 0 ? 'Tidak ada bentrok antar shift' : 'Pegawai bertugas > 1 shift/hari'}
            icon={AlertTriangle}
            tone={overlaps.size === 0 ? 'gray' : 'amber'}
            valueClassName={overlaps.size === 0 ? 'text-gray-900' : 'text-amber-700'}
          />
        </div>
      )}

      {/* Panel Utama Jadwal */}
      <Panel
        data
        loading={busy}
        className="overflow-hidden"
        bodyClassName=""
        title={
          <span className="flex items-center gap-2">
            <span>Papan Jadwal</span>
            {hasUnsaved && <Badge tone="gold">{diff.totalChanges} belum disimpan</Badge>}
          </span>
        }
        description="Pilih pegawai di bar Isi Cepat untuk klik-langsung ke sel, atau klik sel mana saja untuk kelola detail. Tekan Simpan Jadwal setelah selesai."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!isMonth && previousWeekAssignments.length > 0 && activeShifts.length > 0 && activeEmployees.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCopyPreviousWeek}
                className={ui.btnSecondary + ' px-3 py-2 text-xs'}
                title="Salin jadwal minggu sebelumnya ke draft minggu ini"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Salin minggu lalu
              </button>
            )}
            {hasUnsaved && (
              <>
                <button type="button" disabled={busy} onClick={handleDiscard} className={ui.btnSecondary + ' px-3 py-2 text-xs'}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Batalkan
                </button>
                <button type="button" disabled={busy} onClick={handleSaveAll} className={ui.btnPrimary + ' px-3.5 py-2 text-xs'}>
                  {saving ? <LoadingSpinner /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
                  {saving ? 'Menyimpan...' : `Simpan Jadwal (${diff.totalChanges})`}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={!businessId || busy}
              onClick={() => { setFlash(null); setDialog({ kind: 'shift', shift: null }) }}
              className={ui.btnSecondary + ' px-3 py-2 text-xs'}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Shift
            </button>
          </div>
        }
      >
        {activeShifts.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="Belum ada shift"
            description='Tambahkan shift lebih dulu, misalnya "Pagi" dan "Siang".'
            action={
              <button type="button" disabled={!businessId} onClick={() => setDialog({ kind: 'shift', shift: null })} className={ui.btnPrimary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Tambah Shift Pertama
              </button>
            }
          />
        ) : employees.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Belum ada pegawai"
            description={isSupervisor ? 'Hubungi Owner untuk menambahkan daftar pegawai pada cabang ini.' : 'Tambahkan pegawai di halaman Gaji Pegawai agar bisa dijadwalkan.'}
            action={!isSupervisor ? <Link href="/dashboard/payroll" className={ui.btnSecondary}>Buka Gaji Pegawai</Link> : undefined}
          />
        ) : (
          <>
            {/* Bar Isi Cepat (Quick-Assign Palette) */}
            {activeEmployees.length > 0 && (
              <div className="border-b border-gray-100 bg-gray-50/60 px-4 py-3 sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                    <Sparkles className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    Isi Cepat:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeEmployees.map(emp => {
                      const active = brushEmployeeId === emp.id
                      const tone = toneByEmployee.get(emp.id) ?? STAFF_TONES[0]
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          disabled={busy}
                          aria-pressed={active}
                          onClick={() => setBrushEmployeeId(active ? null : emp.id)}
                          className={cx(
                            'inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-xs font-medium transition-all',
                            active
                              ? 'bg-espresso-900 text-white shadow-sm ring-2 ring-blue-400/70'
                              : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-blue-50/60 hover:ring-blue-300'
                          )}
                        >
                          <span className={cx(
                            'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                            active ? 'bg-blue-500 text-white' : tone.avatar
                          )}>
                            {active ? <Check className="h-3 w-3" aria-hidden="true" /> : initials(emp.name)}
                          </span>
                          <span className="max-w-28 truncate">{emp.name}</span>
                        </button>
                      )
                    })}
                  </div>
                  {brushEmployeeId && (
                    <button
                      type="button"
                      onClick={() => setBrushEmployeeId(null)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-200/70 hover:text-gray-800"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" /> Selesai Isi Cepat
                    </button>
                  )}
                </div>
                {brushName && (
                  <p className="mt-2 text-xs text-blue-800">
                    Mode Isi Cepat aktif untuk <strong>{brushName}</strong> — klik sel mana saja di tabel untuk menambah/menghapus tanpa membuka popup (tekan <kbd className="rounded bg-white px-1.5 py-0.5 text-[11px] ring-1 ring-gray-200">Esc</kbd> untuk selesai).
                  </p>
                )}
              </div>
            )}

            {/* Tabel Jadwal */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-gray-200/70 bg-gray-50/70">
                    <th
                      scope="col"
                      className="sticky left-0 z-20 min-w-36 border-r border-gray-100 bg-gray-50 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 shadow-[4px_0_12px_-8px_rgba(28,24,20,0.12)]"
                    >
                      Shift
                    </th>
                    {days.map(d => {
                      const { weekday, date, weekend } = dayParts(d)
                      const isToday = d === today
                      return (
                        <th
                          key={d}
                          scope="col"
                          className={cx(
                            'px-2 py-2.5 text-center align-bottom transition-colors',
                            isMonth ? 'min-w-30' : 'min-w-34',
                            isToday ? 'border-t-2 border-t-blue-600 bg-blue-50/70' : weekend ? 'bg-amber-50/40' : ''
                          )}
                        >
                          <div className="flex flex-col items-center gap-0.5">
                            <span className={cx(
                              'text-[10px] font-semibold uppercase tracking-wider',
                              isToday ? 'text-blue-700' : weekend ? 'text-amber-700' : 'text-gray-400'
                            )}>
                              {weekday}
                            </span>
                            <span className={cx(
                              'text-xs font-semibold whitespace-nowrap',
                              isToday ? 'text-gray-900' : weekend ? 'text-amber-900' : 'text-gray-700'
                            )}>
                              {date}
                            </span>
                            {isToday && (
                              <span className="mt-0.5 rounded-full bg-blue-600 px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wide text-white">
                                Hari ini
                              </span>
                            )}
                          </div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {activeShifts.map(shift => {
                    const shiftTotal = days.reduce((sum, d) => sum + (cells.get(cellKey(d, shift.id))?.length ?? 0), 0)
                    return (
                      <tr key={shift.id} className="group/row">
                        <th
                          scope="row"
                          className="sticky left-0 z-10 border-r border-gray-100 bg-white px-4 py-3 text-left align-top shadow-[4px_0_12px_-8px_rgba(28,24,20,0.12)]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-gray-900">{shift.name}</p>
                              <p className="mt-0.5 text-[11px] font-normal text-gray-400 tabular-nums">{shiftTotal} tugas</p>
                            </div>
                            <span className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Ubah shift ${shift.name}`}
                                onClick={() => { setFlash(null); setDialog({ kind: 'shift', shift }) }}
                                className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Hapus shift ${shift.name}`}
                                onClick={() => { setFlash(null); setDialog({ kind: 'deleteShift', shift }) }}
                                className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </span>
                          </div>
                        </th>
                        {days.map(d => {
                          const list = cells.get(cellKey(d, shift.id)) ?? []
                          const { weekend } = dayParts(d)
                          const isToday = d === today
                          const dirty = isCellDirty(d, shift.id)
                          const hasBrushEmp = brushEmployeeId ? list.some(a => a.employee_id === brushEmployeeId) : false

                          return (
                            <td
                              key={d}
                              className={cx(
                                'p-1.5 align-top',
                                isToday ? 'bg-blue-50/35' : weekend ? 'bg-amber-50/25' : ''
                              )}
                            >
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  if (brushEmployeeId) {
                                    handleToggleEmployee(d, shift.id, brushEmployeeId)
                                  } else {
                                    setFlash(null)
                                    setDialog({ kind: 'cell', date: d, shift })
                                  }
                                }}
                                aria-label={
                                  brushName
                                    ? `${hasBrushEmp ? 'Hapus' : 'Tambah'} ${brushName} pada ${shift.name}, ${dayLabel(d)}`
                                    : `${shift.name}, ${dayLabel(d)}: ${list.length ? list.map(a => names.get(a.employee_id) ?? '?').join(', ') : 'kosong'}`
                                }
                                className={cx(
                                  'group flex min-h-16 w-full flex-col gap-1.5 rounded-xl border p-1.5 text-left transition-all disabled:opacity-60',
                                  dirty
                                    ? 'border-blue-300 bg-blue-50/60 shadow-xs ring-1 ring-blue-200/70'
                                    : list.length > 0
                                      ? 'border-gray-200/80 bg-white shadow-2xs hover:border-blue-300 hover:shadow-xs'
                                      : 'border-dashed border-gray-200/90 bg-white/50 hover:border-blue-300 hover:bg-blue-50/40',
                                  brushEmployeeId && (hasBrushEmp
                                    ? 'hover:border-red-300 hover:bg-red-50/40'
                                    : 'hover:border-blue-500 hover:bg-blue-50/70')
                                )}
                              >
                                {list.length === 0 ? (
                                  <span className="m-auto flex flex-col items-center gap-0.5 py-1 text-gray-300 transition-colors group-hover:text-blue-500">
                                    <Plus className="h-4 w-4" aria-hidden="true" />
                                    {brushName && (
                                      <span className="max-w-24 truncate text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
                                        +{brushName}
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  list.map(a => {
                                    const empName = names.get(a.employee_id) ?? '?'
                                    const isOverlap = overlaps.has(`${a.work_date}|${a.employee_id}`)
                                    const isAdded = isDraftId(a.id)
                                    const orig = initialById.get(a.id)
                                    const isReplacedDraft = !!orig && (orig.employee_id !== a.employee_id || (orig.change_reason ?? null) !== (a.change_reason ?? null))
                                    const tone = toneByEmployee.get(a.employee_id) ?? STAFF_TONES[0]
                                    const isBrushTarget = brushEmployeeId === a.employee_id

                                    return (
                                      <span
                                        key={a.id}
                                        title={
                                          [
                                            empName,
                                            a.original_employee_id ? `Diganti dari ${names.get(a.original_employee_id) ?? 'pegawai lain'}${a.change_reason ? ` (${a.change_reason})` : ''}` : null,
                                            isOverlap ? 'Bertugas lebih dari 1 shift di hari ini' : null,
                                            isAdded ? 'Draft baru (belum disimpan)' : isReplacedDraft ? 'Penggantian belum disimpan' : null,
                                          ].filter(Boolean).join(' · ')
                                        }
                                        className={cx(
                                          'flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-medium ring-1 ring-inset transition-all',
                                          isOverlap
                                            ? 'bg-amber-50 text-amber-900 ring-amber-300'
                                            : tone.pill,
                                          (isAdded || isReplacedDraft) && 'ring-dashed',
                                          isBrushTarget && 'ring-2 ring-espresso-900/40'
                                        )}
                                      >
                                        <span className={cx(
                                          'flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold',
                                          isOverlap ? 'bg-amber-500 text-white' : tone.avatar
                                        )}>
                                          {initials(empName)}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate">{empName}</span>
                                        {a.original_employee_id && (
                                          <Repeat2 className="h-3 w-3 shrink-0 text-amber-700" aria-label="diganti" />
                                        )}
                                        {(isAdded || isReplacedDraft) && (
                                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" aria-label="belum disimpan" />
                                        )}
                                      </span>
                                    )
                                  })
                                )}
                              </button>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Legenda Ringkas */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-gray-100 bg-gray-50/40 px-4 py-2.5 text-[11px] text-gray-500 sm:px-6">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-600" /> Perubahan belum disimpan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Repeat2 className="h-3.5 w-3.5 text-amber-700" /> Pegawai pengganti
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded bg-amber-200 ring-1 ring-amber-400" /> Bertugas &gt; 1 shift di hari yang sama
              </span>
            </div>
          </>
        )}
      </Panel>

      {overlaps.size > 0 && (
        <Notice tone="warning">
          Ada pegawai berwarna kuning yang bertugas di lebih dari satu shift pada hari yang sama. Ini hanya pengingat — jadwal tetap bisa disimpan.
        </Notice>
      )}

      {/* Estimasi Hari Masuk */}
      <Panel
        data
        className="overflow-hidden"
        bodyClassName={estimate.length === 0 ? '' : 'p-4 sm:p-5'}
        title="Estimasi Hari Masuk"
        description={`Proporsi hari terjadwal dari total ${days.length} hari pada rentang ini. Diperbarui langsung saat Anda menyusun draft.`}
      >
        {estimate.length === 0 ? (
          <EmptyState icon={Users} title="Belum ada pegawai" description={isSupervisor ? 'Belum ada daftar pegawai pada cabang ini.' : 'Tambahkan pegawai di halaman Gaji Pegawai.'} />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {estimate.map(({ employee, days: n, shifts: s }) => {
              const tone = toneByEmployee.get(employee.id) ?? STAFF_TONES[0]
              const pct = days.length > 0 ? Math.min(100, Math.round((n / days.length) * 100)) : 0
              return (
                <div
                  key={employee.id}
                  className="flex flex-col gap-2.5 rounded-xl border border-gray-100 bg-gray-50/50 p-3.5 transition-colors hover:border-gray-200 hover:bg-white"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold', tone.avatar)}>
                        {initials(employee.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-gray-900">
                          {employee.name}
                          {!employee.is_active && <Badge className="ml-1.5 align-middle">nonaktif</Badge>}
                        </p>
                        <p className="truncate text-xs text-gray-400">{employee.job_title ?? 'Pegawai'}</p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-bold text-gray-900">{n} <span className="text-xs font-normal text-gray-500">hari</span></p>
                      {s !== n && <p className="text-[11px] text-amber-700">{s} shift</p>}
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200/70">
                    <div className={cx('h-full rounded-full transition-all duration-300', tone.bar)} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Panel>

      {/* Sticky Save Bar saat ada perubahan belum disimpan */}
      {hasUnsaved && (
        <div
          role="region"
          aria-label="Simpan perubahan jadwal"
          className="sticky bottom-4 z-30 mx-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-espresso-900 px-4 py-3 text-white shadow-xl ring-1 ring-champagne/30 sm:px-5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-champagne/15 text-champagne">
              <Save className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {diff.totalChanges} perubahan belum disimpan
              </p>
              <p className="truncate text-xs text-gray-300">
                {diffParts.join(' · ')}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDiscard}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-gray-200 transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Batalkan
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-400 disabled:opacity-50"
            >
              {saving ? <LoadingSpinner /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
            </button>
          </div>
        </div>
      )}

      {dialog?.kind === 'cell' && (
        <CellModal
          date={dialog.date}
          shift={dialog.shift}
          employees={employees}
          assignments={cells.get(cellKey(dialog.date, dialog.shift.id)) ?? []}
          dayAssignments={draft.filter(a => a.work_date === dialog.date)}
          names={names}
          toneByEmployee={toneByEmployee}
          onToggle={employeeId => handleToggleEmployee(dialog.date, dialog.shift.id, employeeId)}
          onRemove={handleRemoveAssignment}
          onReplace={handleReplaceAssignment}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'shift' && (
        <ShiftModal businessId={businessId} shift={dialog.shift} onClose={() => setDialog(null)} onDone={doneShift} />
      )}
      {dialog?.kind === 'deleteShift' && (
        <DeleteShiftModal businessId={businessId} shift={dialog.shift} onClose={() => setDialog(null)} onDone={doneShift} />
      )}
      {dialog?.kind === 'unsavedNav' && (
        <AdminModal
          title="Ada Perubahan Belum Disimpan"
          description={`Anda memiliki ${diff.totalChanges} perubahan jadwal (${diffParts.join(', ')}) sebelum berpindah ke ${dialog.label}.`}
          pending={saving}
          onClose={() => setDialog(null)}
        >
          <div className="space-y-4 p-5">
            <p className="text-sm text-gray-700">
              Simpan perubahan jadwal ini terlebih dahulu agar tidak hilang saat berpindah periode?
            </p>
            <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-4">
              <button type="button" disabled={saving} onClick={() => setDialog(null)} className={ui.btnGhost}>
                Tetap di sini
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const target = dialog.href
                  setDialog(null)
                  setDraft(assignments)
                  startTransition(() => router.push(target, { scroll: false }))
                }}
                className={ui.btnDangerSoft}
              >
                Buang &amp; Lanjut
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveAndNavigate(dialog.href)}
                className={ui.btnPrimary}
              >
                {saving ? <LoadingSpinner /> : <Save className="h-4 w-4" aria-hidden="true" />}
                {saving ? 'Menyimpan...' : 'Simpan & Lanjut'}
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  )
}

function useSubmit(action: (form: FormData) => Promise<ScheduleActionResult>, prepare: (form: FormData) => void, onDone: (r: ScheduleActionResult) => void) {
  const [pending, setPending] = useState(false), [error, setError] = useState('')
  async function run(form: FormData) {
    if (pending) return
    setPending(true); setError(''); prepare(form)
    try { const result = await action(form); if (result.success) onDone(result); else setError(result.message) }
    catch { setError('Permintaan belum berhasil. Silakan coba kembali.') }
    finally { setPending(false) }
  }
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(new FormData(event.currentTarget))
  }
  return { pending, error, onSubmit }
}

function Footer({ pending, onClose, label, pendingLabel, danger = false }: { pending: boolean; onClose: () => void; label: string; pendingLabel: string; danger?: boolean }) {
  return (
    <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
      <button type="button" disabled={pending} onClick={onClose} className={ui.btnSecondary}>Batal</button>
      <button type="submit" disabled={pending} className={danger ? ui.btnDanger : ui.btnPrimary}>
        {pending && <LoadingSpinner />} {pending ? pendingLabel : label}
      </button>
    </div>
  )
}

const ErrorText = ({ error }: { error: string }) => error ? <Notice tone="error">{error}</Notice> : null

function CellModal({
  date,
  shift,
  employees,
  assignments,
  dayAssignments,
  names,
  toneByEmployee,
  onToggle,
  onRemove,
  onReplace,
  onClose,
}: {
  date: string
  shift: Shift
  employees: ScheduleEmployee[]
  assignments: Assignment[]
  dayAssignments: Assignment[]
  names: Map<string, string>
  toneByEmployee: Map<string, (typeof STAFF_TONES)[number]>
  onToggle: (employeeId: string) => void
  onRemove: (assignmentId: string) => void
  onReplace: (assignmentId: string, newEmployeeId: string, reason: string | null) => void
  onClose: () => void
}) {
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [replaceTarget, setReplaceTarget] = useState('')
  const [replaceReason, setReplaceReason] = useState('')
  const [replaceError, setReplaceError] = useState('')
  const [query, setQuery] = useState('')

  const taken = useMemo(() => new Set(assignments.map(a => a.employee_id)), [assignments])
  const otherShiftEmpIds = useMemo(
    () => new Set(dayAssignments.filter(a => a.shift_id !== shift.id).map(a => a.employee_id)),
    [dayAssignments, shift.id]
  )
  const activeEmployees = useMemo(() => employees.filter(e => e.is_active), [employees])
  const filteredFree = useMemo(() => {
    const q = query.trim().toLowerCase()
    return activeEmployees.filter(e => !taken.has(e.id) && (!q || e.name.toLowerCase().includes(q) || (e.job_title ?? '').toLowerCase().includes(q)))
  }, [activeEmployees, taken, query])

  function submitReplace(event: React.FormEvent, assignmentId: string) {
    event.preventDefault()
    if (!replaceTarget) {
      setReplaceError('Pilih pegawai pengganti.')
      return
    }
    try {
      const cleanReason = validateReason(replaceReason)
      onReplace(assignmentId, replaceTarget, cleanReason)
      setReplacingId(null)
      setReplaceTarget('')
      setReplaceReason('')
      setReplaceError('')
    } catch (err) {
      setReplaceError(err instanceof Error ? err.message : 'Alasan tidak valid.')
    }
  }

  return (
    <AdminModal
      title={`${shift.name} · ${dayLabel(date)}`}
      description="Klik pegawai untuk langsung menambah atau menghapus dari draft. Klik Simpan Jadwal di halaman utama setelah selesai."
      pending={false}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-gray-500">Perubahan langsung masuk draft (belum ke database).</p>
          <button type="button" onClick={onClose} className={ui.btnDark + ' px-4 py-2 text-xs'}>Selesai</button>
        </div>
      }
    >
      <div className="space-y-5 p-5">
        {/* Daftar pegawai yang sedang terjadwal di sel ini */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Bertugas di shift ini ({assignments.length})
            </h3>
          </div>
          {assignments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-5 text-center text-sm text-gray-500">
              Belum ada pegawai dipilih. Klik nama pegawai di bawah untuk menambahkan.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200/80 bg-white">
              {assignments.map(a => {
                const empName = names.get(a.employee_id) ?? 'Pegawai dihapus'
                const tone = toneByEmployee.get(a.employee_id) ?? STAFF_TONES[0]
                const isNewDraft = isDraftId(a.id)
                const hasOtherShift = otherShiftEmpIds.has(a.employee_id)
                const isReplacing = replacingId === a.id
                return (
                  <li key={a.id} className="space-y-2.5 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold', tone.avatar)}>
                          {initials(empName)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-semibold text-gray-900">{empName}</p>
                            {isNewDraft && <Badge tone="gold">draft</Badge>}
                            {hasOtherShift && <Badge tone="amber">shift ganda</Badge>}
                          </div>
                          {a.original_employee_id && (
                            <p className="text-xs text-amber-700">
                              Diganti dari {names.get(a.original_employee_id) ?? 'pegawai lain'}
                              {a.change_reason ? ` · ${a.change_reason}` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!isNewDraft && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplacingId(isReplacing ? null : a.id)
                              setReplaceTarget('')
                              setReplaceReason('')
                              setReplaceError('')
                            }}
                            className={ui.btnGhost + ' px-2.5 py-1.5 text-xs'}
                          >
                            <Repeat2 className="h-3.5 w-3.5" aria-hidden="true" /> Ganti
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemove(a.id)}
                          aria-label={`Hapus ${empName} dari jadwal`}
                          className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {isReplacing && (
                      <form onSubmit={e => submitReplace(e, a.id)} className="space-y-2.5 rounded-xl border border-gray-200/70 bg-gray-50/80 p-3">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <select
                            value={replaceTarget}
                            onChange={e => { setReplaceTarget(e.target.value); setReplaceError('') }}
                            required
                            aria-label="Pegawai pengganti"
                            className={input}
                          >
                            <option value="" disabled>Pilih pengganti…</option>
                            {activeEmployees
                              .filter(e => e.id !== a.employee_id && !taken.has(e.id))
                              .map(e => (
                                <option key={e.id} value={e.id}>{e.name}</option>
                              ))}
                          </select>
                          <input
                            value={replaceReason}
                            onChange={e => setReplaceReason(e.target.value)}
                            maxLength={200}
                            placeholder="Alasan (mis. sakit / izin)"
                            aria-label="Alasan penggantian"
                            className={input}
                          />
                        </div>
                        <ErrorText error={replaceError} />
                        <div className="flex justify-end gap-2">
                          <button type="button" onClick={() => setReplacingId(null)} className={ui.btnGhost + ' px-3 py-1.5 text-xs'}>Batal</button>
                          <button type="submit" className={ui.btnPrimary + ' px-3 py-1.5 text-xs'}>Terapkan ke Draft</button>
                        </div>
                      </form>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* Pilihan cepat tambah pegawai (multi-klik instan) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Tambah Pegawai (klik langsung)
            </h3>
            {activeEmployees.length > 6 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Cari nama…"
                  aria-label="Cari pegawai"
                  className="w-40 rounded-lg border border-gray-200 bg-gray-50/70 py-1 pl-8 pr-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>

          {filteredFree.length === 0 ? (
            <p className="rounded-xl bg-gray-50 px-3.5 py-3 text-center text-xs text-gray-500">
              {query.trim() ? 'Tidak ada pegawai yang cocok dengan pencarian.' : 'Semua pegawai aktif sudah terjadwal di shift ini.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filteredFree.map(emp => {
                const tone = toneByEmployee.get(emp.id) ?? STAFF_TONES[0]
                const hasOtherShift = otherShiftEmpIds.has(emp.id)
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => onToggle(emp.id)}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-gray-200/80 bg-white px-3 py-2.5 text-left transition-all hover:border-blue-400 hover:bg-blue-50/50 hover:shadow-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold', tone.avatar)}>
                        {initials(emp.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">{emp.name}</p>
                        <p className="truncate text-[11px] text-gray-400">
                          {hasOtherShift ? <span className="font-medium text-amber-700">Sudah ada shift lain hari ini</span> : (emp.job_title ?? 'Pegawai')}
                        </p>
                      </div>
                    </div>
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </AdminModal>
  )
}

function ShiftModal({ businessId, shift, onClose, onDone }: { businessId: string; shift: Shift | null; onClose: () => void; onDone: (r: ScheduleActionResult) => void }) {
  const { pending, error, onSubmit } = useSubmit(saveShift, f => { f.set('business_id', businessId); f.set('id', shift?.id ?? '') }, onDone)
  return (
    <AdminModal title={shift ? 'Ubah Shift' : 'Tambah Shift'} description="Cukup nama, misalnya Pagi, Siang, atau Malam." pending={pending} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4 p-5">
        <fieldset disabled={pending}>
          <label htmlFor="shift-name" className="mb-1 block text-sm font-medium text-gray-700">Nama shift</label>
          <input id="shift-name" name="name" required maxLength={40} defaultValue={shift?.name ?? ''} className={input} />
        </fieldset>
        <ErrorText error={error} />
        <Footer pending={pending} onClose={onClose} label="Simpan" pendingLabel="Menyimpan..." />
      </form>
    </AdminModal>
  )
}

function DeleteShiftModal({ businessId, shift, onClose, onDone }: { businessId: string; shift: Shift; onClose: () => void; onDone: (r: ScheduleActionResult) => void }) {
  const { pending, error, onSubmit } = useSubmit(deleteShift, f => { f.set('business_id', businessId); f.set('id', shift.id) }, onDone)
  return (
    <AdminModal title="Hapus Shift" description="Seluruh jadwal pada shift ini ikut terhapus." pending={pending} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4 p-5">
        <p className="text-sm text-gray-700">Hapus shift <strong>{shift.name}</strong> beserta semua penugasannya di semua tanggal?</p>
        <ErrorText error={error} />
        <Footer pending={pending} onClose={onClose} label="Hapus Shift" pendingLabel="Menghapus..." danger />
      </form>
    </AdminModal>
  )
}
