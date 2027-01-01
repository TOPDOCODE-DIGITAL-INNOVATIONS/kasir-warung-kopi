'use client'

import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { useState } from 'react'
import { PAYMENT_LABELS, rupiah } from '@/lib/format'
import LoadingLink from '@/components/LoadingLink'
import { EdCard, MetricStrip, ShareBar, ed, shortRupiah } from '@/components/editorial'
import TransactionList from './transactions/TransactionList'
import { formatRange } from '@/lib/book-period'
import TopProductsModal from './TopProductsModal'
import type { OverviewRange, summarizeOverview } from './overview-domain'
import type { TxRow } from './transactions/types'

type Props = {
  summary: ReturnType<typeof summarizeOverview> & { recent: TxRow[] }
  range: OverviewRange
  showBusiness: boolean
}

// Gradasi espresso-stone terpadu: netral hangat, puncak transaksi ditandai warna ink.
const SHADES = ['#181411', '#855829', '#a0978b', '#c9bfb0', '#e6e0d6']
const INK = '#181411', BAR = '#c9bfb0', LINE = '#e6e0d6', MUTED = '#71685e'

export default function DashboardClient(p: Props) {
  const [showProducts, setShowProducts] = useState(false)
  const s = p.summary
  const rangeLabel = formatRange(p.range.start, p.range.end)
  const dayFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const longDay = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  const chartData = s.daily.map(day => ({
    name: dayFormat.format(new Date(`${day.day}T00:00:00Z`)),
    full: longDay.format(new Date(`${day.day}T00:00:00Z`)),
    sales: day.sales,
  }))
  const peak = chartData.reduce<(typeof chartData)[number] | null>((best, day) => (day.sales > (best?.sales ?? 0) ? day : best), null)
  const activeDays = s.daily.filter(day => day.count > 0).length
  const top = s.topProducts.slice(0, 8)
  const totalQty = s.topProducts.reduce((sum, item) => sum + item.qty, 0)
  const balance = s.income - s.expenses

  return (
    <div className="space-y-4">
      <MetricStrip items={[
        { label: 'Penjualan', value: rupiah(s.sales), note: `Pemasukan ${rupiah(s.income)}`,
          info: 'Total nilai penjualan pada rentang terpilih, termasuk rekap manual. Pemasukan = penjualan + kelebihan bayar.' },
        { label: 'Jumlah transaksi', value: s.count.toLocaleString('id-ID'), note: `${activeDays} dari ${s.daily.length} hari ada penjualan`,
          info: 'Jumlah transaksi kasir berstatus selesai pada rentang terpilih.' },
        { label: 'Rata-rata per transaksi', value: s.count ? rupiah(Math.round(s.txSales / s.count)) : '—', note: 'Transaksi kasir saja',
          info: 'Penjualan kasir dibagi jumlah transaksi. Rekap manual tidak ikut dihitung.' },
        { label: 'Pengeluaran', value: rupiah(s.expenses), note: 'Admin & kasir',
          info: 'Total pengeluaran dari admin dan kasir pada rentang terpilih.' },
        { label: 'Bon belum lunas', value: rupiah(s.unpaidDebt), note: 'Dari transaksi rentang ini',
          tone: s.unpaidDebt > 0 ? 'negative' : 'ink',
          info: 'Sisa tagihan pelanggan (bon) dari transaksi pada rentang ini yang belum dibayar.' },
      ]} />

      <div className="flex flex-wrap gap-4">
        <EdCard className="flex-[2_1_520px]" title="Penjualan harian"
          meta={peak && peak.sales > 0 ? `Tertinggi ${peak.name} · ${rupiah(peak.sales)}` : rangeLabel} bodyClassName="px-2 pb-3 pt-5">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 11 }} minTickGap={12} />
                <YAxis axisLine={false} tickLine={false} width={52} tick={{ fill: MUTED, fontSize: 11 }} tickFormatter={(v: number) => shortRupiah(v)} />
                <Tooltip cursor={{ fill: '#f6f3ee' }}
                  contentStyle={{ borderRadius: 8, border: `1px solid ${LINE}`, boxShadow: '0 4px 12px rgb(24 20 17 / 0.08)', fontSize: 12, color: INK }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.full ?? ''}
                  formatter={(value) => [rupiah(Number(value)), 'Penjualan']} />
                <Bar dataKey="sales" radius={[4, 4, 0, 0]} maxBarSize={32}>
                  {chartData.map(day => <Cell key={day.full} fill={peak && peak.sales > 0 && day.full === peak.full ? INK : BAR} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </EdCard>

        <EdCard className="flex-[1_1_300px]" title="Metode pembayaran" meta={`${s.count.toLocaleString('id-ID')} transaksi`} bodyClassName="space-y-4 p-5">
          {s.payments.length === 0 ? <p className="py-10 text-center text-[13px] text-muted">Belum ada penjualan pada rentang ini.</p> : <>
            <div role="img" aria-label={`Porsi metode bayar: ${s.payments.map(m => `${PAYMENT_LABELS[m.type] ?? m.type} ${Math.round(m.total / (s.txSales || 1) * 100)}%`).join(', ')}`}
              className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-line-soft">
              {s.payments.map((m, i) => <span key={m.type} style={{ width: `${(m.total / (s.txSales || 1)) * 100}%`, background: SHADES[Math.min(i, SHADES.length - 1)] }} />)}
            </div>
            <ul>
              {s.payments.map((m, i) => <li key={m.type} className="flex items-center gap-2.5 border-b border-line-soft py-2.5 text-[13px] last:border-0">
                <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: SHADES[Math.min(i, SHADES.length - 1)] }} />
                <span className="min-w-0 flex-1 truncate text-ink">{PAYMENT_LABELS[m.type] ?? m.type} <span className="text-xs text-muted">· {m.count} trx</span></span>
                <span className="w-10 text-right text-xs tabular-nums text-muted">{Math.round(m.total / (s.txSales || 1) * 100)}%</span>
                <span className="w-28 text-right font-medium tabular-nums text-ink">{rupiah(m.total)}</span>
              </li>)}
            </ul>
          </>}
        </EdCard>
      </div>

      <div className="flex flex-wrap gap-4">
        <EdCard className="flex-[2_1_520px]" title="Produk terlaris" meta="Berdasarkan jumlah terjual"
          actions={<button type="button" onClick={() => setShowProducts(true)} aria-haspopup="dialog" className={ed.link}>Semua produk</button>}>
          {top.length === 0 ? <p className="px-5 py-12 text-center text-[13px] text-muted">Belum ada penjualan pada rentang ini.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px]">
                <thead><tr>
                  <th scope="col" className={`${ed.th} w-10`}>#</th>
                  <th scope="col" className={ed.th}>Produk</th>
                  <th scope="col" className={`${ed.th} text-right`}>Terjual</th>
                  <th scope="col" className={`${ed.th} w-44`}>Porsi terjual</th>
                </tr></thead>
                <tbody>{top.map((item, i) => <tr key={item.key} className={ed.row}>
                  <td className={`${ed.td} text-muted`}>{i + 1}</td>
                  <td className={`${ed.td} max-w-0 truncate font-medium`} title={item.name}>{item.name}</td>
                  <td className={`${ed.td} text-right`}>{item.qty.toLocaleString('id-ID')}</td>
                  <td className={ed.td}><ShareBar value={item.qty} total={totalQty} /></td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </EdCard>

        <EdCard className="flex-[1_1_300px]" title="Arus kas" meta={rangeLabel}
          actions={<LoadingLink href="/dashboard/recap" className={ed.link}>Rekap keuangan</LoadingLink>}>
          <dl className="px-5 py-1 text-[13.5px]">
            {[['Penjualan', s.sales], ['Kelebihan bayar', s.overpay], ['Pemasukan', s.income], ['Pengeluaran', -s.expenses]].map(([label, value]) =>
              <div key={label} className="flex justify-between gap-3 border-b border-line-soft py-2.5">
                <dt className="text-muted">{label}</dt><dd className="tabular-nums text-ink">{Number(value) < 0 ? `− ${rupiah(-Number(value))}` : rupiah(Number(value))}</dd>
              </div>)}
            <div className="flex justify-between gap-3 py-3 font-semibold">
              <dt className="text-ink">Selisih</dt>
              <dd className={`tabular-nums ${balance < 0 ? 'text-negative' : 'text-positive-text'}`}>{balance < 0 ? `− ${rupiah(-balance)}` : rupiah(balance)}</dd>
            </div>
          </dl>
          <p className="border-t border-line-soft px-5 py-2.5 text-xs text-muted">Selisih bukan laba: belanja stok dihitung saat dibeli.</p>
        </EdCard>
      </div>

      <EdCard title="Transaksi terbaru" meta="Klik transaksi untuk melihat rincian pesanan"
        actions={<LoadingLink href={`/dashboard/transactions?from=${p.range.start}&to=${p.range.end}`} className={ed.link}>Lihat semua transaksi</LoadingLink>}>
        <TransactionList transactions={s.recent} showBusiness={p.showBusiness} compact />
      </EdCard>
      {showProducts && <TopProductsModal products={s.topProducts} range={p.range} onClose={() => setShowProducts(false)} />}
    </div>
  )
}
