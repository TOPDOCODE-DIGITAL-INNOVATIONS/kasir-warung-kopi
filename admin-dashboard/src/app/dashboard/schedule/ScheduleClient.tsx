'use client'

import { useState } from 'react'
import { CalendarDays, Pencil, Plus, Repeat2, Trash2, Users } from 'lucide-react'
import Link from 'next/link'
import AdminModal from '@/components/AdminModal'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Badge, EmptyState, Notice, Panel, ui } from '@/components/ui'
import { usePendingRefresh } from '@/hooks/usePendingRefresh'
import { assignSchedule, deleteShift, removeSchedule, replaceSchedule, saveShift } from './actions'
import { cellKey, dayLabel, groupCells, overlapKeys, workDayEstimate, type Assignment, type ScheduleEmployee, type Shift } from './domain'
import type { ScheduleActionResult } from './types'

const input = ui.inputBare

type Props = { businessId: string; days: string[]; today: string; shifts: Shift[]; employees: ScheduleEmployee[]; assignments: Assignment[] }
type Dialog =
  | { kind: 'cell'; date: string; shift: Shift }
  | { kind: 'shift'; shift: Shift | null }
  | { kind: 'deleteShift'; shift: Shift }

export default function ScheduleClient({ businessId, days, today, shifts, employees, assignments }: Props) {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [flash, setFlash] = useState<ScheduleActionResult | null>(null)
  const { refreshing, refresh } = usePendingRefresh()
  const done = (result: ScheduleActionResult, close = true) => { if (close) setDialog(null); setFlash(result); refresh() }

  const names = new Map(employees.map(e => [e.id, e.name]))
  const cells = groupCells(assignments, employees)
  const overlaps = overlapKeys(assignments)
  const estimate = workDayEstimate(assignments, employees)
  const activeShifts = shifts.filter(s => s.is_active)
  const weekend = (d: string) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())

  return (
    <div className="space-y-4">
      {flash && <Notice tone={flash.success ? 'success' : 'error'} role="status">{flash.message}</Notice>}

      <Panel data loading={refreshing} className="overflow-hidden" bodyClassName="" title="Jadwal"
        description="Klik sebuah sel untuk menambah, mengganti, atau menghapus pegawai pada shift dan tanggal itu."
        actions={<button type="button" disabled={!businessId} onClick={() => { setFlash(null); setDialog({ kind: 'shift', shift: null }) }} className={ui.btnPrimary + ' px-3 py-2'}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Shift</button>}>
        {activeShifts.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Belum ada shift" description='Tambahkan shift lebih dulu, misalnya "Pagi" dan "Siang".' />
        ) : employees.length === 0 ? (
          <EmptyState icon={Users} title="Belum ada pegawai" description="Tambahkan pegawai di halaman Gaji Pegawai agar bisa dijadwalkan."
            action={<Link href="/dashboard/payroll" className={ui.btnSecondary}>Buka Gaji Pegawai</Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/60">
                  <th scope="col" className="sticky left-0 z-10 min-w-28 bg-gray-50 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Shift</th>
                  {days.map(d => (
                    <th key={d} scope="col" className={'min-w-28 px-2 py-2.5 text-center text-xs font-semibold ' + (d === today ? 'text-blue-700' : weekend(d) ? 'text-amber-700' : 'text-gray-500')}>
                      {dayLabel(d)}{d === today && <span className="ml-1 text-[10px] uppercase">· hari ini</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeShifts.map(shift => (
                  <tr key={shift.id} className="border-b border-gray-100 last:border-0">
                    <th scope="row" className="sticky left-0 z-10 bg-white px-4 py-2 text-left align-top text-sm font-medium text-gray-900">
                      <div className="flex items-center justify-between gap-1">
                        <span>{shift.name}</span>
                        <span className="flex">
                          <button type="button" aria-label={`Ubah shift ${shift.name}`} onClick={() => { setFlash(null); setDialog({ kind: 'shift', shift }) }} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><Pencil className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label={`Hapus shift ${shift.name}`} onClick={() => { setFlash(null); setDialog({ kind: 'deleteShift', shift }) }} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                        </span>
                      </div>
                    </th>
                    {days.map(d => {
                      const list = cells.get(cellKey(d, shift.id)) ?? []
                      return (
                        <td key={d} className={'p-1 align-top ' + (d === today ? 'bg-blue-50/40' : '')}>
                          <button type="button" disabled={refreshing} onClick={() => { setFlash(null); setDialog({ kind: 'cell', date: d, shift }) }}
                            aria-label={`${shift.name}, ${dayLabel(d)}: ${list.length ? list.map(a => names.get(a.employee_id) ?? '?').join(', ') : 'kosong'}`}
                            className="flex min-h-12 w-full flex-col gap-1 rounded-lg border border-dashed border-gray-200 p-1 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/50 disabled:opacity-60">
                            {list.length === 0 ? <span className="m-auto text-gray-300"><Plus className="h-4 w-4" aria-hidden="true" /></span> : list.map(a => (
                              <span key={a.id} title={a.original_employee_id ? `Diganti dari ${names.get(a.original_employee_id) ?? 'pegawai lain'}${a.change_reason ? ` · ${a.change_reason}` : ''}` : undefined}
                                className={'truncate rounded-md px-1.5 py-0.5 text-xs font-medium ' + (overlaps.has(`${a.work_date}|${a.employee_id}`) ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-800')}>
                                {a.original_employee_id && <Repeat2 className="mr-0.5 inline h-3 w-3 align-[-2px]" aria-label="diganti" />}
                                {names.get(a.employee_id) ?? '?'}
                              </span>
                            ))}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {overlaps.size > 0 && <Notice tone="info">Nama berwarna kuning bertugas di lebih dari satu shift pada hari yang sama. Ini hanya peringatan.</Notice>}

      <Panel data className="overflow-hidden" bodyClassName="" title="Estimasi hari masuk"
        description="Jumlah tanggal berbeda tempat pegawai terjadwal pada rentang yang ditampilkan. Hanya perkiraan, bukan absensi.">
        {estimate.length === 0 ? <EmptyState icon={Users} title="Belum ada pegawai" description="Tambahkan pegawai di halaman Gaji Pegawai." /> : (
          <ul className="divide-y divide-gray-100">
            {estimate.map(({ employee, days: n, shifts: s }) => (
              <li key={employee.id} className="flex items-center justify-between gap-3 px-5 py-3 sm:px-6">
                <p className="truncate text-sm font-medium text-gray-900">{employee.name}{!employee.is_active && <Badge className="ml-2 align-middle">nonaktif</Badge>}</p>
                <p className="shrink-0 text-sm tabular-nums text-gray-700"><span className="font-semibold">{n}</span> hari{s !== n && <span className="text-xs text-gray-500"> · {s} shift</span>}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {dialog?.kind === 'cell' && <CellModal businessId={businessId} date={dialog.date} shift={dialog.shift} employees={employees}
        assignments={cells.get(cellKey(dialog.date, dialog.shift.id)) ?? []} names={names} onClose={() => setDialog(null)} onDone={r => done(r, false)} />}
      {dialog?.kind === 'shift' && <ShiftModal businessId={businessId} shift={dialog.shift} onClose={() => setDialog(null)} onDone={r => done(r)} />}
      {dialog?.kind === 'deleteShift' && <DeleteShiftModal businessId={businessId} shift={dialog.shift} onClose={() => setDialog(null)} onDone={r => done(r)} />}
    </div>
  )
}

function useSubmit(action: (form: FormData) => Promise<ScheduleActionResult>, prepare: (form: FormData) => void, onDone: (r: ScheduleActionResult) => void) {
  const [pending, setPending] = useState(false), [error, setError] = useState('')
  async function submit(form: FormData) {
    setPending(true); setError(''); prepare(form)
    try { const result = await action(form); if (result.success) onDone(result); else setError(result.message) }
    catch { setError('Permintaan belum berhasil. Silakan coba kembali.') }
    finally { setPending(false) }
  }
  return { pending, error, submit }
}

function Footer({ pending, onClose, label, pendingLabel, danger = false }: { pending: boolean; onClose: () => void; label: string; pendingLabel: string; danger?: boolean }) {
  return <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
    <button type="button" disabled={pending} onClick={onClose} className={ui.btnSecondary}>Batal</button>
    <button type="submit" disabled={pending} className={danger ? ui.btnDanger : ui.btnPrimary}>{pending && <LoadingSpinner />} {pending ? pendingLabel : label}</button>
  </div>
}

const ErrorText = ({ error }: { error: string }) => error ? <Notice tone="error">{error}</Notice> : null

function CellModal({ businessId, date, shift, employees, assignments, names, onClose, onDone }: {
  businessId: string; date: string; shift: Shift; employees: ScheduleEmployee[]; assignments: Assignment[]
  names: Map<string, string>; onClose: () => void; onDone: (r: ScheduleActionResult) => void
}) {
  const [replacing, setReplacing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const taken = new Set(assignments.map(a => a.employee_id))
  const free = employees.filter(e => e.is_active && !taken.has(e.id))
  const add = useSubmit(assignSchedule, f => { f.set('business_id', businessId); f.set('work_date', date); f.set('shift_id', shift.id) }, onDone)
  const replace = useSubmit(replaceSchedule, f => { f.set('business_id', businessId); f.set('id', replacing ?? '') }, r => { setReplacing(null); onDone(r) })

  async function remove(id: string) {
    setBusy(id); setError('')
    const form = new FormData(); form.set('business_id', businessId); form.set('id', id)
    try { const result = await removeSchedule(form); if (result.success) onDone(result); else setError(result.message) }
    catch { setError('Permintaan belum berhasil. Silakan coba kembali.') }
    finally { setBusy(null) }
  }

  return <AdminModal title={`${shift.name} · ${dayLabel(date)}`} description="Pegawai yang bertugas pada shift dan tanggal ini." pending={add.pending || replace.pending || busy !== null} onClose={onClose}>
    <div className="space-y-4 p-5">
      {assignments.length === 0 ? <p className="text-sm text-gray-500">Belum ada pegawai terjadwal.</p> : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
          {assignments.map(a => (
            <li key={a.id} className="space-y-2 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">{names.get(a.employee_id) ?? 'Pegawai dihapus'}</p>
                  {a.original_employee_id && <p className="text-xs text-amber-700">Diganti dari {names.get(a.original_employee_id) ?? 'pegawai lain'}{a.change_reason ? ` · ${a.change_reason}` : ''}</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => setReplacing(replacing === a.id ? null : a.id)} className={ui.btnGhost}><Repeat2 className="h-4 w-4" aria-hidden="true" /> Ganti</button>
                  <button type="button" disabled={busy === a.id} onClick={() => remove(a.id)} aria-label={`Hapus ${names.get(a.employee_id) ?? 'pegawai'} dari jadwal`}
                    className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50">{busy === a.id ? <LoadingSpinner /> : <Trash2 className="h-4 w-4" />}</button>
                </div>
              </div>
              {replacing === a.id && (
                <form action={replace.submit} className="space-y-2 rounded-lg bg-gray-50 p-3">
                  <fieldset disabled={replace.pending} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select name="employee_id" required defaultValue="" aria-label="Pegawai pengganti" className={input}>
                      <option value="" disabled>Pilih pengganti…</option>
                      {employees.filter(e => e.is_active && e.id !== a.employee_id && !taken.has(e.id)).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <input name="reason" maxLength={200} placeholder="Alasan (mis. sakit)" aria-label="Alasan penggantian" className={input} />
                  </fieldset>
                  <ErrorText error={replace.error} />
                  <button type="submit" disabled={replace.pending} className={ui.btnPrimary + ' px-3 py-2'}>{replace.pending && <LoadingSpinner />} Ganti pegawai</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={error} />
      <form action={add.submit} className="space-y-2">
        <label htmlFor="sched-employee" className="block text-sm font-medium text-gray-700">Tambah pegawai</label>
        <div className="flex gap-2">
          <select id="sched-employee" name="employee_id" required defaultValue="" disabled={add.pending || free.length === 0} className={input}>
            <option value="" disabled>{free.length ? 'Pilih pegawai…' : 'Semua pegawai aktif sudah terjadwal'}</option>
            {free.map(e => <option key={e.id} value={e.id}>{e.name}{e.job_title ? ` · ${e.job_title}` : ''}</option>)}
          </select>
          <button type="submit" disabled={add.pending || free.length === 0} className={ui.btnPrimary + ' shrink-0'}>{add.pending ? <LoadingSpinner /> : <Plus className="h-4 w-4" aria-hidden="true" />} Tambah</button>
        </div>
        <ErrorText error={add.error} />
      </form>
      <div className="flex justify-end border-t border-gray-100 pt-4"><button type="button" onClick={onClose} className={ui.btnSecondary}>Selesai</button></div>
    </div>
  </AdminModal>
}

function ShiftModal({ businessId, shift, onClose, onDone }: { businessId: string; shift: Shift | null; onClose: () => void; onDone: (r: ScheduleActionResult) => void }) {
  const { pending, error, submit } = useSubmit(saveShift, f => { f.set('business_id', businessId); f.set('id', shift?.id ?? '') }, onDone)
  return <AdminModal title={shift ? 'Ubah Shift' : 'Tambah Shift'} description="Cukup nama, misalnya Pagi, Siang, atau Malam." pending={pending} onClose={onClose}>
    <form action={submit} className="space-y-4 p-5">
      <fieldset disabled={pending}>
        <label htmlFor="shift-name" className="mb-1 block text-sm font-medium text-gray-700">Nama shift</label>
        <input id="shift-name" name="name" required maxLength={40} defaultValue={shift?.name ?? ''} className={input} />
      </fieldset>
      <ErrorText error={error} />
      <Footer pending={pending} onClose={onClose} label="Simpan" pendingLabel="Menyimpan..." />
    </form>
  </AdminModal>
}

function DeleteShiftModal({ businessId, shift, onClose, onDone }: { businessId: string; shift: Shift; onClose: () => void; onDone: (r: ScheduleActionResult) => void }) {
  const { pending, error, submit } = useSubmit(deleteShift, f => { f.set('business_id', businessId); f.set('id', shift.id) }, onDone)
  return <AdminModal title="Hapus Shift" description="Seluruh jadwal pada shift ini ikut terhapus." pending={pending} onClose={onClose}>
    <form action={submit} className="space-y-4 p-5">
      <p className="text-sm text-gray-700">Hapus shift <strong>{shift.name}</strong> beserta semua penugasannya di semua tanggal?</p>
      <ErrorText error={error} />
      <Footer pending={pending} onClose={onClose} label="Hapus Shift" pendingLabel="Menghapus..." danger />
    </form>
  </AdminModal>
}
