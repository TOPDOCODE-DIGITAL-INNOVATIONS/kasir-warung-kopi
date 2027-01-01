import LoadingLink from '@/components/LoadingLink'
import { EdCard, EdHeader, MetricStrip, ShareBar, ed } from '@/components/editorial'
import { getBusinessContext, EMPTY_BUSINESS_ID } from '@/lib/business-context'
import { rupiah, dayKey, PAYMENT_LABELS } from '@/lib/format'
import { anchorDate, formatRange } from '@/lib/book-period'
import { resolvePeriod, parsePeriodParam, nextDay, daysBetween, fetchAll } from '@/lib/report-period'
import PeriodSelect from '../PeriodSelect'
import PrintButton from './PrintButton'
import SalesChart from './SalesChart'

type Tx = {
  created_at: string
  grand_total: number | string
  overpay_amount: number | string | null
  discount_amount: number | string
  payment_type: string | null
  debt_status: string | null
  status: string
  items: { quantity?: number; totalPrice?: number; product?: { id?: string; name?: string; costPrice?: number; costVerified?: boolean } }[] | null
}
type Exp = { scope: string; date: string; category: string | null; amount: number | string; from_drawer: boolean }
type Recap = { start_date: string; end_date: string; sales_pos: number | string; sales_manual: number | string }
type Manual = { period: string; date: string; sales: number | string; expenses: number | string; overpay: number | string | null }

const n = (v: unknown) => Number(v) || 0
const shortDayFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function RecapPage({ searchParams }: { searchParams: Promise<{ b?: string | string[]; p?: string }> }) {
  const sp = await searchParams
  const { supabase, businessId, businesses: ownedBusinesses } = await getBusinessContext()
  const businesses = ownedBusinesses.filter(b => b.id === businessId)
  const scopedBusinessId = businessId ?? EMPTY_BUSINESS_ID
  const fetchRecapDetails = (s: string, e: string) => Promise.all([
    fetchAll<Tx>((from, to) => {
      let q = supabase
        .from('transactions')
        .select('created_at, grand_total, overpay_amount, discount_amount, payment_type, debt_status, status, items')
        .gte('created_at', `${s}T00:00:00+07:00`)
        .lt('created_at', `${nextDay(e)}T00:00:00+07:00`)
        .order('created_at')
        .range(from, to)
      q = q.eq('business_id', scopedBusinessId)
      return q
    }),
    fetchAll<Exp>((from, to) => {
      let q = supabase
        .from('expenses')
        .select('scope, date, category, amount, from_drawer')
        .gte('date', s.slice(0, 7))
        .lte('date', e)
        .order('date')
        .range(from, to)
      q = q.eq('business_id', scopedBusinessId)
      return q
    }),
    fetchAll<Manual>((from, to) => {
      let q = supabase
        .from('manual_summaries')
        .select('period, date, sales, expenses, overpay')
        .gte('date', s.slice(0, 7))
        .lte('date', e)
        .range(from, to)
      q = q.eq('business_id', scopedBusinessId)
      return q
    }),
  ])

  const explicit = parsePeriodParam(sp.p)
  const [period, [txRes, expRes, manRes]] = explicit
    ? await Promise.all([resolvePeriod(supabase, scopedBusinessId, businesses, sp.p), fetchRecapDetails(explicit.start, explicit.end)])
    : await resolvePeriod(supabase, scopedBusinessId, businesses, sp.p).then(async p => [p, await fetchRecapDetails(p.start, p.end)] as const)
  const { start, end } = period
  const inRange = (d: string) => {
    const a = anchorDate(d)
    return a >= start && a <= end
  }
  const loadError = txRes.error ?? expRes.error ?? manRes.error ?? period.recapError

  const all = txRes.data
  const done = all.filter((t) => t.status !== 'cancelled')
  const cancelled = all.filter((t) => t.status === 'cancelled')
  const expenses = expRes.data.filter((e) => inRange(e.date))
  const manual = manRes.data.filter((m) => inRange(m.date))

  // Pemasukan
  const salesPos = done.reduce((s, t) => s + n(t.grand_total), 0)
  const overpayPos = done.reduce((s, t) => s + n(t.overpay_amount), 0)
  const salesManual = manual.reduce((s, m) => s + n(m.sales), 0)
  const overpayManual = manual.reduce((s, m) => s + n(m.overpay), 0)
  const income = salesPos + overpayPos + salesManual + overpayManual
  const unpaidDebt = done.filter((t) => t.payment_type === 'hutang' && t.debt_status !== 'paid').reduce((s, t) => s + n(t.grand_total), 0)
  const discounts = done.reduce((s, t) => s + n(t.discount_amount), 0)

  // Pengeluaran per kategori
  const byCategory = new Map<string, number>()
  for (const e of expenses) {
    const k = e.category?.trim() || 'Lain-lain'
    byCategory.set(k, (byCategory.get(k) ?? 0) + n(e.amount))
  }
  const expManual = manual.reduce((s, m) => s + n(m.expenses), 0)
  if (expManual > 0) byCategory.set('Data lama (manual)', expManual)
  const categories = [...byCategory].sort((a, b) => b[1] - a[1])
  const totalExpenses = categories.reduce((s, [, v]) => s + v, 0)
  const profit = income - totalExpenses

  // Laba kotor: HPP snapshot stored on each sold item. Only items whose HPP was
  // checked at the time of sale count; the rest are reported separately.
  // Nota discounts are shared across items by value; tax is not income.
  let grossSales = 0, grossCost = 0, uncheckedSales = 0
  const unchecked = new Map<string, { name: string; qty: number; total: number }>()
  for (const t of done) {
    const items = t.items ?? []
    const itemsTotal = items.reduce((s, i) => s + n(i.totalPrice), 0)
    const factor = itemsTotal > 0 ? Math.max(0, itemsTotal - n(t.discount_amount)) / itemsTotal : 1
    for (const i of items) {
      const net = n(i.totalPrice) * factor, qty = i.quantity ?? 1, cost = i.product?.costPrice
      if (i.product?.costVerified === true && typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
        grossSales += net; grossCost += cost * qty
      } else {
        uncheckedSales += net
        const key = i.product?.id ?? i.product?.name ?? '?'
        const cur = unchecked.get(key) ?? { name: i.product?.name ?? '?', qty: 0, total: 0 }
        unchecked.set(key, { name: cur.name, qty: cur.qty + qty, total: cur.total + net })
      }
    }
  }
  const grossProfit = grossSales - grossCost
  const grossMargin = grossSales > 0 ? Math.round((grossProfit / grossSales) * 100) : null
  const coverage = grossSales + uncheckedSales > 0 ? Math.round((grossSales / (grossSales + uncheckedSales)) * 100) : null
  const uncheckedList = [...unchecked.values()].sort((a, b) => b.total - a.total)

  // Per metode bayar
  const byPay = new Map<string, { total: number; count: number }>()
  for (const t of done) {
    const k = t.payment_type ?? '-'
    const cur = byPay.get(k) ?? { total: 0, count: 0 }
    byPay.set(k, { total: cur.total + n(t.grand_total), count: cur.count + 1 })
  }
  const payments = [...byPay].sort((a, b) => b[1].total - a[1].total)

  // Harian
  const today = dayKey(new Date())
  const daily = new Map(daysBetween(start, end).map((d) => [d, { count: 0, sales: 0, expenses: 0 }]))
  for (const t of done) {
    const row = daily.get(dayKey(t.created_at))
    if (row) {
      row.count++
      row.sales += n(t.grand_total) + n(t.overpay_amount)
    }
  }
  let monthlyExpenses = 0
  for (const e of expenses) {
    const row = e.scope === 'monthly' ? null : daily.get(e.date)
    if (row) row.expenses += n(e.amount)
    else monthlyExpenses += n(e.amount)
  }
  let monthlyManual = { sales: 0, expenses: 0 }
  for (const m of manual) {
    const row = m.period === 'day' ? daily.get(m.date) : null
    if (row) {
      row.sales += n(m.sales) + n(m.overpay)
      row.expenses += n(m.expenses)
    } else monthlyManual = { sales: monthlyManual.sales + n(m.sales) + n(m.overpay), expenses: monthlyManual.expenses + n(m.expenses) }
  }
  const dailyRows = [...daily].filter(([d, r]) => d <= today || r.count || r.sales || r.expenses).reverse()
  const activeDays = dailyRows.filter(([, r]) => r.count > 0).length

  // Grafik penjualan: harian dalam periode ini, dan total per periode buku
  const dailySales = new Map(daysBetween(start, end).filter((d) => d <= today).map((d) => [d, 0]))
  const addSales = (d: string, v: number) => {
    const cur = dailySales.get(d)
    if (cur !== undefined) dailySales.set(d, cur + v)
  }
  for (const t of done) addSales(dayKey(t.created_at), n(t.grand_total))
  for (const m of manual) if (m.period === 'day') addSales(m.date, n(m.sales))
  const unplottedSales = manual.filter((m) => m.period !== 'day').reduce((s, m) => s + n(m.sales), 0)
  const dailyPoints = [...dailySales].map(([d, sales]) => {
    const date = new Date(d + 'T00:00:00Z')
    return { key: d, label: shortDayFmt.format(date), full: dayFmt.format(date), sales }
  })
  const periodPoints = (period.recapRows.slice(0, 12) as Recap[]).map((r) => ({
    key: r.start_date,
    label: shortDayFmt.format(new Date(r.start_date + 'T00:00:00Z')),
    full: formatRange(r.start_date, r.end_date),
    sales: n(r.sales_pos) + n(r.sales_manual),
    current: r.start_date === start && r.end_date === end,
  })).reverse()

  // Produk terlaris
  // Grouped by product ID so a renamed product stays one row (latest name shown).
  const products = new Map<string, { name: string; qty: number; total: number }>()
  for (const t of done)
    for (const i of t.items ?? []) {
      const k = i.product?.id ?? i.product?.name ?? '?'
      const cur = products.get(k) ?? { name: i.product?.name ?? '?', qty: 0, total: 0 }
      products.set(k, { name: i.product?.name ?? cur.name, qty: cur.qty + (i.quantity ?? 1), total: cur.total + n(i.totalPrice) })
    }
  const topProducts = [...products.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)

  const bizName = businesses[0]?.name ?? 'Belum ada cabang'
  const withPeriod = (path: string) => `${path}?${new URLSearchParams({ p: `${start}_${end}` })}`

  const cancelledTotal = cancelled.reduce((s, t) => s + n(t.grand_total), 0)
  const td = `${ed.td} whitespace-nowrap text-right`
  const signed = (v: number) => v < 0 ? `− ${rupiah(-v)}` : rupiah(v)


  return (
    <div className="space-y-4">
      <EdHeader title="Rekap Keuangan" meta={<>{bizName} · {formatRange(start, end)}</>}
        actions={<><PeriodSelect options={period.options} value={`${start}_${end}`} className={`${ed.input} w-auto pr-8`} /><PrintButton /></>} />

      {loadError && <p role="alert" className={`${ed.card} px-4 py-3 text-[13px] text-negative`}>{loadError}</p>}

      <MetricStrip label="Ringkasan periode" items={[
        { label: 'Total pemasukan', value: rupiah(income), note: `${done.length.toLocaleString('id-ID')} transaksi · ${activeDays} hari buka`,
          info: 'Penjualan kasir + kelebihan bayar + data lama (input manual) pada periode ini. Termasuk bon yang belum dibayar.' },
        { label: 'Total pengeluaran', value: rupiah(totalExpenses), note: `${expenses.length.toLocaleString('id-ID')} catatan`,
          info: 'Semua pengeluaran harian dan bulanan, termasuk data lama manual.' },
        { label: 'Selisih', value: signed(profit), note: profit >= 0 ? 'Pemasukan > pengeluaran' : 'Pengeluaran > pemasukan',
          info: 'Total pemasukan dikurangi total pengeluaran. Ini bukan laba: belanja stok yang belum terjual ikut dihitung sebagai pengeluaran.' },
        { label: 'Laba kotor', value: rupiah(grossProfit), note: grossMargin === null ? 'HPP belum dicek' : `Margin ${grossMargin}%`,
          info: 'Penjualan bersih dikurangi HPP barang terjual, hanya untuk produk yang HPP-nya sudah dicek.' },
        { label: 'Bon belum dibayar', value: rupiah(unpaidDebt), note: 'Sudah termasuk pemasukan' },
        { label: 'Dibatalkan', value: rupiah(cancelledTotal), note: `${cancelled.length} transaksi · tidak dihitung`, tone: cancelled.length ? 'negative' : 'ink' },
      ]} />

      <SalesChart daily={dailyPoints} periods={periodPoints} unplotted={unplottedSales} />

      <div className="flex flex-wrap gap-3">
        <EdCard className="flex-[3_1_520px]" title="Arus kas" meta={formatRange(start, end)} bodyClassName="p-4"
          info="Semua uang masuk dan keluar yang tercatat pada periode ini, apa adanya. Belanja stok dihitung saat dibeli, bukan saat terjual.">
          <Group title="Pemasukan">
            <Line label={`Penjualan kasir (${done.length} transaksi)`} value={salesPos} />
            {overpayPos > 0 && <Line label="Kelebihan bayar (kembalian tidak diambil)" value={overpayPos} />}
            {salesManual + overpayManual > 0 && <Line label="Data lama (input manual)" value={salesManual + overpayManual} />}
            <Total label="Total pemasukan" value={income} />
            {unpaidDebt > 0 && <p className="mt-2 border-l-2 border-line pl-3 text-xs text-muted">Termasuk bon belum dibayar {rupiah(unpaidDebt)}: uangnya belum diterima.</p>}
          </Group>

          <Group title="Pengeluaran">
            {categories.length === 0
              ? <p className="py-1.5 text-[13px] text-muted">Tidak ada pengeluaran.</p>
              : categories.map(([k, v]) => <Line key={k} label={k} value={v} />)}
            <Total label="Total pengeluaran" value={totalExpenses} />
          </Group>

          <div className="flex items-baseline justify-between gap-4 border-t-2 border-ink pt-3">
            <span className="text-[13px] font-semibold text-ink">Selisih</span>
            <span className="text-lg font-semibold tabular-nums text-ink">{signed(profit)}</span>
          </div>

          {discounts > 0 && <p className="mt-4 text-xs text-muted">Diskon diberikan: <span className="font-medium tabular-nums text-ink">{rupiah(discounts)}</span></p>}
        </EdCard>

        <div className="flex min-w-0 flex-[2_1_320px] flex-col gap-3">
          <EdCard title="Penjualan per metode bayar" bodyClassName="p-4" info="Porsi setiap metode pembayaran terhadap penjualan kasir.">
            {payments.length === 0 ? <p className="text-[13px] text-muted">Belum ada penjualan.</p> : (
              <ul className="space-y-3">{payments.map(([k, v]) => <li key={k}>
                <div className="mb-1.5 flex justify-between gap-3 text-[13px]">
                  <span className="truncate text-ink">{PAYMENT_LABELS[k] ?? k} <span className="text-xs text-muted">· {v.count} trx</span></span>
                  <span className="whitespace-nowrap font-medium tabular-nums text-ink">{rupiah(v.total)}</span>
                </div>
                <ShareBar value={v.total} total={salesPos} />
              </li>)}</ul>
            )}
          </EdCard>

          <EdCard title="Pengeluaran per kategori" bodyClassName="p-4"
            actions={<LoadingLink href={withPeriod('/dashboard/expenses')} className={ed.link}>Rincian</LoadingLink>}>
            {categories.length === 0 ? <p className="text-[13px] text-muted">Tidak ada pengeluaran.</p> : (
              <ul className="space-y-3">{categories.map(([k, v]) => <li key={k}>
                <div className="mb-1.5 flex justify-between gap-3 text-[13px]">
                  <span className="truncate text-ink">{k}</span>
                  <span className="whitespace-nowrap font-medium tabular-nums text-ink">{rupiah(v)}</span>
                </div>
                <ShareBar value={v} total={totalExpenses} className="bg-ink-2" />
              </li>)}</ul>
            )}
          </EdCard>
        </div>
      </div>

      <EdCard title="Laba kotor (berdasarkan HPP)" meta={formatRange(start, end)} bodyClassName="grid gap-x-8 gap-y-4 p-4 lg:grid-cols-2"
        info="Penjualan bersih dikurangi HPP barang yang terjual. Memakai HPP yang tersimpan saat transaksi terjadi. Diskon nota dibagi ke item sesuai nilainya; pajak tidak dihitung. Biaya operasional (sewa, gaji, dll.) belum dikurangi.">
        <div>
          <Group title="Produk dengan HPP sudah dicek">
            <Line label="Penjualan bersih" value={grossSales} />
            <Line label="HPP barang terjual" value={grossCost} />
            <Total label="Laba kotor" value={grossProfit} />
          </Group>
          <p className="text-xs text-muted">{grossMargin === null ? 'Belum ada penjualan produk dengan HPP sudah dicek.' : `Margin laba kotor ${grossMargin}% dari penjualan bersih.`}
            {coverage !== null && ` Mencakup ${coverage}% dari nilai penjualan periode ini.`}</p>
        </div>
        <div>
          <Group title="Belum dihitung: HPP belum dicek">
            <Line label="Penjualan bersih" value={uncheckedSales} />
          </Group>
          {uncheckedList.length === 0 ? <p className="text-[13px] text-muted">Semua penjualan sudah memakai HPP yang dicek.</p> : <>
            <p className="mb-2 text-xs text-muted">Penjualan ini tidak masuk laba kotor karena HPP produknya belum dicek saat transaksi. Periksa HPP di menu Produk agar penjualan berikutnya ikut dihitung.</p>
            <ul className="text-[13px]">{uncheckedList.slice(0, 10).map((v, i) => <li key={`${v.name}-${i}`} className="flex justify-between gap-3 border-b border-line-soft py-1.5">
              <span className="truncate text-ink" title={v.name}>{v.name} <span className="text-xs text-muted">{v.qty}×</span></span>
              <span className="whitespace-nowrap tabular-nums text-ink">{rupiah(v.total)}</span>
            </li>)}</ul>
            {uncheckedList.length > 10 && <p className="mt-2 text-xs text-muted">+{uncheckedList.length - 10} produk lainnya</p>}
            <LoadingLink href="/dashboard/products" className={`${ed.link} mt-3 inline-flex items-center gap-1.5`}>Cek HPP di Produk</LoadingLink>
          </>}
        </div>
      </EdCard>

      <div className="flex flex-wrap gap-3">
        <EdCard className="flex-[3_1_520px]" title="Rincian per hari" meta="Hari terbaru di atas" bodyClassName="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead><tr>
              <th scope="col" className={ed.th}>Tanggal</th>
              <th scope="col" className={`${ed.th} text-right`}>Trx</th>
              <th scope="col" className={`${ed.th} text-right`}>Pemasukan</th>
              <th scope="col" className={`${ed.th} text-right`}>Pengeluaran</th>
              <th scope="col" className={`${ed.th} text-right`}>Selisih</th>
            </tr></thead>
            <tbody>
              {dailyRows.map(([d, r]) => {
                const diff = r.sales - r.expenses
                const empty = !r.count && !r.sales && !r.expenses
                return (
                  <tr key={d} className={`${ed.row} ${empty ? '[&_td]:text-muted' : ''}`}>
                    <td className={`${ed.td} whitespace-nowrap`}>
                      {dayFmt.format(new Date(d + 'T00:00:00Z'))}
                      {d === today && <span className="ml-2 text-xs text-muted">· hari ini</span>}
                    </td>
                    <td className={td}>{r.count || '–'}</td>
                    <td className={td}>{r.sales ? rupiah(r.sales) : '–'}</td>
                    <td className={td}>{r.expenses ? rupiah(r.expenses) : '–'}</td>
                    <td className={`${td} font-medium`}>{empty ? '–' : signed(diff)}</td>
                  </tr>
                )
              })}
              {(monthlyExpenses > 0 || monthlyManual.sales > 0 || monthlyManual.expenses > 0) && (
                <tr className={`${ed.row} bg-paper`}>
                  <td className={ed.td} colSpan={2}>
                    Bulanan / tidak per hari
                    <p className="text-xs text-muted">Biaya tetap (sewa, gaji, dll.) &amp; data lama bulanan</p>
                  </td>
                  <td className={td}>{monthlyManual.sales ? rupiah(monthlyManual.sales) : '–'}</td>
                  <td className={td}>{rupiah(monthlyExpenses + monthlyManual.expenses)}</td>
                  <td className={`${td} font-medium`}>{signed(monthlyManual.sales - monthlyExpenses - monthlyManual.expenses)}</td>
                </tr>
              )}
            </tbody>
            <tfoot className="border-t border-line bg-paper font-semibold">
              <tr>
                <th scope="row" className={`${ed.td} text-left`}>Total</th>
                <td className={td}>{done.length}</td>
                <td className={td}>{rupiah(income)}</td>
                <td className={td}>{rupiah(totalExpenses)}</td>
                <td className={td}>{signed(profit)}</td>
              </tr>
            </tfoot>
          </table>
        </EdCard>

        <EdCard className="flex-[2_1_320px] self-start" title="Produk terlaris" meta="Nilai sebelum diskon nota" bodyClassName="overflow-x-auto">
          {topProducts.length === 0 ? <p className="px-4 py-10 text-center text-[13px] text-muted">Belum ada data.</p> : (
            <table className="w-full min-w-[320px]">
              <thead><tr>
                <th scope="col" className={`${ed.th} w-10`}>#</th>
                <th scope="col" className={ed.th}>Produk</th>
                <th scope="col" className={`${ed.th} text-right`}>Terjual</th>
                <th scope="col" className={`${ed.th} text-right`}>Nilai</th>
              </tr></thead>
              <tbody>{topProducts.map((v, i) => <tr key={`${v.name}-${i}`} className={ed.row}>
                <td className={`${ed.td} text-muted`}>{i + 1}</td>
                <td className={`${ed.td} max-w-0 truncate font-medium`} title={v.name}>{v.name}</td>
                <td className={td}>{v.qty.toLocaleString('id-ID')}</td>
                <td className={td}>{rupiah(v.total)}</td>
              </tr>)}</tbody>
            </table>
          )}
        </EdCard>
      </div>
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <p className="mb-1 text-xs font-medium text-muted">{title}</p>
      <div>{children}</div>
    </div>
  )
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line-soft py-2 text-[13px] text-ink">
      <span className="min-w-0">{label}</span>
      <span className="whitespace-nowrap tabular-nums">{rupiah(value)}</span>
    </div>
  )
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4 pt-2.5 text-[13px] font-semibold text-ink">
      <span>{label}</span>
      <span className="whitespace-nowrap tabular-nums">{rupiah(value)}</span>
    </div>
  )
}
