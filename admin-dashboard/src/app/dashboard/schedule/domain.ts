/** Logika murni Jadwal Staff: tanpa dependensi agar mudah dites. */

export type Shift = { id: string; name: string; sort_order: number; is_active: boolean }

export type Assignment = {
  id: string; work_date: string; shift_id: string; employee_id: string
  original_employee_id: string | null; change_reason: string | null
}

export type ScheduleEmployee = { id: string; name: string; job_title: string | null; is_active: boolean }

export type ViewMode = 'week' | 'month'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DAY_MS = 86_400_000

export function validDate(s: unknown): s is string {
  return typeof s === 'string' && DATE_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
}

export function addDays(date: string, delta: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10)
}

/** Senin dari minggu yang memuat tanggal ini. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay() // 0 = Minggu
  return addDays(date, -((dow + 6) % 7))
}

export function dateRange(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

export function shiftPeriod(period: string, delta: number): string {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

export type Range = { mode: ViewMode; from: string; to: string; anchor: string; days: string[] }

/** Rentang tampilan dari query string (`v` = week|month, `d` = tanggal/bulan); jatuh ke hari ini. */
export function resolveRange(view: unknown, anchor: unknown, today: string): Range {
  const v = Array.isArray(view) ? view[0] : view
  const a = Array.isArray(anchor) ? anchor[0] : anchor
  const mode: ViewMode = v === 'month' ? 'month' : 'week'
  if (mode === 'month') {
    const period = typeof a === 'string' && MONTH_RE.test(a.slice(0, 7)) ? a.slice(0, 7) : today.slice(0, 7)
    const from = `${period}-01`, to = addDays(`${shiftPeriod(period, 1)}-01`, -1)
    return { mode, from, to, anchor: period, days: dateRange(from, to) }
  }
  const day = validDate(a) ? a : today
  const from = weekStart(day), to = addDays(from, 6)
  return { mode, from, to, anchor: from, days: dateRange(from, to) }
}

export function prevAnchor(r: Range): string {
  return r.mode === 'month' ? shiftPeriod(r.anchor, -1) : addDays(r.anchor, -7)
}
export function nextAnchor(r: Range): string {
  return r.mode === 'month' ? shiftPeriod(r.anchor, 1) : addDays(r.anchor, 7)
}

/** Pertahankan bulan/tanggal yang sedang dilihat saat berpindah antara tampilan Minggu dan Bulan. */
export function switchModeAnchor(r: Range, targetMode: ViewMode): string {
  if (targetMode === r.mode) return r.anchor
  return targetMode === 'month' ? r.from.slice(0, 7) : `${r.anchor}-01`
}

const dayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const weekdayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', timeZone: 'UTC' })
const shortDateFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const rangeFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthFmt = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const dayLabel = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`))
export function dayParts(d: string): { weekday: string; date: string; weekend: boolean } {
  const dt = new Date(`${d}T00:00:00Z`)
  const dow = dt.getUTCDay()
  return { weekday: weekdayFmt.format(dt), date: shortDateFmt.format(dt), weekend: dow === 0 || dow === 6 }
}
export function rangeLabel(r: Range): string {
  return r.mode === 'month'
    ? monthFmt.format(new Date(`${r.anchor}-01T00:00:00Z`))
    : `${rangeFmt.format(new Date(`${r.from}T00:00:00Z`))} – ${rangeFmt.format(new Date(`${r.to}T00:00:00Z`))}`
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Penugasan dikelompokkan per `tanggal|shift`, urut nama pegawai. */
export function cellKey(date: string, shiftId: string) { return `${date}|${shiftId}` }

export function groupCells(assignments: Assignment[], employees: ScheduleEmployee[]): Map<string, Assignment[]> {
  const names = new Map(employees.map(e => [e.id, e.name]))
  const cells = new Map<string, Assignment[]>()
  for (const a of assignments) {
    const key = cellKey(a.work_date, a.shift_id)
    const list = cells.get(key)
    if (list) list.push(a); else cells.set(key, [a])
  }
  for (const list of cells.values()) {
    list.sort((x, y) => (names.get(x.employee_id) ?? '').localeCompare(names.get(y.employee_id) ?? '', 'id'))
  }
  return cells
}

/** Tanggal dan pegawai yang bertugas lebih dari satu shift di hari yang sama (hanya peringatan). */
export function overlapKeys(assignments: Assignment[]): Set<string> {
  const counts = new Map<string, number>()
  for (const a of assignments) {
    const key = `${a.work_date}|${a.employee_id}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return new Set([...counts].filter(([, n]) => n > 1).map(([k]) => k))
}

export type EmployeeDays = { employee: ScheduleEmployee; days: number; shifts: number }

/** Estimasi hari masuk per pegawai: jumlah tanggal berbeda yang terjadwal. */
export function workDayEstimate(assignments: Assignment[], employees: ScheduleEmployee[]): EmployeeDays[] {
  const days = new Map<string, Set<string>>(), shifts = new Map<string, number>()
  for (const a of assignments) {
    if (!days.has(a.employee_id)) days.set(a.employee_id, new Set())
    days.get(a.employee_id)!.add(a.work_date)
    shifts.set(a.employee_id, (shifts.get(a.employee_id) ?? 0) + 1)
  }
  return employees
    .map(employee => ({ employee, days: days.get(employee.id)?.size ?? 0, shifts: shifts.get(employee.id) ?? 0 }))
    .filter(row => row.employee.is_active || row.days > 0)
    .sort((a, b) => b.days - a.days || a.employee.name.localeCompare(b.employee.name, 'id'))
}

// ---------------------------------------------------------------------------
// Draft lokal & selisih (diff) untuk penyimpanan batch sekali klik
// ---------------------------------------------------------------------------

export const DRAFT_ID_PREFIX = 'draft:'
export const isDraftId = (id: string) => id.startsWith(DRAFT_ID_PREFIX)

/** Tambah atau hapus pegawai pada satu sel di draft lokal. Jika mengembalikan penugasan asal dari DB, ID aslinya dipulihkan. */
export function toggleDraftEmployee(
  current: Assignment[],
  initial: Assignment[],
  workDate: string,
  shiftId: string,
  employeeId: string
): Assignment[] {
  const existing = current.find(a => a.work_date === workDate && a.shift_id === shiftId && a.employee_id === employeeId)
  if (existing) {
    return current.filter(a => a.id !== existing.id)
  }
  const currentIds = new Set(current.map(a => a.id))
  const restorable = initial.find(
    a => a.work_date === workDate && a.shift_id === shiftId && a.employee_id === employeeId && !currentIds.has(a.id)
  )
  if (restorable) return [...current, restorable]
  return [
    ...current,
    {
      id: `${DRAFT_ID_PREFIX}${workDate}|${shiftId}|${employeeId}`,
      work_date: workDate,
      shift_id: shiftId,
      employee_id: employeeId,
      original_employee_id: null,
      change_reason: null,
    },
  ]
}

export function removeDraftAssignment(current: Assignment[], assignmentId: string): Assignment[] {
  return current.filter(a => a.id !== assignmentId)
}

/** Salin pola jadwal minggu sebelumnya (+7 hari) ke draft minggu saat ini (hanya pegawai & shift aktif, tanpa duplikat). */
export function copyPreviousWeekToDraft(
  current: Assignment[],
  initial: Assignment[],
  prevWeekAssignments: Assignment[],
  activeEmployeeIds: Set<string>,
  activeShiftIds: Set<string>
): { next: Assignment[]; added: number } {
  let next = current
  let added = 0
  for (const a of prevWeekAssignments) {
    if (!activeEmployeeIds.has(a.employee_id) || !activeShiftIds.has(a.shift_id)) continue
    const targetDate = addDays(a.work_date, 7)
    const exists = next.some(x => x.work_date === targetDate && x.shift_id === a.shift_id && x.employee_id === a.employee_id)
    if (exists) continue
    next = toggleDraftEmployee(next, initial, targetDate, a.shift_id, a.employee_id)
    added++
  }
  return { next, added }
}

/** Ganti pegawai pada satu penugasan di draft lokal (menjaga original_employee_id sama seperti RPC admin_replace_schedule). */
export function replaceDraftEmployee(
  current: Assignment[],
  assignmentId: string,
  newEmployeeId: string,
  reason: string | null
): Assignment[] {
  const target = current.find(a => a.id === assignmentId)
  if (!target) return current
  if (target.employee_id === newEmployeeId) return current
  if (current.some(a => a.id !== assignmentId && a.work_date === target.work_date && a.shift_id === target.shift_id && a.employee_id === newEmployeeId)) {
    return current
  }
  if (isDraftId(target.id)) {
    return current.map(a =>
      a.id === assignmentId
        ? { ...a, id: `${DRAFT_ID_PREFIX}${a.work_date}|${a.shift_id}|${newEmployeeId}`, employee_id: newEmployeeId }
        : a
    )
  }
  const origin = target.original_employee_id ?? target.employee_id
  const backToOrigin = newEmployeeId === origin
  return current.map(a =>
    a.id === assignmentId
      ? {
          ...a,
          employee_id: newEmployeeId,
          original_employee_id: backToOrigin ? null : origin,
          change_reason: backToOrigin ? null : reason,
        }
      : a
  )
}

export type ScheduleDiff = {
  additions: { work_date: string; shift_id: string; employee_id: string }[]
  removals: string[]
  replacements: { id: string; employee_id: string; reason: string | null }[]
  totalChanges: number
}

/** Hitung perubahan bersih antara data database (initial) dan draft saat ini (current). */
export function computeScheduleDiff(initial: Assignment[], current: Assignment[]): ScheduleDiff {
  const initialById = new Map(initial.map(a => [a.id, a]))
  const currentById = new Map(current.map(a => [a.id, a]))

  const removals: string[] = []
  const replacements: ScheduleDiff['replacements'] = []
  const additions: ScheduleDiff['additions'] = []

  for (const orig of initial) {
    const cur = currentById.get(orig.id)
    if (!cur) {
      removals.push(orig.id)
    } else if (cur.employee_id !== orig.employee_id || (cur.change_reason ?? null) !== (orig.change_reason ?? null)) {
      replacements.push({ id: orig.id, employee_id: cur.employee_id, reason: cur.change_reason ?? null })
    }
  }

  for (const cur of current) {
    if (!initialById.has(cur.id)) {
      additions.push({ work_date: cur.work_date, shift_id: cur.shift_id, employee_id: cur.employee_id })
    }
  }

  return {
    additions,
    removals,
    replacements,
    totalChanges: additions.length + removals.length + replacements.length,
  }
}

export function validateShiftName(value: unknown): string {
  const name = String(value ?? '').trim()
  if (!name || name.length > 40) throw new Error('Nama shift wajib diisi, maksimal 40 karakter.')
  return name
}

export function validateReason(value: unknown): string | null {
  const reason = String(value ?? '').trim()
  if (reason.length > 200) throw new Error('Alasan maksimal 200 karakter.')
  return reason || null
}
