'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useDataTransition } from '@/components/DataLoadingContext'
import LoadingSpinner from '@/components/LoadingSpinner'
import type { PeriodOption } from '@/lib/report-period'

const DEFAULT_CLASS = 'block rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 pr-9 text-sm font-medium text-gray-800 shadow-sm transition-colors hover:border-gray-300 focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:opacity-60'

export default function PeriodSelect({ options, value, className = DEFAULT_CLASS }: { options: PeriodOption[]; value: string; className?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const { pending, startTransition } = useDataTransition()

  return (
    <span className="inline-flex items-center gap-2">
    {pending && <LoadingSpinner label="Memuat periode..." className="text-gray-500" />}
    <select aria-busy={pending}
      value={value}
      disabled={pending}
      onChange={(e) => {
        const next = new URLSearchParams(params)
        next.set('p', e.target.value)
        startTransition(() => router.push(`${pathname}?${next}`, { scroll: false }))
      }}
      className={className}
      aria-label="Periode buku"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
    </span>
  )
}
