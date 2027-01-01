import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import DataPanel from './DataPanel'
import InfoTip from './InfoTip'

/**
 * Komponen & token UI bersama dashboard KasirKu.
 * Permukaan bersih bergaris tipis 1px, tipografi tajam, warna dibatasi untuk aksi & status.
 */

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'
const btnBase = `inline-flex items-center justify-center gap-2 rounded-lg text-[13.5px] font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`

export const ui = {
  panel: 'rounded-xl border border-gray-200 bg-white shadow-sm',
  label: 'block text-xs font-medium text-gray-600',
  input: 'mt-1.5 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 transition-colors hover:border-gray-300 focus:border-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900/10 disabled:bg-gray-50 disabled:opacity-60',
  inputBare: 'block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 transition-colors hover:border-gray-300 focus:border-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900/10 disabled:bg-gray-50 disabled:opacity-60',
  btnPrimary: `${btnBase} bg-blue-600 px-3.5 py-2 text-white hover:bg-blue-700`,
  btnDark: `${btnBase} bg-espresso-900 px-3.5 py-2 text-white hover:bg-espresso-700`,
  btnSecondary: `${btnBase} border border-gray-200 bg-white px-3.5 py-2 text-gray-700 hover:border-gray-300 hover:bg-gray-50`,
  btnGhost: `${btnBase} px-2.5 py-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900`,
  btnDanger: `${btnBase} bg-red-600 px-3.5 py-2 text-white hover:bg-red-700`,
  btnDangerSoft: `${btnBase} border border-red-200/80 bg-red-50 px-3 py-2 text-red-700 hover:bg-red-100`,
  link: 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-semibold text-blue-700 transition-colors hover:bg-blue-50',
  th: 'px-4 py-2.5 text-left text-xs font-medium text-gray-500',
  td: 'px-4 py-3 text-sm text-gray-700',
  thead: 'border-b border-gray-200/80 bg-gray-50/80',
  row: 'border-b border-gray-100 last:border-0 transition-colors hover:bg-gray-50/70',
  chip: (active: boolean) => cx(
    'inline-flex items-center rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors', focus,
    active
      ? 'bg-espresso-900 text-white'
      : 'bg-white text-gray-600 ring-1 ring-inset ring-gray-200 hover:bg-gray-50 hover:text-gray-900',
  ),
}

const tones = {
  gold: 'bg-blue-50 text-blue-700 ring-blue-200/70',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70',
  red: 'bg-red-50 text-red-700 ring-red-200/70',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200/70',
  gray: 'bg-gray-100 text-gray-600 ring-gray-200/80',
  sky: 'bg-sky-50 text-sky-700 ring-sky-200/70',
}

const iconTextTones = {
  gold: 'text-blue-600',
  green: 'text-emerald-600',
  red: 'text-red-600',
  amber: 'text-amber-600',
  gray: 'text-gray-400',
  sky: 'text-sky-600',
}

export type Tone = keyof typeof tones

export function PageHeader({ title, description, actions, children }: {
  eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode
}) {
  return <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-[24px] leading-tight text-gray-900 sm:text-[26px]">{title}</h1>
      {description && <div className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-gray-500">{description}</div>}
      {children}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">{actions}</div>}
  </header>
}

export function Panel({ title, description, info, actions, children, className = '', bodyClassName = 'p-5', loading, data = false, as: Tag = 'section' }: {
  title?: ReactNode; description?: ReactNode; info?: string; actions?: ReactNode; children: ReactNode
  className?: string; bodyClassName?: string; loading?: boolean; data?: boolean; as?: 'section' | 'div'
}) {
  const header = (title || actions) && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200/70 px-5 py-3.5">
    <div className="min-w-0">
      {title && <h2 className="flex items-center gap-1.5 text-[14.5px] font-semibold tracking-[-0.01em] text-gray-900">{title}{info && <InfoTip label={typeof title === 'string' ? title : 'Info'} text={info} />}</h2>}
      {description && <div className="mt-0.5 text-xs text-gray-500">{description}</div>}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">{actions}</div>}
  </div>
  const body = <div className={bodyClassName}>{children}</div>
  if (data || loading !== undefined) return <DataPanel loading={loading} className={cx(ui.panel, className)}>{header}{body}</DataPanel>
  return <Tag className={cx(ui.panel, className)}>{header}{body}</Tag>
}

export function StatCard({ label, value, hint, info, icon: Icon, tone = 'gold', valueClassName = 'text-gray-900' }: {
  label: string; value: ReactNode; hint?: ReactNode; info?: string; icon?: LucideIcon; tone?: Tone; valueClassName?: string
}) {
  return <DataPanel compact className={cx(ui.panel, 'min-w-0 px-4 py-4')}>
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        {Icon && <Icon aria-hidden="true" className={cx('h-4 w-4 shrink-0', iconTextTones[tone])} />}
        <p className="truncate text-xs font-medium text-gray-500">{label}</p>
      </div>
      {info && <InfoTip label={label} text={info} />}
    </div>
    <p className={cx('mt-2.5 truncate text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums', valueClassName)}>{value}</p>
    {hint && <p className="mt-1 truncate text-xs text-gray-500">{hint}</p>}
  </DataPanel>
}

export function Badge({ tone = 'gray', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset', tones[tone], className)}>{children}</span>
}

export function EmptyState({ icon: Icon, title, description, action, className = '' }: {
  icon?: LucideIcon; title: string; description?: ReactNode; action?: ReactNode; className?: string
}) {
  return <div className={cx('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
    {Icon && <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-100 text-gray-500"><Icon aria-hidden="true" className="h-5 w-5" /></span>}
    <p className="mt-3.5 text-sm font-semibold text-gray-900">{title}</p>
    {description && <div className="mt-1 max-w-sm text-[13px] text-gray-500">{description}</div>}
    {action && <div className="mt-4">{action}</div>}
  </div>
}

const noticeTones = {
  info: { box: 'border-blue-200/80 bg-blue-50/80 text-blue-900', Icon: Info },
  success: { box: 'border-emerald-200/80 bg-emerald-50 text-emerald-900', Icon: CheckCircle2 },
  warning: { box: 'border-amber-200/80 bg-amber-50 text-amber-900', Icon: AlertTriangle },
  error: { box: 'border-red-200/80 bg-red-50 text-red-800', Icon: XCircle },
}

export function Notice({ tone = 'info', children, className = '', role }: {
  tone?: keyof typeof noticeTones; children: ReactNode; className?: string; role?: 'alert' | 'status'
}) {
  const { box, Icon } = noticeTones[tone]
  return <div role={role ?? (tone === 'error' ? 'alert' : undefined)} className={cx('flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13.5px]', box, className)}>
    <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
}

/** Toolbar filter: field kiri, tombol kanan; dibungkus panel. */
export const filterBar = 'rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm sm:p-4'
