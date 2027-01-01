import type { Metadata } from 'next'
import Link from 'next/link'
import { Check, ChevronDown } from 'lucide-react'
import PublicShell from '@/components/PublicShell'
import { createAdminClient } from '@/utils/supabase/admin'
import { FALLBACK_PLANS, PRODUCT_NAME } from '@/lib/legal'
import { rupiah } from '@/lib/format'
import { GRACE_DAYS, TRIAL_DAYS } from '../../../shared/billing-access'

export const metadata: Metadata = {
  title: `${PRODUCT_NAME} · Aplikasi Kasir & Laporan Usaha`,
  description: `Kasir offline, laporan penjualan, stok, dan pengeluaran untuk banyak cabang. Coba gratis ${TRIAL_DAYS} hari.`,
}

// Harga dibaca ulang paling lama tiap 5 menit agar perubahan harga oleh Super Admin tampil.
export const revalidate = 300

type Plan = { code: string; name: string; amount: number; interval_months: number }

async function plans(): Promise<Plan[]> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return [...FALLBACK_PLANS]
  try {
    const { data, error } = await createAdminClient().rpc('public_billing_plans')
    return !error && Array.isArray(data) && data.length ? (data as Plan[]) : [...FALLBACK_PLANS]
  } catch {
    return [...FALLBACK_PLANS]
  }
}

const CAPABILITIES = [
  {
    group: 'Kasir & Perangkat',
    title: 'Tetap melayani saat internet putus',
    detail: 'Pasang aplikasi kasir di HP atau tablet. Transaksi, bon pelanggan, dan cetak struk Bluetooth 58/80mm tersimpan lokal dan terkirim otomatis begitu koneksi kembali.',
    points: ['Sinkron otomatis antar-perangkat tanpa input ulang', 'Dukung tunai, QRIS, transfer, e-wallet, dan bon pelanggan', 'Buka-tutup shift dengan hitung kas laci dan selisih kas'],
  },
  {
    group: 'Stok & Pembelian',
    title: 'Pantau HPP, stok menipis, dan belanja supplier',
    detail: 'Setiap produk terjual mengurangi stok sesuai pengaturan. Catat belanja bahan per supplier dan koreksi stok opname dengan riwayat lengkap.',
    points: ['Peringatan stok di bawah batas minimum tiap cabang', 'Riwayat pergerakan stok: opname, pemakaian, dan rusak', 'Perbandingan harga beli per supplier dan satuan'],
  },
  {
    group: 'Tim & Kontrol Akses',
    title: 'Delegasikan operasional tanpa membuka laporan keuangan',
    detail: 'Owner memegang kendali penuh omzet, rekap laba, modal, dan gaji pegawai. Supervisor dapat login ke dashboard khusus untuk stok, supplier, kasir, dan jadwal shift.',
    points: ['PIN terpisah untuk Kasir, Supervisor, dan Owner di mesin kasir', 'Jadwal shift mingguan dan bulanan yang disimpan sekaligus', 'Pembayaran gaji pegawai tercatat rapi dan tersembunyi dari layar kasir'],
  },
]

const SAMPLE_ITEMS = [
  { name: 'Es Kopi Susu Gula Aren', qty: 46, share: 38 },
  { name: 'Iced Americano', qty: 29, share: 24 },
  { name: 'Caffe Latte', qty: 24, share: 20 },
  { name: 'Pisang Goreng Keju', qty: 22, share: 18 },
]

const FAQ = [
  { q: 'Apakah perlu kartu kredit untuk mencoba?', a: `Tidak. Daftar dengan email atau akun Google, masa coba ${TRIAL_DAYS} hari langsung aktif tanpa kartu kredit.` },
  { q: 'Apakah harga dihitung per cabang atau per perangkat?', a: 'Tidak. Satu langganan mencakup seluruh cabang dan perangkat kasir di bawah akun Owner Anda.' },
  { q: 'Apa yang terjadi jika langganan berakhir?', a: `Ada masa tenggang ${GRACE_DAYS} hari. Setelah lewat, dashboard masuk mode hanya-baca dan kasir tidak dapat membuat transaksi baru. Seluruh data tetap tersimpan dan langsung aktif lagi setelah perpanjangan.` },
  { q: 'Bisakah pegawai membantu urus stok tanpa melihat omzet?', a: 'Bisa. Owner dapat membuat akun Supervisor Dashboard khusus untuk cabang tertentu agar mereka mengelola produk, stok, supplier, kasir, dan jadwal tanpa mengakses omzet maupun gaji.' },
]

export default async function Home() {
  const list = await plans()
  const monthly = list.find(p => p.interval_months === 1)

  return (
    <PublicShell>
      {/* Opening: asimetris, langsung menunjukkan produk & contoh angka operasional */}
      <section className="border-b border-gray-200">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:py-20">
          <div className="lg:col-span-6">
            <h1 className="font-display text-[38px] font-semibold leading-[1.1] tracking-[-0.025em] text-gray-900 sm:text-[48px]">
              Kasir offline dan pembukuan untuk semua cabang usaha Anda
            </h1>
            <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-gray-600">
              Catat penjualan di HP atau tablet meski tanpa internet. Pantau omzet, stok, jadwal shift, dan arus kas setiap cabang dalam satu dashboard.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/register" className="rounded-lg bg-espresso-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-espresso-700">
                Mulai coba gratis {TRIAL_DAYS} hari
              </Link>
              <Link href="/login" className="rounded-lg border border-gray-300 bg-white px-5 py-3 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-50">
                Masuk dashboard
              </Link>
            </div>
            {monthly && (
              <p className="mt-4 text-[13px] text-gray-500">
                Tanpa kartu kredit · Setelah masa coba mulai {rupiah(monthly.amount)}/bulan untuk semua cabang.
              </p>
            )}
          </div>

          {/* Contoh tampilan operasional — dilabeli jujur sebagai data contoh */}
          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-md">
              <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50/70 px-5 py-3">
                <div>
                  <p className="text-sm font-semibold text-gray-900">Ringkasan harian · Kedai Utama</p>
                  <p className="text-xs text-gray-500">Contoh tampilan dashboard</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                  Tersinkron
                </span>
              </div>

              <dl className="grid grid-cols-3 border-b border-gray-200">
                <div className="border-r border-gray-200 px-4 py-3.5">
                  <dt className="text-xs text-gray-500">Penjualan</dt>
                  <dd className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-gray-900">Rp 2.840.000</dd>
                </div>
                <div className="border-r border-gray-200 px-4 py-3.5">
                  <dt className="text-xs text-gray-500">Transaksi</dt>
                  <dd className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-gray-900">121</dd>
                </div>
                <div className="px-4 py-3.5">
                  <dt className="text-xs text-gray-500">Pengeluaran</dt>
                  <dd className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-gray-900">Rp 415.000</dd>
                </div>
              </dl>

              <div className="px-5 py-4">
                <div className="flex items-baseline justify-between">
                  <p className="text-xs font-semibold text-gray-700">Menu terlaris hari ini</p>
                  <p className="text-xs text-gray-500">121 item terjual</p>
                </div>
                <ul className="mt-3 space-y-2.5">
                  {SAMPLE_ITEMS.map(item => (
                    <li key={item.name} className="grid grid-cols-[1fr_44px_88px] items-center gap-3 text-[13px]">
                      <span className="truncate font-medium text-gray-900">{item.name}</span>
                      <span className="text-right tabular-nums text-gray-500">{item.qty}×</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-gray-100">
                        <span className="block h-full rounded-full bg-espresso-900" style={{ width: `${item.share * 2.2}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Kapabilitas utama — disusun berjenjang dengan bukti konkret */}
      <section id="fitur" className="border-b border-gray-200 bg-white" aria-labelledby="fitur-title">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <div className="max-w-2xl">
            <h2 id="fitur-title" className="font-display text-3xl font-semibold tracking-[-0.02em] text-gray-900 sm:text-[34px]">
              Dirancang untuk alur kerja kedai harian
            </h2>
            <p className="mt-2.5 text-[15px] leading-relaxed text-gray-600">
              Setiap bagian saling terhubung: transaksi di kasir langsung memperbarui stok, kas shift, dan laporan pemilik cabang.
            </p>
          </div>

          <div className="mt-12 divide-y divide-gray-200 border-t border-gray-200">
            {CAPABILITIES.map(cap => (
              <div key={cap.group} className="grid gap-6 py-9 lg:grid-cols-12">
                <div className="lg:col-span-3">
                  <p className="text-sm font-semibold text-blue-700">{cap.group}</p>
                </div>
                <div className="lg:col-span-5">
                  <h3 className="text-lg font-semibold tracking-[-0.015em] text-gray-900">{cap.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">{cap.detail}</p>
                </div>
                <ul className="space-y-2 text-sm text-gray-700 lg:col-span-4">
                  {cap.points.map(point => (
                    <li key={point} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Harga — ketentuan langsung di samping angka */}
      <section id="harga" className="border-b border-gray-200" aria-labelledby="harga-title">
        <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:py-20">
          <div className="max-w-xl">
            <h2 id="harga-title" className="font-display text-3xl font-semibold tracking-[-0.02em] text-gray-900 sm:text-[34px]">
              Satu harga untuk semua cabang
            </h2>
            <p className="mt-2 text-[15px] text-gray-600">
              Mulai gratis {TRIAL_DAYS} hari. Tambah cabang, perangkat kasir, dan akun Supervisor tanpa biaya tambahan.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {list.map(plan => {
              const saving = monthly && plan.interval_months > 1 ? monthly.amount * plan.interval_months - plan.amount : 0
              const featured = saving > 0
              return (
                <div key={plan.code} className={`flex flex-col justify-between rounded-xl border bg-white p-6 shadow-sm ${featured ? 'border-espresso-900 ring-1 ring-espresso-900' : 'border-gray-200'}`}>
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold text-gray-900">{plan.name}</h3>
                      {saving > 0 && <span className="text-xs font-semibold text-blue-700">Hemat {rupiah(saving)}</span>}
                    </div>
                    <p className="mt-4 text-3xl font-semibold tracking-[-0.02em] tabular-nums text-gray-900">
                      {rupiah(plan.amount)}
                      <span className="text-sm font-normal text-gray-500"> / {plan.interval_months === 1 ? 'bulan' : 'tahun'}</span>
                    </p>
                    <p className="mt-1.5 text-xs text-gray-500">
                      Berlaku untuk seluruh cabang Anda · berhenti kapan saja.
                    </p>
                    <ul className="mt-6 space-y-2.5 border-t border-gray-100 pt-5 text-sm text-gray-700">
                      {['Cabang & perangkat kasir tanpa batas', 'Semua laporan keuangan, stok, dan jadwal', 'Akun Supervisor per cabang', `Coba gratis ${TRIAL_DAYS} hari sebelum bayar`].map(f => (
                        <li key={f} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Link href="/register" className={`mt-7 block rounded-lg px-4 py-2.5 text-center text-sm font-semibold transition-colors ${featured ? 'bg-espresso-900 text-white hover:bg-espresso-700' : 'border border-gray-300 bg-white text-gray-900 hover:bg-gray-50'}`}>
                    Coba gratis {TRIAL_DAYS} hari
                  </Link>
                </div>
              )
            })}
          </div>
          <p className="mt-4 text-xs text-gray-500">Harga dalam Rupiah. Pembayaran otomatis dan aman melalui Xendit.</p>
        </div>
      </section>

      {/* FAQ dengan disclosure native */}
      <section className="bg-white" aria-labelledby="faq-title">
        <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:py-20">
          <h2 id="faq-title" className="font-display text-2xl font-semibold tracking-[-0.02em] text-gray-900 sm:text-3xl">
            Pertanyaan umum
          </h2>
          <div className="mt-8 divide-y divide-gray-200 border-y border-gray-200">
            {FAQ.map(({ q, a }) => (
              <details key={q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold text-gray-900 [&::-webkit-details-marker]:hidden">
                  <span>{q}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 transition-transform duration-150 group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-gray-600">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </PublicShell>
  )
}
