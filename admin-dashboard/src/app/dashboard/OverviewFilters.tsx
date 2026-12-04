'use client'

import { useState } from 'react'
import LoadingLink from '@/components/LoadingLink'
import InfoTip from '@/components/InfoTip'
import FilterForm, { FilterSubmit } from '@/components/FilterForm'
import { ed } from '@/components/editorial'
import { maxOverviewEnd, overviewRangeError, shiftDay, type OverviewRange } from './overview-domain'

const PRESETS = [{ label: 'Hari ini', days: 1 }, { label: '7 hari', days: 7 }, { label: '30 hari', days: 30 }]

export default function OverviewFilters({ businesses, businessId, range, today, notice }: {
  businesses: { id: string; name: string }[]; businessId: string | null; range: OverviewRange; today: string; notice: string | null
}) {
  const [start, setStart] = useState(range.start), [end, setEnd] = useState(range.end)
  const [error, setError] = useState<string | null>(null)
  const presetHref = (days: number) => `/dashboard?${new URLSearchParams({
    ...(businessId ? { b: businessId } : {}), from: shiftDay(today, 1 - days), to: today,
  })}`

  return (
    <section aria-label="Filter periode dan cabang" className={`${ed.card} flex flex-wrap items-end justify-between gap-3 p-3`}>
      <nav aria-label="Periode cepat" className="flex rounded-md border border-line bg-line-soft p-0.5">
        {PRESETS.map(preset => {
          const active = range.end === today && range.start === shiftDay(today, 1 - preset.days)
          return <LoadingLink key={preset.label} href={presetHref(preset.days)} aria-current={active ? 'true' : undefined}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-[5px] border px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ink ${
              active ? 'border-line bg-white text-ink' : 'border-transparent text-ink-2 hover:text-ink'}`}>
            {preset.label}
          </LoadingLink>
        })}
      </nav>

      <FilterForm action="/dashboard" onSubmit={event => {
        const message = overviewRangeError(start, end)
        setError(message)
        if (message) event.preventDefault()
      }} className="flex flex-1 flex-wrap items-end justify-end gap-2">
        <label className="flex min-w-[10rem] flex-1 flex-col gap-1 sm:max-w-[14rem]">
          <span className={ed.label}>Cabang</span>
          <select name="b" defaultValue={businessId ?? 'all'} className={ed.input}>
            <option value="all">Semua cabang</option>
            {businesses.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        </label>
        <label className="flex min-w-[9rem] flex-col gap-1">
          <span className={ed.label}>Dari</span>
          <input name="from" type="date" required value={start} onChange={event => { setStart(event.target.value); setError(null) }} className={ed.input} />
        </label>
        <label className="flex min-w-[9rem] flex-col gap-1">
          <span className={`${ed.label} flex items-center`}>Sampai<InfoTip label="Rentang" text="Maksimal 3 bulan. Filter cabang di sini terpisah dari cabang aktif di header." /></span>
          <input name="to" type="date" required min={start} max={maxOverviewEnd(start) || undefined} value={end} onChange={event => { setEnd(event.target.value); setError(null) }} className={ed.input} />
        </label>
        <FilterSubmit className={ed.btnSolid}>Terapkan</FilterSubmit>
        <LoadingLink href="/dashboard" className={ed.btn}>Reset</LoadingLink>
      </FilterForm>
      {(error || notice) && <p role="alert" className="basis-full text-xs text-negative">{error || notice}</p>}
    </section>
  )
}
