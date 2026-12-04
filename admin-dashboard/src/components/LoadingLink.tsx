'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ComponentProps } from 'react'
import { useDataTransition } from './DataLoadingContext'
import LoadingSpinner from './LoadingSpinner'

/**
 * Link yang memuat ulang data di halaman yang sama (mis. ganti filter/periode lewat query).
 * Saat data dimuat, link menampilkan spinner sendiri dan tidak bisa diklik ulang.
 * `spinner="replace"` untuk link ikon saja: ikonnya diganti spinner agar lebar tidak bergeser.
 */
export default function LoadingLink({ children, href, spinner = 'start', className = '', ...props }: Omit<ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {
  href: string; spinner?: 'start' | 'replace' | 'none'
}) {
  const router = useRouter(), { pending, startTransition } = useDataTransition()
  const indicator = <LoadingSpinner label="Memuat data..." className="[&_svg]:h-3.5 [&_svg]:w-3.5" />
  return <Link {...props} href={href} aria-busy={pending || undefined} aria-disabled={pending || undefined}
    className={`${className} ${pending ? 'pointer-events-none opacity-70' : ''}`}
    onNavigate={event => {
      event.preventDefault()
      startTransition(() => router.push(href, { scroll: props.scroll ?? false }))
    }}>
    {pending && spinner === 'replace' ? indicator : <>{pending && spinner === 'start' && indicator}{children}</>}
  </Link>
}
