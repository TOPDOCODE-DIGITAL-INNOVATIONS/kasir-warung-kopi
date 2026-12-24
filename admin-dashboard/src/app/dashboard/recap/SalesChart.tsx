'use client'

import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { EdCard, ed, shortRupiah } from '@/components/editorial'
import { rupiah } from '@/lib/format'

export type SalesPoint = { key: string; label: string; full: string; sales: number; current?: boolean }

const INK = '#18181b', BAR = '#a1a1aa', LINE = '#e4e4e7', MUTED = '#71717a'

export default function SalesChart({ daily, periods, unplotted }: { daily: SalesPoint[]; periods: SalesPoint[]; unplotted: number }) {
  const [mode, setMode] = useState<'daily' | 'periods'>('daily')
  const data = mode === 'daily' ? daily : periods
  const hasSales = data.some((d) => d.sales > 0)
  // Harian: batang tertinggi digelapkan. Antar periode: periode yang sedang dipilih.
  const peak = daily.reduce((max, d) => Math.max(max, d.sales), 0)
  const highlighted = (d: SalesPoint) => (mode === 'daily' ? d.sales === peak : d.current)

  return (
    <EdCard title="Grafik penjualan" bodyClassName="px-2 pb-3 pt-3"
      info="Penjualan kasir + data lama (input manual), tidak termasuk kelebihan bayar. Antar periode menampilkan maksimal 12 periode buku terakhir yang punya data."
      actions={<div role="group" aria-label="Tampilan grafik" className="flex gap-1">
        {([['daily', 'Per hari'], ['periods', 'Antar periode']] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}
            className={mode === value ? ed.btnSolid : ed.btn}>{label}</button>
        ))}
      </div>}>
      {!hasSales ? <p className="py-10 text-center text-[13px] text-muted">Belum ada penjualan untuk ditampilkan.</p> : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 11 }} minTickGap={12} />
              <YAxis axisLine={false} tickLine={false} width={52} tick={{ fill: MUTED, fontSize: 11 }} tickFormatter={(v: number) => shortRupiah(v)} />
              <Tooltip cursor={{ fill: '#f4f4f5' }}
                contentStyle={{ borderRadius: 6, border: `1px solid ${LINE}`, boxShadow: 'none', fontSize: 12, color: INK }}
                labelFormatter={(_, payload) => payload?.[0]?.payload?.full ?? ''}
                formatter={(value) => [rupiah(Number(value)), 'Penjualan']} />
              <Bar dataKey="sales" radius={[3, 3, 0, 0]} maxBarSize={32}>
                {data.map((d) => <Cell key={d.key} fill={highlighted(d) ? INK : BAR} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {mode === 'daily' && unplotted > 0 && <p className="px-2 pt-2 text-xs text-muted">Data lama bulanan {rupiah(unplotted)} tidak bisa dipecah per hari, jadi tidak ada di grafik ini.</p>}
    </EdCard>
  )
}
