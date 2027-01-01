'use client'

import { useState, type FormEvent } from 'react'
import { Building2, Edit, Mail, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import AdminModal from '@/components/AdminModal'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Badge, EmptyState, Notice, Panel, ui } from '@/components/ui'
import {
  createDashboardSupervisor,
  deleteDashboardSupervisor,
  updateDashboardSupervisor,
  type DashboardSupervisorRow,
} from './supervisor-actions'
import type { UserActionResult } from './types'

type BranchOption = { id: string; name: string }

const inputCls = ui.inputBare

function SupervisorFormModal({
  supervisor,
  branches,
  activeBranchId,
  onClose,
  onSaved,
}: {
  supervisor: DashboardSupervisorRow | null
  branches: BranchOption[]
  activeBranchId: string | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const isEdit = !!supervisor
  const [name, setName] = useState(supervisor?.name ?? '')
  const [email, setEmail] = useState(supervisor?.email ?? '')
  const [password, setPassword] = useState('')
  const [isActive, setIsActive] = useState(supervisor?.isActive ?? true)
  const [selectedBranches, setSelectedBranches] = useState<string[]>(() => {
    if (supervisor) return supervisor.branchIds
    return activeBranchId ? [activeBranchId] : branches[0] ? [branches[0].id] : []
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  function toggleBranch(id: string) {
    setSelectedBranches((prev) => (prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    if (selectedBranches.length === 0) {
      setError('Pilih minimal satu cabang untuk ditugaskan.')
      return
    }
    setPending(true)
    setError('')
    const form = new FormData()
    if (supervisor) form.set('supervisor_id', supervisor.supervisorId)
    form.set('name', name.trim())
    if (!isEdit) form.set('email', email.trim())
    if (password) form.set('password', password)
    form.set('is_active', isActive ? 'true' : 'false')
    for (const id of selectedBranches) form.append('branch_ids', id)

    try {
      const result: UserActionResult = isEdit
        ? await updateDashboardSupervisor(form)
        : await createDashboardSupervisor(form)
      if (result.success) onSaved(result.message)
      else setError(result.message)
    } catch {
      setError('Perubahan akun Supervisor belum berhasil disimpan. Silakan coba kembali.')
    } finally {
      setPending(false)
    }
  }

  return (
    <AdminModal
      title={isEdit ? 'Edit Supervisor Dashboard' : 'Tambah Supervisor Dashboard'}
      description="Akun login dashboard khusus operasional: Produk & Stok (termasuk HPP), Supplier, User Kasir, Jadwal Staff, dan Sinkronisasi."
      pending={pending}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-5" aria-busy={pending}>
        <Notice tone="info">
          Supervisor <strong>tidak dapat melihat</strong> Overview omzet, Transaksi, Rekap Keuangan, Pengeluaran, Modal, Gaji Pegawai, Backup, maupun Token Cabang.
        </Notice>

        <fieldset disabled={pending} className="space-y-4">
          <div>
            <label htmlFor="sup-name" className="mb-1.5 block text-sm font-medium text-gray-700">Nama</label>
            <input
              id="sup-name"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Siti Rahma"
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor="sup-email" className="mb-1.5 block text-sm font-medium text-gray-700">Email login</label>
            <input
              id="sup-email"
              type="email"
              required={!isEdit}
              disabled={isEdit}
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="supervisor@email.com"
              className={inputCls}
            />
            {isEdit && <p className="mt-1 text-xs text-gray-500">Email login tidak dapat diubah.</p>}
          </div>

          <div>
            <label htmlFor="sup-password" className="mb-1.5 block text-sm font-medium text-gray-700">
              {isEdit ? 'Password baru (opsional)' : 'Password awal'}
            </label>
            <input
              id="sup-password"
              type="password"
              autoComplete="new-password"
              required={!isEdit}
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isEdit ? 'Kosongkan jika tidak ingin mengubah password' : 'Minimal 8 karakter'}
              className={inputCls}
            />
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-gray-700">Cabang yang dikelola</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {branches.map((branch) => {
                const checked = selectedBranches.includes(branch.id)
                return (
                  <label
                    key={branch.id}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                      checked ? 'border-blue-400 bg-blue-50/70 text-gray-900' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBranch(branch.id)}
                      className="h-4 w-4 accent-blue-600"
                    />
                    <span className="truncate font-medium">{branch.name}</span>
                  </label>
                )
              })}
            </div>
          </div>

          {isEdit && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-gray-200 bg-gray-50/60 p-3 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-blue-600"
              />
              <span>
                <span className="font-medium text-gray-900">Akun aktif</span>
                <span className="mt-0.5 block text-xs text-gray-500">Matikan jika ingin sementara menghentikan akses login Supervisor ini.</span>
              </span>
            </label>
          )}
        </fieldset>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
          <button type="button" disabled={pending} onClick={onClose} className={ui.btnSecondary}>Batal</button>
          <button type="submit" disabled={pending} className={ui.btnPrimary}>
            {pending && <LoadingSpinner />}
            {pending ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Buat Akun Supervisor'}
          </button>
        </div>
      </form>
    </AdminModal>
  )
}

function DeleteSupervisorModal({
  supervisor,
  onClose,
  onSaved,
}: {
  supervisor: DashboardSupervisorRow
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    const form = new FormData()
    form.set('supervisor_id', supervisor.supervisorId)
    try {
      const result = await deleteDashboardSupervisor(form)
      if (result.success) onSaved(result.message)
      else setError(result.message)
    } catch {
      setError('Akun Supervisor belum berhasil dihapus. Silakan coba kembali.')
    } finally {
      setPending(false)
    }
  }

  return (
    <AdminModal
      title="Hapus Supervisor Dashboard"
      description={`${supervisor.name} · ${supervisor.email}`}
      pending={pending}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-5" aria-busy={pending}>
        <p className="text-sm text-gray-700">
          Cabut seluruh akses dashboard dan hapus akun Supervisor <strong>{supervisor.name}</strong>? Data produk, jadwal, dan stok yang pernah dicatat tetap tersimpan.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
          <button type="button" disabled={pending} onClick={onClose} className={ui.btnSecondary}>Batal</button>
          <button type="submit" disabled={pending} className={ui.btnDanger}>
            {pending && <LoadingSpinner />}
            {pending ? 'Menghapus...' : 'Hapus Supervisor'}
          </button>
        </div>
      </form>
    </AdminModal>
  )
}

export default function SupervisorSection({
  supervisors,
  branches,
  activeBranchId,
  refreshing,
  onChanged,
}: {
  supervisors: DashboardSupervisorRow[]
  branches: BranchOption[]
  activeBranchId: string | null
  refreshing: boolean
  onChanged: (message: string) => void
}) {
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit' | 'delete'; supervisor: DashboardSupervisorRow } | null>(null)
  const branchNames = new Map(branches.map((b) => [b.id, b.name]))

  function done(message: string) {
    setModal(null)
    onChanged(message)
  }

  return (
    <>
      <Panel
        loading={refreshing}
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-700" aria-hidden="true" />
            <span>Supervisor Dashboard</span>
            <span className="text-sm font-normal text-gray-400">{supervisors.length} akun</span>
          </span>
        }
        description="Akun login dashboard untuk membantu kelola Produk & Stok (termasuk HPP), Supplier, User Kasir, Jadwal Staff, dan Sinkronisasi — tanpa akses ke omzet, transaksi, rekap keuangan, pengeluaran, maupun gaji."
        actions={
          <button
            type="button"
            disabled={refreshing || branches.length === 0}
            onClick={() => setModal({ kind: 'create' })}
            className={ui.btnPrimary + ' px-3.5 py-2 text-xs'}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Tambah Supervisor
          </button>
        }
      >
        {supervisors.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="Belum ada Supervisor Dashboard"
            description="Buat akun Supervisor agar tim Anda bisa membantu mengatur stok, produk, user kasir, dan jadwal tanpa melihat data keuangan usaha."
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {supervisors.map((sup) => (
              <li
                key={sup.supervisorId}
                className="flex flex-col justify-between rounded-2xl border border-gray-200/70 bg-white p-4 transition-all hover:border-blue-200 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-gray-900">{sup.name}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-gray-500">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
                        <span className="truncate">{sup.email}</span>
                      </p>
                    </div>
                    <Badge tone={sup.isActive ? 'green' : 'gray'}>{sup.isActive ? 'Aktif' : 'Nonaktif'}</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {sup.branchIds.map((id) => (
                      <Badge key={id} tone="sky">
                        <Building2 className="h-3 w-3" aria-hidden="true" />
                        {branchNames.get(id) ?? 'Cabang'}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-end gap-1 border-t border-gray-100 pt-3">
                  <button
                    type="button"
                    aria-label={`Edit Supervisor ${sup.name}`}
                    onClick={() => setModal({ kind: 'edit', supervisor: sup })}
                    className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-blue-50 hover:text-blue-700"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus Supervisor ${sup.name}`}
                    onClick={() => setModal({ kind: 'delete', supervisor: sup })}
                    className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {(modal?.kind === 'create' || modal?.kind === 'edit') && (
        <SupervisorFormModal
          supervisor={modal.kind === 'edit' ? modal.supervisor : null}
          branches={branches}
          activeBranchId={activeBranchId}
          onClose={() => setModal(null)}
          onSaved={done}
        />
      )}
      {modal?.kind === 'delete' && (
        <DeleteSupervisorModal
          supervisor={modal.supervisor}
          onClose={() => setModal(null)}
          onSaved={done}
        />
      )}
    </>
  )
}
