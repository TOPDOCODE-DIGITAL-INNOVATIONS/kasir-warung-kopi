import type { ReactNode } from 'react'
import Link from 'next/link'
import { Coffee } from 'lucide-react'
import { companyInfo, PRODUCT_NAME } from '@/lib/legal'

/** Header & footer halaman publik (landing, syarat, privasi). */
export default function PublicShell({ children }: { children: ReactNode }) {
  const company = companyInfo()
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-gray-900">
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-espresso-900 text-champagne">
              <Coffee className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-[19px] font-semibold tracking-tight">{PRODUCT_NAME}</span>
          </Link>
          <nav aria-label="Navigasi publik" className="flex items-center gap-1 text-[14px] sm:gap-2">
            <Link href="/#fitur" className="hidden rounded-lg px-3 py-2 font-medium text-gray-600 transition-colors hover:text-gray-900 sm:inline">Fitur</Link>
            <Link href="/#harga" className="hidden rounded-lg px-3 py-2 font-medium text-gray-600 transition-colors hover:text-gray-900 sm:inline">Harga</Link>
            <a href="/kasir/" className="hidden rounded-lg px-3 py-2 font-medium text-gray-600 transition-colors hover:text-gray-900 md:inline">Aplikasi Kasir</a>
            <Link href="/login" className="rounded-lg px-3 py-2 font-medium text-gray-700 transition-colors hover:bg-gray-200/60 hover:text-gray-900">Masuk</Link>
            <Link href="/register" className="rounded-lg bg-espresso-900 px-3.5 py-2 font-semibold text-white transition-colors hover:bg-espresso-700">Coba Gratis</Link>
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-gray-200 bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 text-sm text-gray-600 sm:grid-cols-3 sm:px-6">
          <div>
            <p className="font-display text-base font-semibold text-gray-900">{PRODUCT_NAME}</p>
            <p className="mt-2 max-w-xs leading-relaxed">Aplikasi kasir offline dan dashboard laporan usaha untuk kedai kopi, warung makan, dan UMKM multi-cabang.</p>
          </div>
          <div>
            <p className="font-semibold text-gray-900">Layanan</p>
            <ul className="mt-2.5 space-y-1.5">
              <li><Link href="/terms" className="hover:text-gray-900 hover:underline">Syarat &amp; Ketentuan</Link></li>
              <li><Link href="/privacy" className="hover:text-gray-900 hover:underline">Kebijakan Privasi</Link></li>
              <li><a href="/kasir/" className="hover:text-gray-900 hover:underline">Buka Aplikasi Kasir</a></li>
            </ul>
          </div>
          <div>
            <p className="font-semibold text-gray-900">Kontak</p>
            <ul className="mt-2.5 space-y-1.5">
              <li>{company.name}</li>
              {company.address && <li>{company.address}</li>}
              {company.email && <li><a href={`mailto:${company.email}`} className="hover:text-gray-900 hover:underline">{company.email}</a></li>}
              {company.whatsapp && <li><a href={`https://wa.me/${company.whatsapp}`} className="hover:text-gray-900 hover:underline">WhatsApp +{company.whatsapp}</a></li>}
            </ul>
          </div>
        </div>
        <div className="border-t border-gray-100 py-5 text-center text-xs text-gray-500">
          © {new Date().getFullYear()} {company.name}. Pembayaran langganan diproses oleh Xendit.
        </div>
      </footer>
    </div>
  )
}
