import type { ReactNode } from 'react'
import DataPanel from './DataPanel'
import InfoTip from './InfoTip'
import { cx } from './ui'

/**
 * Komponen data editorial (Overview & Rekap Keuangan) yang menyatu dengan material
 * hangat KasirKu: kontainer putih bergaris 1px, angka tabular, warna terbatas pada status.
 */
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'

export const ed = {
  card: 'rounded-xl border border-line bg-white shadow-sm',
  head: 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line px-5 py-3.5',
  title: 'flex items-center gap-1.5 text-[14.5px] font-semibold tracking-[-0.01em] text-ink',
  meta: 'text-xs text-muted',
  label: 'text-xs font-medium text-muted',
  th: 'px-4 py-2.5 text-left text-xs font-medium text-muted',
  td: 'px-4 py-2.5 text-[13.5px] text-ink tabular-nums',
  row: 'border-t border-line-soft transition-colors hover:bg-paper/70',
  link: `rounded text-xs font-semibold text-blue-700 underline decoration-blue-300 underline-offset-[3px] transition-colors hover:text-blue-800 hover:decoration-blue-600 ${focus}`,
  btn: `inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-line bg-white px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-gray-300 hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50 ${focus}`,
  btnSolid: `inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-espresso-900 bg-espresso-900 px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-espresso-700 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`,
  input: 'block min-h-9 w-full rounded-lg border border-line bg-white px-2.5 text-[13px] text-ink transition-colors hover:border-gray-300 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10 disabled:opacity-60',
}

export function EdHeader({ meta, title, actions }: { meta?: ReactNode; title: ReactNode; actions?: ReactNode }) {
  return <header className="flex flex-wrap items-end justify-between gap-4">
    <div className="min-w-0">
      <h1 className="font-sans text-[24px] font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-[26px]">{title}</h1>
      {meta && <p className="mt-1 text-[13px] text-muted">{meta}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
  </header>
}

export function EdCard({ title, meta, info, actions, children, className = '', bodyClassName = '', label }: {
  title?: ReactNode; meta?: ReactNode; info?: string; actions?: ReactNode; children: ReactNode
  className?: string; bodyClassName?: string; label?: string
}) {
  return <DataPanel label={label} className={cx(ed.card, 'min-w-0', className)}>
    {(title || meta || actions) && <div className={ed.head}>
      {title && <h2 className={ed.title}>{title}{info && <InfoTip label={typeof title === 'string' ? title : 'Info'} text={info} />}</h2>}
      <div className="flex items-center gap-3">
        {meta && <span className={ed.meta}>{meta}</span>}
        {actions && <span className="print:hidden">{actions}</span>}
      </div>
    </div>}
    <div className={bodyClassName}>{children}</div>
  </DataPanel>
}

export type Metric = { label: string; value: string; note?: ReactNode; info?: string; tone?: 'ink' | 'negative' | 'positive' }

const toneText = { ink: 'text-ink', negative: 'text-negative', positive: 'text-positive-text' }

/** Deret angka utama dalam satu kontainer bergaris; sel dipisah garis tipis. */
export function MetricStrip({ items, label = 'Angka utama' }: { items: Metric[]; label?: string }) {
  return <DataPanel compact className={cx(ed.card, 'overflow-hidden')}>
    <dl aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
      {items.map(item => <div key={item.label} className="-mb-px -mr-px flex min-w-0 flex-col gap-1.5 border-b border-r border-line px-4 py-4">
        <dt className="flex items-center gap-1 text-xs font-medium text-muted">{item.label}{item.info && <InfoTip label={item.label} text={item.info} />}</dt>
        <dd className={cx('truncate text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums', toneText[item.tone ?? 'ink'])} title={item.value}>{item.value}</dd>
        {item.note && <dd className="truncate text-xs text-muted">{item.note}</dd>}
      </div>)}
    </dl>
  </DataPanel>
}

/** Bar porsi tipis + persentase. */
export function ShareBar({ value, total, className = 'bg-espresso-900' }: { value: number; total: number; className?: string }) {
  const pct = total > 0 ? (value / total) * 100 : 0
  return <span className="flex items-center gap-2.5">
    <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-soft">
      <span className={cx('block h-full rounded-full', className)} style={{ width: `${Math.min(100, Math.max(pct, value > 0 ? 2 : 0))}%` }} />
    </span>
    <span className="w-12 text-right text-xs tabular-nums text-muted">{pct.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</span>
  </span>
}

/** Penanda status: titik + teks, tanpa latar penuh warna. */
export function StatusDot({ tone, children }: { tone: 'positive' | 'negative' | 'neutral'; children: ReactNode }) {
  const t = { positive: ['bg-positive', 'text-positive-text'], negative: ['bg-negative', 'text-negative'], neutral: ['bg-bar', 'text-muted'] }[tone]
  return <span className={cx('inline-flex items-center gap-1.5 text-xs font-medium', t[1])}>
    <span aria-hidden="true" className={cx('h-1.5 w-1.5 rounded-full', t[0])} />{children}
  </span>
}

/** Format ringkas sumbu grafik: 1,2 jt / 350 rb. */
export function shortRupiah(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`
  if (v >= 1000) return `${Math.round(v / 1000)} rb`
  return String(v)
}
