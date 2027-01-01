'use client'

import { useState } from 'react'
import { Minus, PackagePlus, ClipboardCheck, Plus, Trash2, Utensils } from 'lucide-react'
import AdminModal from '@/components/AdminModal'
import LoadingSpinner from '@/components/LoadingSpinner'
import { ui } from '@/components/ui'
import { recordStockCount } from './actions'
import { normalizeQuantity, stepQuantity, stockChange } from './domain'
import type { ProductRow } from './types'

const modes = [
  { value: 'count', label: 'Hitung ulang', help: 'Isi jumlah yang ada sekarang', icon: ClipboardCheck, field: 'Sisa stok sekarang' },
  { value: 'addition', label: 'Tambah', help: 'Barang masuk di luar pembelian', icon: PackagePlus, field: 'Jumlah ditambah' },
  { value: 'usage', label: 'Dipakai', help: 'Terpakai, bukan terjual', icon: Utensils, field: 'Jumlah dipakai' },
  { value: 'damage', label: 'Rusak', help: 'Rusak atau dibuang', icon: Trash2, field: 'Jumlah rusak' },
]
const qty = (value: number) => value.toLocaleString('id-ID', { maximumFractionDigits: 6 })
const stepper = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50'

export default function StockUpdateModal({ product, businessId, onClose, onSaved }: {
  product: ProductRow; businessId: string; onClose: () => void; onSaved: (message: string) => void
}) {
  const [operation] = useState(() => crypto.randomUUID())
  const [mode, setMode] = useState('count'), [quantity, setQuantity] = useState(''), [reason, setReason] = useState('')
  const [pending, setPending] = useState(false), [error, setError] = useState('')
  const active = modes.find(m => m.value === mode)!, unit = product.unitCode === 'l' ? 'L' : product.unitCode

  let after: number | null = null, invalid = ''
  if (quantity.trim()) {
    try { after = stockChange(product.stock, mode, normalizeQuantity(quantity)) }
    catch (cause) { invalid = cause instanceof Error ? cause.message : 'Jumlah tidak valid.' }
  }
  const needsReason = mode !== 'count'
  const blocked = product.pendingOperation ? 'Produk ini punya pembelian tertunda. Selesaikan dulu melalui Riwayat.' : ''

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || after === null || blocked) return
    setPending(true); setError('')
    try {
      const form = new FormData()
      form.set('business_id', businessId); form.set('operation_id', operation)
      form.set('lines', JSON.stringify([{ product_id: product.inventoryId, version: product.version, mode, quantity: normalizeQuantity(quantity), reason }]))
      const result = await recordStockCount(form)
      if (result.success) onSaved(result.message)
      else setError(result.message)
    } catch { setError('Perubahan belum berhasil disimpan. Silakan coba kembali.') }
    finally { setPending(false) }
  }

  return <AdminModal title="Update Stok" description={`${product.name} · tercatat ${qty(product.stock)} ${unit}`} pending={pending} onClose={onClose}>
    <form onSubmit={submit} className="space-y-5 p-5" aria-busy={pending}>
      <fieldset disabled={pending} className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-gray-700">Apa yang mau dicatat?</legend>
          <div className="grid grid-cols-2 gap-2">{modes.map(({ value, label, help, icon: Icon }) =>
            <label key={value} className={`cursor-pointer rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-blue-200 ${mode === value ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}>
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => { setMode(value); setError('') }} className="sr-only" />
              <span className="flex items-center gap-2 text-sm font-semibold"><Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{label}</span>
              <span className="mt-1 block text-xs text-gray-500">{help}</span>
            </label>)}
          </div>
        </fieldset>
        <div>
          <label htmlFor="stock-quantity" className="mb-2 block text-sm font-medium text-gray-700">{active.field} ({unit})</label>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Kurangi 1" onClick={() => setQuantity(stepQuantity(quantity, -1))} className={stepper}><Minus className="h-5 w-5" /></button>
            <input id="stock-quantity" inputMode="decimal" autoComplete="off" required value={quantity} onChange={event => { setQuantity(event.target.value); setError('') }} placeholder="0" className={`${ui.inputBare} h-12 min-w-0 flex-1 text-center !text-lg font-semibold`} />
            <button type="button" aria-label="Tambah 1" onClick={() => setQuantity(stepQuantity(quantity, 1))} className={stepper}><Plus className="h-5 w-5" /></button>
          </div>
        </div>
        <div>
          <label htmlFor="stock-reason" className="mb-2 block text-sm font-medium text-gray-700">{needsReason ? 'Alasan (wajib)' : 'Catatan (opsional)'}</label>
          <input id="stock-reason" value={reason} required={needsReason} maxLength={500} onChange={event => setReason(event.target.value)} placeholder={needsReason ? 'Contoh: tumpah, dipakai tester, bonus supplier' : ''} className={`${ui.inputBare} w-full`} />
        </div>
      </fieldset>
      <p aria-live="polite" className={`rounded-xl p-3 text-center text-sm ${invalid || blocked ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-600'}`}>
        {blocked || invalid || (after === null ? 'Isi jumlah untuk melihat hasilnya.' : <>Stok {qty(product.stock)} → <strong className="text-lg text-gray-900">{qty(after)}</strong> {unit}</>)}
      </p>
      {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex gap-3 border-t border-gray-100 pt-4 sm:justify-end">
        <button type="button" disabled={pending} onClick={onClose} className={`${ui.btnSecondary} flex-1 justify-center sm:flex-none`}>Batal</button>
        <button type="submit" disabled={pending || after === null || !!blocked} className={`${ui.btnPrimary} flex-1 justify-center sm:flex-none`}>{pending && <LoadingSpinner className="mr-2" />}{pending ? 'Menyimpan...' : 'Simpan'}</button>
      </div>
    </form>
  </AdminModal>
}
