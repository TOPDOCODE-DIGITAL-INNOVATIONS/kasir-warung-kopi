'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Coffee, Info, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, X } from 'lucide-react'
import Nav from './Nav'
import BusinessContextSelect from './BusinessContextSelect'
import UserMenu from './UserMenu'
import Tooltip from '@/components/Tooltip'
import { DataLoadingProvider } from '@/components/DataLoadingContext'
import { OWNER_NAV, PLATFORM_NAV, SIDEBAR_COOKIE, SUPERVISOR_NAV, findCurrent } from './nav-config'
import type { Access } from '../../../../shared/billing-access'

function Brand({ platform, supervisor = false, collapsed = false }: { platform: boolean; supervisor?: boolean; collapsed?: boolean }) {
  const Icon = platform ? ShieldCheck : Coffee
  const href = platform ? '/platform' : supervisor ? '/dashboard/products' : '/dashboard'
  const subtitle = platform ? 'Platform Admin' : supervisor ? 'Supervisor' : 'Owner'
  return <Link href={href} aria-label={supervisor ? 'KasirKu, ke Produk' : 'KasirKu, ke Overview'}
    className={`flex h-16 shrink-0 items-center gap-3 border-b border-white/8 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-champagne ${collapsed ? 'justify-center px-2' : 'px-4'}`}>
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-champagne text-espresso-900">
      <Icon aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
    </span>
    {!collapsed && <span className="min-w-0 leading-tight">
      <span className="block font-display text-[18px] font-semibold tracking-tight text-white">KasirKu</span>
      <span className="block text-[11px] font-medium text-gray-400">{subtitle}</span>
    </span>}
  </Link>
}

function accessBadge(access: Access) {
  if (access.readOnly) return { urgent: true, label: 'Hanya-baca', dot: 'bg-red-400', detail: 'Langganan berakhir. Data hanya bisa dilihat sampai Anda berlangganan lagi.' }
  if (access.paymentIssue) return { urgent: true, label: 'Perlu pembayaran', dot: 'bg-amber-400', detail: 'Tagihan perpanjangan gagal. Perbarui pembayaran di menu Langganan.' }
  if (access.state === 'grace') return { urgent: true, label: `Tenggang · ${access.daysLeft} hari`, dot: 'bg-amber-400', detail: 'Masa aktif sudah lewat. Perpanjang sebelum masa tenggang habis.' }
  if (access.state === 'trial') return { label: `Masa coba · ${access.daysLeft} hari`, dot: 'bg-sky-400', detail: 'Sisa masa coba gratis sebelum perlu berlangganan.' }
  if (access.state === 'none') return { label: 'Belum aktif', dot: 'bg-gray-400', detail: 'Belum ada masa coba atau langganan aktif.' }
  return { label: access.endsAt ? `Aktif · ${access.daysLeft} hari` : 'Aktif', dot: 'bg-emerald-400', detail: access.endsAt ? 'Sisa hari periode langganan berjalan.' : 'Akses akun aktif.' }
}

function SidebarFooter({ platform, supervisor = false, access, collapsed, onToggle }: {
  platform: boolean; supervisor?: boolean; access?: Access; collapsed: boolean; onToggle?: () => void
}) {
  const badge = access ? accessBadge(access) : null
  const endDate = access?.endsAt ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(access.endsAt)) : null
  return <div className={`shrink-0 space-y-1.5 border-t border-white/8 ${collapsed ? 'p-2' : 'p-3'}`}>
    {platform
      ? <Tooltip side="right" className="block" content="Anda masuk sebagai Super Admin. Perubahan berlaku untuk seluruh platform.">
          <div className={`flex items-center gap-2.5 rounded-lg bg-white/5 text-xs text-gray-300 ${collapsed ? 'h-10 justify-center' : 'px-3 py-2'}`}>
            <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-champagne" />
            <span className={collapsed ? 'sr-only' : 'font-medium'}>Super Admin</span>
          </div>
        </Tooltip>
      : supervisor
        ? <Tooltip side="right" className="block" content="Akses operasional Supervisor: kelola stok, produk, supplier, user kasir, jadwal, dan sync.">
            <div className={`flex items-center gap-2.5 rounded-lg bg-white/5 text-xs text-gray-300 ${collapsed ? 'h-10 justify-center' : 'px-3 py-2'}`}>
              <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-champagne" />
              <span className={collapsed ? 'sr-only' : 'font-medium'}>Akses Supervisor</span>
            </div>
          </Tooltip>
      : badge && <Tooltip side="right" className="block" content={<><span className="block font-semibold text-white">{badge.label}</span><span className="mt-0.5 block">{badge.detail}{endDate && ` Berakhir ${endDate}.`}</span></>}>
          <Link href="/dashboard/billing" className={`flex items-center gap-2.5 rounded-lg bg-white/5 text-xs text-gray-300 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-champagne ${collapsed ? 'h-10 justify-center' : 'px-3 py-2'}`}>
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${badge.dot}`} />
            <span className={collapsed ? 'sr-only' : 'min-w-0'}>
              <span className="block text-[11px] text-gray-400">Langganan</span>
              <span className="block truncate font-medium text-gray-100">{badge.label}</span>
            </span>
          </Link>
        </Tooltip>}
    {onToggle && <Tooltip side="right" className="block" content={collapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar menjadi ikon'}>
      <button type="button" onClick={onToggle} aria-label={collapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar'}
        className={`flex w-full items-center gap-2.5 rounded-lg text-xs font-medium text-gray-400 transition-colors hover:bg-white/6 hover:text-gray-100 focus-visible:outline-2 focus-visible:outline-champagne ${collapsed ? 'h-9 justify-center' : 'px-3 py-2'}`}>
        {collapsed ? <PanelLeftOpen aria-hidden="true" className="h-4 w-4" /> : <PanelLeftClose aria-hidden="true" className="h-4 w-4" />}
        {!collapsed && <span>Ciutkan menu</span>}
      </button>
    </Tooltip>}
  </div>
}

function PageTrail({ platform, supervisor = false }: { platform: boolean; supervisor?: boolean }) {
  const pathname = usePathname()
  const current = findCurrent(platform ? PLATFORM_NAV : supervisor ? SUPERVISOR_NAV : OWNER_NAV, pathname)
  if (!current) return <span className="truncate text-sm font-semibold text-gray-900">KasirKu</span>
  const { group, item } = current
  return <div className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
    <span className="hidden text-gray-500 sm:inline">{group.label}</span>
    <ChevronRight aria-hidden="true" className="hidden h-3.5 w-3.5 shrink-0 text-gray-400 sm:inline" />
    <span className="truncate font-semibold text-gray-900">{item.label}</span>
    <Tooltip side="bottom" content={item.description}>
      <button type="button" aria-label={`Tentang halaman ${item.label}: ${item.description}`}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-gray-200/60 hover:text-gray-700 focus-visible:outline-2 focus-visible:outline-blue-600">
        <Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  </div>
}

type DashboardShellProps = {
  name: string; email: string; roleLabel: string; children: ReactNode; initialCollapsed?: boolean
} & ({ platform: true } | { platform?: false; supervisor?: boolean; businesses: { id: string; name: string }[]; businessId: string | null; access: Access })

export default function DashboardShell(props: DashboardShellProps) {
  const { name, email, roleLabel, children, platform = false, initialCollapsed = false } = props
  const supervisor = !props.platform && !!props.supervisor
  const access = props.platform ? undefined : props.access
  const drawer = useRef<HTMLDialogElement>(null)
  const [collapsed, setCollapsed] = useState(initialCollapsed)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)')
    const closeOnDesktop = () => { if (desktop.matches) drawer.current?.close() }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  function toggleSidebar() {
    setCollapsed(value => {
      const next = !value
      document.cookie = `${SIDEBAR_COOKIE}=${next ? 'collapsed' : 'expanded'}; path=/; max-age=31536000; samesite=lax`
      return next
    })
  }

  return <DataLoadingProvider><div className="fixed inset-0 flex min-h-0 w-full overflow-clip bg-canvas md:relative md:inset-auto md:h-dvh print:static print:block print:h-auto print:overflow-visible print:bg-white">
    <aside aria-label="Sidebar" className={`hidden h-full shrink-0 flex-col overflow-hidden border-r border-white/6 bg-espresso-900 transition-[width] duration-200 ease-out md:flex print:hidden ${collapsed ? 'w-[68px]' : 'w-[248px]'}`}>
      <Brand platform={platform} supervisor={supervisor} collapsed={collapsed} />
      <Nav platform={platform} supervisor={supervisor} collapsed={collapsed} />
      <SidebarFooter platform={platform} supervisor={supervisor} access={access} collapsed={collapsed} onToggle={toggleSidebar} />
    </aside>

    <dialog ref={drawer} aria-label="Menu navigasi" onClick={event => { if (event.target === event.currentTarget) drawer.current?.close() }}
      className="m-0 h-dvh max-h-none w-[272px] max-w-[calc(100vw-2rem)] border-0 bg-espresso-900 p-0 text-gray-100 shadow-xl backdrop:bg-espresso-900/50 md:hidden print:hidden">
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-white/8 pr-3">
          <div className="flex-1"><Brand platform={platform} supervisor={supervisor} /></div>
          <button type="button" aria-label="Tutup navigasi" onClick={() => drawer.current?.close()}
            className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-white/6 hover:text-white focus-visible:outline-2 focus-visible:outline-champagne">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
        <Nav platform={platform} supervisor={supervisor} onNavigate={() => drawer.current?.close()} />
        <SidebarFooter platform={platform} supervisor={supervisor} access={access} collapsed={false} />
      </div>
    </dialog>

    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip print:block print:overflow-visible">
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-canvas/90 px-4 backdrop-blur-md md:px-8 print:hidden">
        <button type="button" aria-label="Buka navigasi" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}
          className="shrink-0 rounded-lg p-2 text-gray-600 transition-colors hover:bg-gray-200/60 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 md:hidden">
          <Menu aria-hidden="true" className="h-5 w-5" />
        </button>
        <PageTrail platform={platform} supervisor={supervisor} />
        <div className="ml-auto flex min-w-0 items-center gap-2.5">
          {!props.platform && <Tooltip side="bottom" className="block w-36 min-w-0 sm:w-52" content="Cabang aktif menentukan data yang tampil dan diubah di sebagian besar halaman.">
            <BusinessContextSelect businesses={props.businesses} businessId={props.businessId} />
          </Tooltip>}
          <UserMenu name={name} email={email} roleLabel={roleLabel} />
        </div>
      </header>
      {children}
    </div>
  </div></DataLoadingProvider>
}
