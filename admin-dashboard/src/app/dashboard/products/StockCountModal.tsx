'use client'

import { useEffect, useState } from 'react'
import AdminModal from '@/components/AdminModal'
import LoadingSpinner from '@/components/LoadingSpinner'
import { ui } from '@/components/ui'
import { recordStockCount } from './actions'
import { normalizeQuantity, restoreCounts, stockChange } from './domain'
import type { ProductRow } from './types'

const qty = (value: number) => value.toLocaleString('id-ID', { maximumFractionDigits: 6 })
const unitLabel = (code: string) => code === 'l' ? 'L' : code
const signed = (delta: number) => delta === 0 ? 'sesuai' : `selisih ${delta > 0 ? '+' : ''}${qty(delta)}`

/** Hasil hitung satu baris; null = belum diisi. */
function check(product: ProductRow, value: string) {
  if (!value.trim()) return null
  try {
    if (product.pendingOperation) throw new Error('Selesaikan pembelian tertunda melalui Riwayat.')
    const after = stockChange(product.stock, 'count', normalizeQuantity(value))
    return { after, delta: Number((after - product.stock).toFixed(6)), error: '' }
  } catch (cause) { return { after: 0, delta: 0, error: cause instanceof Error ? cause.message : 'Jumlah tidak valid.' } }
}

export default function StockCountModal({ products, businessId, onClose, onSaved }: {
  products: ProductRow[]; businessId: string; onClose: () => void; onSaved: (message: string) => void
}) {
  const storageKey = `stock-count:${businessId}`
  const [operation] = useState(() => crypto.randomUUID())
  const tracked = products.filter(product => product.stock >= 0)
  // Modal hanya dirender setelah klik di browser, jadi localStorage aman dibaca di sini.
  const [counts, setCounts] = useState<Record<string, string>>(() => {
    try { return restoreCounts(localStorage.getItem(storageKey), tracked) } catch { return {} }
  })
  const [search, setSearch] = useState(''), [note, setNote] = useState(''), [review, setReview] = useState(false)
  const [pending, setPending] = useState(false), [error, setError] = useState('')

  useEffect(() => {
    try {
      const draft = Object.fromEntries(products.filter(p => counts[p.inventoryId]?.trim()).map(p => [p.inventoryId, { quantity: counts[p.inventoryId], version: p.version }]))
      if (Object.keys(draft).length) localStorage.setItem(storageKey, JSON.stringify(draft))
      else localStorage.removeItem(storageKey)
    } catch { /* penyimpanan penuh/diblokir: opname tetap jalan tanpa draf */ }
  }, [counts, products, storageKey])

  const filled = tracked.flatMap(product => {
    const result = check(product, counts[product.inventoryId] ?? '')
    return result ? [{ product, ...result }] : []
  })
  const invalid = filled.filter(row => row.error)
  const shown = tracked.filter(product => `${product.name} ${product.sku}`.toLocaleLowerCase('id').includes(search.toLocaleLowerCase('id')))

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !filled.length) return
    setError('')
    if (invalid.length) { setError(`${invalid[0].product.name}: ${invalid[0].error}`); return }
    if (!review) { setReview(true); return }
    setPending(true)
    try {
      const form = new FormData()
      form.set('business_id', businessId); form.set('operation_id', operation); form.set('note', note)
      form.set('lines', JSON.stringify(filled.map(({ product }) => ({ product_id: product.inventoryId, version: product.version, mode: 'count', quantity: normalizeQuantity(counts[product.inventoryId]), reason: '' }))))
      const result = await recordStockCount(form)
      if (result.success) {
        try { localStorage.removeItem(storageKey) } catch { /* draf lama akan dibuang karena versinya berubah */ }
        onSaved(result.message)
      } else { setError(result.message); setReview(false) }
    } catch { setError('Perubahan belum berhasil disimpan. Isian Anda tetap ada, silakan coba kembali.') }
    finally { setPending(false) }
  }

  return <AdminModal title="Stok Opname" description={`${filled.length} dari ${tracked.length} produk terisi`} fullOnMobile pending={pending} onClose={onClose}
    footer={<div className="space-y-3">
      {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex gap-3 sm:justify-end">
        <button type="button" disabled={pending} onClick={review ? () => setReview(false) : onClose} className={`${ui.btnSecondary} flex-1 justify-center sm:flex-none`}>{review ? 'Kembali' : 'Tutup'}</button>
        <button type="submit" form="stock-count-form" disabled={pending || !filled.length} className={`${ui.btnPrimary} flex-1 justify-center sm:flex-none`}>{pending && <LoadingSpinner className="mr-2" />}{pending ? 'Menyimpan...' : review ? `Simpan ${filled.length} Produk` : 'Tinjau & Simpan'}</button>
      </div>
    </div>}>
    <form id="stock-count-form" onSubmit={submit} aria-busy={pending}>
      {!review ? <>
        <div className="sticky top-0 z-10 space-y-2 border-b border-gray-100 bg-white p-4">
          <p className="rounded-xl bg-blue-50 p-3 text-xs text-blue-800">Hitung barang di rak, lalu isi <strong>sisa</strong>-nya. Kosongkan jika belum dihitung. Isi <strong>0</strong> jika habis. Isian tersimpan sementara di perangkat ini.</p>
          <input type="search" aria-label="Cari produk opname" placeholder="Cari nama / SKU..." value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} className={`${ui.inputBare} w-full`} />
        </div>
        <ul className="divide-y divide-gray-100">{shown.map(product => {
          const value = counts[product.inventoryId] ?? '', result = check(product, value)
          return <li key={product.inventoryId} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <label htmlFor={`count-${product.inventoryId}`} className="block break-words font-semibold">{product.name}</label>
              <p className="text-xs text-gray-500">Tercatat {qty(product.stock)} {unitLabel(product.unitCode)}</p>
              {result && <p className={`mt-0.5 text-xs font-medium ${result.error ? 'text-red-600' : result.delta ? 'text-amber-700' : 'text-emerald-700'}`}>{result.error || signed(result.delta)}</p>}
            </div>
            <input id={`count-${product.inventoryId}`} inputMode="decimal" autoComplete="off" enterKeyHint="next" placeholder="Sisa" value={value}
              onChange={event => { setCounts(previous => ({ ...previous, [product.inventoryId]: event.target.value })); setError('') }}
              // Enter pada keyboard HP pindah ke produk berikutnya, bukan menyimpan.
              onKeyDown={event => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                const inputs = [...event.currentTarget.form!.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')]
                inputs[inputs.indexOf(event.currentTarget) + 1]?.focus()
              }}
              className={`${ui.inputBare} h-12 !w-24 shrink-0 text-center !text-lg font-semibold`} />
            <span className="w-8 shrink-0 text-xs text-gray-500">{unitLabel(product.unitCode)}</span>
          </li>
        })}</ul>
        {!shown.length && <p className="p-8 text-center text-sm text-gray-500">{tracked.length ? 'Tidak ada produk yang cocok.' : 'Belum ada produk yang stoknya dihitung.'}</p>}
      </> : <div className="space-y-4 p-4">
        <p className="text-sm text-gray-600">Periksa dulu. Stok akan diganti dengan angka sisa di bawah ini.</p>
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">{filled.map(({ product, after, delta }) =>
          <li key={product.inventoryId} className="flex items-center justify-between gap-3 p-3 text-sm">
            <span className="min-w-0 break-words font-medium">{product.name}</span>
            <span className="shrink-0 text-right"><span className="block">{qty(product.stock)} → <strong>{qty(after)}</strong> {unitLabel(product.unitCode)}</span><span className={`text-xs ${delta ? 'text-amber-700' : 'text-emerald-700'}`}>{signed(delta)}</span></span>
          </li>)}
        </ul>
        <label className="block text-sm text-gray-700">Catatan (opsional)<textarea rows={2} value={note} maxLength={500} onChange={event => setNote(event.target.value)} className={`${ui.inputBare} mt-2 w-full`} /></label>
      </div>}
    </form>
  </AdminModal>
}
