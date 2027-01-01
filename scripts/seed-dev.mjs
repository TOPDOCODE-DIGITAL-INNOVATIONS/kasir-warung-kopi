/**
 * Seeder data testing lengkap untuk database DEV.
 * - MENJAGA semua akun `auth.users`, daftar cabang `public.businesses` (ID, owner, nama, sync_token),
 *   penugasan `public.business_supervisors`, dan referensi `public.units`.
 * - Mereset & mengisi ulang seluruh data operasional (produk, stok, supplier, pembelian, transaksi,
 *   shift, pengeluaran, pegawai, gaji, jadwal shift, modal, tutup buku, ringkasan lama, sync events,
 *   serta `pos_config` yang sinkron) dengan tanggal relatif terhadap waktu server (WIB).
 *
 * PENGAMAN: hanya boleh berjalan jika APP_ENV=development dan BUKAN project production.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const PROD_REF_DENYLIST = new Set(['abxqhjuhleopzstxmvet'])

const UNITS = {
  pcs: '00000000-0000-0000-0000-000000000001',
  g: '00000000-0000-0000-0000-000000000002',
  kg: '00000000-0000-0000-0000-000000000003',
  ml: '00000000-0000-0000-0000-000000000004',
  l: '00000000-0000-0000-0000-000000000005',
  pack: '00000000-0000-0000-0000-000000000006',
  box: '00000000-0000-0000-0000-000000000007',
  bottle: '00000000-0000-0000-0000-000000000008',
}

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {}
  const out = {}
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(trimmed)
    if (m) {
      const val = m[2].replace(/^['"]|['"]$/g, '')
      if (val !== '') out[m[1]] = val
    }
  }
  return out
}

function readSupabaseCliToken() {
  const tokenFile = path.join(os.homedir(), '.supabase', 'access-token')
  if (fs.existsSync(tokenFile)) {
    const t = fs.readFileSync(tokenFile, 'utf8').trim()
    if (t) return t
  }
  if (process.platform === 'darwin') {
    try {
      const t = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      if (t) return t
    } catch {
      // ignore
    }
  }
  return ''
}

function resolveDevConfig() {
  const env = { ...process.env, ...readEnvFile(path.join(rootDir, '.env')) }
  const target = (env.APP_ENV || 'development').trim().toLowerCase()
  if (target !== 'development') {
    throw new Error(`DITOLAK: Seeder hanya boleh dijalankan pada APP_ENV=development (saat ini: ${target}).`)
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL
  const refMatch = /https:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url || '')
  if (!refMatch) throw new Error(`NEXT_PUBLIC_SUPABASE_URL tidak valid: ${url}`)
  const projectRef = refMatch[1]
  if (PROD_REF_DENYLIST.has(projectRef)) {
    throw new Error(`DITOLAK: Project ${projectRef} adalah database PRODUCTION!`)
  }
  const token = (env.SUPABASE_ACCESS_TOKEN || '').trim() || readSupabaseCliToken()
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN tidak ditemukan di .env atau Supabase CLI.')
  return { projectRef, token }
}

async function runQuery(config, sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${config.projectRef}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`Supabase query failed (${res.status}): ${text.slice(0, 1200)}`)
  }
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const esc = (v) => {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') return String(v)
  return `'${String(v).replace(/'/g, "''")}'`
}
const jsonb = (v) => `${esc(JSON.stringify(v))}::jsonb`
const uuid = () => crypto.randomUUID()

function hashPin(pin) {
  const pinSalt = crypto.randomBytes(8).toString('hex')
  const pinHash = crypto.createHash('sha256').update(`${pinSalt}:${pin}`).digest('hex')
  return { pinSalt, pinHash }
}

function addDays(ymd, delta) {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function mondayOfWeek(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`)
  const day = d.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setUTCDate(d.getUTCDate() + diff)
  return d.toISOString().slice(0, 10)
}

function catalogForBranch(branchName) {
  const lower = branchName.toLowerCase()
  const isFood = lower.includes('lalapan') || lower.includes('rujak') || lower.includes('makan')
  if (lower.includes('lalapan')) {
    return [
      { slug: 'ayam-goreng', name: 'Nasi Ayam Goreng Lalapan', cat: 'makanan', price: 24000, cost: 13500, stock: 32, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Ayam kampung goreng + sambal terasi + lalapan segar' },
      { slug: 'lele-goreng', name: 'Nasi Lele Goreng', cat: 'makanan', price: 20000, cost: 10500, stock: 8, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Lele goreng garing dengan sambal tomat' },
      { slug: 'bebek-goreng', name: 'Nasi Bebek Goreng', cat: 'makanan', price: 32000, cost: 19000, stock: 18, min: 6, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Bebek ungkep goreng rempah + sambal hijau' },
      { slug: 'tahu-tempe', name: 'Tahu Tempe Penyet', cat: 'camilan', price: 12000, cost: 5000, stock: 25, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Tahu dan tempe goreng penyet sambal bawang' },
      { slug: 'cah-kangkung', name: 'Cah Kangkung Terasi', cat: 'makanan', price: 14000, cost: 6000, stock: -1, min: 0, mode: 'none', buy: false, sell: true, unit: 'pcs', desc: 'Tumis kangkung bumbu terasi pedas' },
      { slug: 'es-teh', name: 'Es Teh Manis', cat: 'minuman', price: 6000, cost: 1500, stock: -1, min: 0, mode: 'none', buy: false, sell: true, unit: 'pcs', desc: 'Teh melati dingin manis pas' },
      { slug: 'es-jeruk', name: 'Es Jeruk Peras', cat: 'minuman', price: 10000, cost: 4000, stock: 40, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Jeruk peras segar dengan es batu' },
      { slug: 'air-mineral', name: 'Air Mineral 600ml', cat: 'minuman', price: 5000, cost: 2800, stock: 54, min: 12, mode: 'self', buy: true, sell: true, unit: 'bottle', desc: 'Air mineral botol dingin' },
      { slug: 'kerupuk', name: 'Kerupuk Udang', cat: 'camilan', price: 4000, cost: 1800, stock: 6, min: 10, mode: 'self', buy: true, sell: true, unit: 'pack', desc: 'Kerupuk udang renyah' },
      { slug: 'minyak-goreng', name: 'Minyak Goreng 2L (Bahan)', cat: 'makanan', price: 0, cost: 34000, stock: 12, min: 4, mode: 'self', buy: true, sell: false, unit: 'pack', desc: 'Stok bahan dapur minyak goreng' },
      { slug: 'beras-premium', name: 'Beras Premium 5kg (Bahan)', cat: 'makanan', price: 0, cost: 72000, stock: 6, min: 3, mode: 'self', buy: true, sell: false, unit: 'pack', desc: 'Stok beras utama dapur' },
    ]
  }
  if (isFood) {
    return [
      { slug: 'rujak-pindang', name: 'Rujak Kuah Pindang', cat: 'makanan', price: 16000, cost: 7500, stock: 38, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Buah segar dengan bumbu kuah pindang khas Bali' },
      { slug: 'rujak-gula', name: 'Rujak Gula Bali', cat: 'makanan', price: 15000, cost: 7000, stock: 26, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Rujak buah dengan gula aren cair & kacang' },
      { slug: 'tipat-cantok', name: 'Tipat Cantok', cat: 'makanan', price: 18000, cost: 8500, stock: 7, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Ketupat sayur rebus dengan bumbu kacang ulek' },
      { slug: 'bulung-boni', name: 'Bulung Kuah Pindang', cat: 'camilan', price: 14000, cost: 6500, stock: 15, min: 6, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Rumput laut segar dengan parutan kelapa & kuah pindang' },
      { slug: 'es-daluman', name: 'Es Daluman Gula Aren', cat: 'minuman', price: 12000, cost: 4500, stock: 22, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Cincau hijau Bali dengan santan dan gula aren' },
      { slug: 'es-kelapa', name: 'Es Kelapa Muda', cat: 'minuman', price: 13000, cost: 6000, stock: 19, min: 6, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Kelapa muda utuh/serut dingin' },
      { slug: 'es-teh', name: 'Es Teh Manis', cat: 'minuman', price: 6000, cost: 1500, stock: -1, min: 0, mode: 'none', buy: false, sell: true, unit: 'pcs', desc: 'Es teh melati manis' },
      { slug: 'air-mineral', name: 'Air Mineral 600ml', cat: 'minuman', price: 5000, cost: 2800, stock: 42, min: 12, mode: 'self', buy: true, sell: true, unit: 'bottle', desc: 'Air mineral dingin' },
      { slug: 'kerupuk-kulit', name: 'Kerupuk Kulit', cat: 'camilan', price: 8000, cost: 4200, stock: 5, min: 8, mode: 'self', buy: true, sell: true, unit: 'pack', desc: 'Kerupuk rambak renyah' },
      { slug: 'gula-aren', name: 'Gula Aren Bali 1kg (Bahan)', cat: 'makanan', price: 0, cost: 28000, stock: 9, min: 4, mode: 'self', buy: true, sell: false, unit: 'kg', desc: 'Bahan baku gula aren cair' },
      { slug: 'kacang-tanah', name: 'Kacang Tanah Kupas 1kg (Bahan)', cat: 'makanan', price: 0, cost: 32000, stock: 5, min: 3, mode: 'self', buy: true, sell: false, unit: 'kg', desc: 'Bahan baku bumbu tipat cantok' },
    ]
  }
  return [
    { slug: 'kopsu-aren', name: 'Es Kopi Susu Gula Aren', cat: 'minuman', price: 22000, cost: 8500, stock: 48, min: 12, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Espresso house blend + susu segar + gula aren organik' },
    { slug: 'americano', name: 'Iced Americano', cat: 'minuman', price: 18000, cost: 5200, stock: -1, min: 0, mode: 'none', buy: false, sell: true, unit: 'pcs', desc: 'Double shot arabika Kintamani dingin' },
    { slug: 'caffe-latte', name: 'Caffe Latte', cat: 'minuman', price: 24000, cost: 9200, stock: 35, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Espresso lembut dengan steamed milk creamy' },
    { slug: 'matcha-latte', name: 'Matcha Latte', cat: 'minuman', price: 25000, cost: 10500, stock: 7, min: 10, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Pure matcha Jepang dengan susu full cream' },
    { slug: 'chocolate', name: 'Belgian Iced Chocolate', cat: 'minuman', price: 23000, cost: 9000, stock: 28, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Cokelat pekat dingin dengan topping cocoa' },
    { slug: 'lychee-tea', name: 'Lychee Iced Tea', cat: 'minuman', price: 19000, cost: 6500, stock: 24, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Teh hitam dingin dengan buah leci segar' },
    { slug: 'air-mineral', name: 'Air Mineral 600ml', cat: 'minuman', price: 6000, cost: 2800, stock: 50, min: 15, mode: 'self', buy: true, sell: true, unit: 'bottle', desc: 'Air mineral botol dingin' },
    { slug: 'pisang-keju', name: 'Pisang Goreng Keju Cokelat', cat: 'camilan', price: 18000, cost: 7200, stock: 16, min: 6, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Pisang kepok crispy topping keju parut & meses' },
    { slug: 'roti-bakar', name: 'Roti Bakar Kaya Butter', cat: 'camilan', price: 17000, cost: 6800, stock: 5, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Roti toast selai srikaya & mentega gurih' },
    { slug: 'kentang-goreng', name: 'French Fries Crispy', cat: 'camilan', price: 20000, cost: 8000, stock: 21, min: 8, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Kentang goreng shoestring + saus sambal & mayo' },
    { slug: 'nasi-katsu', name: 'Rice Bowl Chicken Katsu', cat: 'makanan', price: 29000, cost: 14500, stock: 14, min: 5, mode: 'self', buy: true, sell: true, unit: 'pcs', desc: 'Nasi hangat + ayam katsu renyah + saus teriyaki' },
    { slug: 'biji-kopi', name: 'Biji Kopi House Blend 1kg (Bahan)', cat: 'minuman', price: 0, cost: 165000, stock: 9, min: 4, mode: 'self', buy: true, sell: false, unit: 'kg', desc: 'Bahan baku biji kopi 70% arabika 30% robusta' },
    { slug: 'susu-uht', name: 'Susu UHT Full Cream 1L (Bahan)', cat: 'minuman', price: 0, cost: 19500, stock: 18, min: 10, mode: 'self', buy: true, sell: false, unit: 'l', desc: 'Stok susu bar untuk latte & kopi susu' },
  ]
}

function employeesForBranch(branchName) {
  const isFood = /lalapan|rujak|makan/i.test(branchName)
  if (isFood) {
    return [
      { name: 'Made Wirawan', job: 'Kepala Dapur', salary: 3400000, cycle: 'monthly', active: true },
      { name: 'Komang Ayu', job: 'Kasir', salary: 2700000, cycle: 'monthly', active: true },
      { name: 'Putu Adi', job: 'Koki', salary: 2900000, cycle: 'monthly', active: true },
      { name: 'Kadek Sari', job: 'Crew / Pelayan', salary: 700000, cycle: 'weekly', active: true },
      { name: 'Wayan Dodi', job: 'Helper (Resign)', salary: 2400000, cycle: 'monthly', active: false },
    ]
  }
  return [
    { name: 'Raka Pratama', job: 'Head Barista', salary: 3600000, cycle: 'monthly', active: true },
    { name: 'Wulan Sari', job: 'Kasir', salary: 2800000, cycle: 'monthly', active: true },
    { name: 'Dimas Putra', job: 'Barista', salary: 3000000, cycle: 'monthly', active: true },
    { name: 'Nadia Putri', job: 'Kitchen & Bar', salary: 750000, cycle: 'weekly', active: true },
    { name: 'Bima Mahendra', job: 'Part-time (Nonaktif)', salary: 2000000, cycle: 'monthly', active: false },
  ]
}

const SUPPLIER_TEMPLATES = [
  { code: 'SUP-KOP', name: 'Roastery Kopi Kintamani', contact: 'Pak Gede', phone: '081238001101', email: 'order@kopikintamani.test', address: 'Jl. Raya Kintamani No. 18, Bangli', notes: 'Pengiriman biji kopi tiap Senin & Kamis' },
  { code: 'SUP-DRY', name: 'Agen Susu & Dairy Bali', contact: 'Bu Luh', phone: '081238001102', email: 'sales@dairybali.test', address: 'Jl. Gatot Subroto Barat No. 45, Denpasar', notes: 'Minimal order 1 karton susu UHT' },
  { code: 'SUP-BHK', name: 'Grosir Sembako & Dapur Segar', contact: 'Pak Nyoman', phone: '081238001103', email: 'sembako@dapursegar.test', address: 'Pasar Badung Blok B-12, Denpasar', notes: 'Buka mulai pukul 05.00 WITA' },
  { code: 'SUP-PKG', name: 'Bali Cup & Kemasan', contact: 'Sinta', phone: '081238001104', email: 'cs@balicup.test', address: 'Jl. Mahendradatta No. 99, Denpasar', notes: 'Cup sablon, sedotan kertas, paper bag' },
]

const CATEGORIES = [
  { id: 'all', name: 'Semua Menu', iconName: 'Coffee' },
  { id: 'minuman', name: 'Minuman', iconName: 'CupSoda' },
  { id: 'makanan', name: 'Makanan', iconName: 'Utensils' },
  { id: 'camilan', name: 'Camilan', iconName: 'Utensils' },
]

const CUSTOMERS = ['Rina', 'Budi', 'Siti', 'Agus', 'Dewi', 'Hendra', 'Lestari', 'Yudi', 'Tari', 'Andi', 'Gede', 'Komang']

async function main() {
  const config = resolveDevConfig()
  console.log(`Target DEV: ${config.projectRef}`)

  const metaRes = await runQuery(config, `
    SELECT json_build_object(
      'today', to_char((now() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD'),
      'businesses', (
        SELECT coalesce(json_agg(row_to_json(b) ORDER BY b.created_at), '[]'::json)
        FROM (
          SELECT b.id, b.owner_id, b.name, b.created_at,
                 coalesce(u.raw_user_meta_data->>'name', split_part(u.email, '@', 1), 'Owner') AS owner_name,
                 u.email AS owner_email
          FROM public.businesses b
          JOIN auth.users u ON u.id = b.owner_id
          ORDER BY b.created_at
        ) b
      )
    ) AS meta;
  `)
  const meta = metaRes[0]?.meta
  if (!meta?.businesses?.length) {
    throw new Error('Tidak ada cabang di public.businesses untuk di-seed.')
  }
  const today = meta.today
  const thisMonth = today.slice(0, 7)
  const prevMonth = shiftMonth(thisMonth, -1)
  const twoMonthsAgo = shiftMonth(thisMonth, -2)
  const threeMonthsAgo = shiftMonth(thisMonth, -3)
  const weekStart = mondayOfWeek(today)
  const nextWeekStart = addDays(weekStart, 7)

  console.log(`Tanggal server (WIB): ${today} | Jumlah cabang: ${meta.businesses.length}`)

  const stmts = []
  stmts.push('BEGIN;')

  // 1. Bersihkan semua data operasional (KECUALI auth.users, businesses, business_supervisors, units)
  stmts.push(`
    TRUNCATE TABLE
      public.schedule_assignments,
      public.schedule_shifts,
      public.salary_payments,
      public.employees,
      public.stock_adjustment_lines,
      public.stock_adjustments,
      public.purchase_lines,
      public.purchases,
      public.product_suppliers,
      public.recipe_lines,
      public.recipes,
      public.item_units,
      public.expenses,
      public.transactions,
      public.shifts,
      public.draft_orders,
      public.deleted_records,
      public.sync_events,
      public.manual_summaries,
      public.capital_entries,
      public.book_period_rules,
      public.products,
      public.suppliers
    RESTART IDENTITY CASCADE;
  `)

  // 2. Seed suppliers per owner
  const ownerMap = new Map()
  for (const b of meta.businesses) {
    if (!ownerMap.has(b.owner_id)) {
      ownerMap.set(b.owner_id, { id: b.owner_id, name: b.owner_name, email: b.owner_email, suppliers: [] })
    }
  }

  for (const owner of ownerMap.values()) {
    for (const tpl of SUPPLIER_TEMPLATES) {
      const supId = uuid()
      owner.suppliers.push({ id: supId, ...tpl })
      stmts.push(`
        INSERT INTO public.suppliers (id, owner_id, code, name, contact_name, email, phone, address, notes, is_active)
        VALUES (${esc(supId)}, ${esc(owner.id)}, ${esc(tpl.code)}, ${esc(tpl.name)}, ${esc(tpl.contact)}, ${esc(tpl.email)}, ${esc(tpl.phone)}, ${esc(tpl.address)}, ${esc(tpl.notes)}, TRUE);
      `)
    }
  }

  const summary = {
    branches: 0,
    suppliers: ownerMap.size * SUPPLIER_TEMPLATES.length,
    products: 0,
    purchases: 0,
    transactions: 0,
    expenses: 0,
    employees: 0,
    salaryPayments: 0,
    scheduleAssignments: 0,
  }

  // 3. Seed per cabang
  for (let bi = 0; bi < meta.businesses.length; bi++) {
    const b = meta.businesses[bi]
    const owner = ownerMap.get(b.owner_id)
    const deviceCode = `KASIR-${String(bi + 1).padStart(2, '0')}`
    summary.branches++

    // 3a. Cashiers untuk pos_config
    const ownerPin = hashPin('1234')
    const kasir1Pin = hashPin('1111')
    const kasir2Pin = hashPin('1122')
    const supPin = hashPin('2222')
    const cashiers = [
      { id: `c-owner-${bi + 1}`, name: owner.name, role: 'Owner', avatarColor: 'bg-amber-600 text-white', isActive: false, ...ownerPin },
      { id: `c-kasir-${bi + 1}a`, name: bi % 2 === 0 ? 'Wulan Sari' : 'Komang Ayu', role: 'Kasir', avatarColor: 'bg-emerald-600 text-white', isActive: true, ...kasir1Pin },
      { id: `c-kasir-${bi + 1}b`, name: bi % 2 === 0 ? 'Dimas Putra' : 'Putu Adi', role: 'Kasir', avatarColor: 'bg-sky-600 text-white', isActive: false, ...kasir2Pin },
      { id: `c-sup-${bi + 1}`, name: bi % 2 === 0 ? 'Raka Pratama' : 'Made Wirawan', role: 'Supervisor', avatarColor: 'bg-violet-600 text-white', isActive: false, ...supPin },
    ]

    // 3b. Products + item_units + pos_config products
    const catalog = catalogForBranch(b.name)
    const seededProducts = []
    const posProducts = []

    for (let pi = 0; pi < catalog.length; pi++) {
      const item = catalog[pi]
      const prodId = `p-seed-${bi + 1}-${item.slug}`
      const invId = uuid()
      const unitId = UNITS[item.unit] || UNITS.pcs
      const itemUnitId = uuid()
      const sku = `SKU-${bi + 1}${String(pi + 1).padStart(3, '0')}`
      const posObj = {
        id: prodId,
        name: item.name,
        price: item.price,
        stock: item.stock,
        costPrice: item.cost,
        categoryId: item.cat,
        description: item.desc,
        isAvailable: true,
        costVerified: true,
      }
      seededProducts.push({ ...item, prodId, invId, unitId, itemUnitId, sku })
      if (item.sell) posProducts.push(posObj)
      summary.products++

      stmts.push(`
        INSERT INTO public.products (
          business_id, id, inventory_id, owner_id, sku, name, description,
          category_id, price, cost_price, stock, min_stock, stock_mode,
          cost_source, base_unit_id, can_buy, can_sell, is_available, is_active,
          pos_managed, pos_sync_enabled, raw, cost_verified_at, stock_updated_at
        ) VALUES (
          ${esc(b.id)}, ${esc(prodId)}, ${esc(invId)}, ${esc(b.owner_id)}, ${esc(sku)},
          ${esc(item.name)}, ${esc(item.desc)}, ${esc(item.cat)}, ${item.price}, ${item.cost},
          ${item.stock}, ${item.min}, ${esc(item.mode)}, 'manual', ${esc(unitId)},
          ${esc(item.buy)}, ${esc(item.sell)}, TRUE, TRUE, ${esc(item.sell)}, ${esc(item.sell)},
          ${jsonb(posObj)}, now() - interval '2 days', now() - interval '1 hour'
        );
      `)
    }

    // 3c. Update pos_config cabang
    const posConfig = {
      categories: CATEGORIES,
      products: posProducts,
      cashiers,
      settings: {
        storeName: b.name,
        storeTagline: 'Kopi & Sajian Hangat Setiap Hari',
        address: 'Jl. Raya Mengwi No. 88, Badung, Bali',
        phone: '082145931513',
        enableTax: false,
        taxRatePercent: 0,
        receiptHeaderMsg: b.name,
        receiptFooterMsg: 'Terima kasih atas kunjungan Anda!',
        wifiName: `${b.name.replace(/\s+/g, '')}_WiFi`,
        wifiPassword: 'kopienak123',
        qrisMerchantName: b.name,
        bankAccounts: [{ bankName: 'BCA', accountNumber: '7720182934', accountHolder: owner.name }],
        eWallets: [],
      },
    }
    stmts.push(`
      UPDATE public.businesses
      SET pos_config = ${jsonb(posConfig)},
          pos_config_updated_at = now(),
          last_synced_at = now() - interval '8 minutes',
          last_device_code = ${esc(deviceCode)}
      WHERE id = ${esc(b.id)};
    `)

    // 3d. Purchases + purchase_lines + linked purchase expenses (3 invoice per cabang)
    const buyables = seededProducts.filter((p) => p.buy && p.cost > 0)
    const purchaseDays = [2, 9, 18]
    for (let invIdx = 0; invIdx < purchaseDays.length; invIdx++) {
      const pDate = addDays(today, -purchaseDays[invIdx])
      const supplier = owner.suppliers[invIdx % owner.suppliers.length]
      const purchaseId = uuid()
      const docNum = `PO-${pDate.replace(/-/g, '')}-${bi + 1}${invIdx + 1}`
      const picked = [buyables[(invIdx * 2) % buyables.length], buyables[(invIdx * 2 + 1) % buyables.length]]
      const entryGroupId = uuid()

      stmts.push(`
        INSERT INTO public.purchases (id, owner_id, business_id, supplier_id, document_number, supplier_invoice_number, purchased_at, status, supplier_name, notes)
        VALUES (${esc(purchaseId)}, ${esc(b.owner_id)}, ${esc(b.id)}, ${esc(supplier.id)}, ${esc(docNum)}, ${esc('INV-' + (1000 + bi * 10 + invIdx))}, ${esc(`${pDate}T10:30:00+07:00`)}::timestamptz, 'draft', ${esc(supplier.name)}, 'Restok rutin cabang');
      `)

      picked.forEach((prod, lineIdx) => {
        const lineId = uuid()
        const qty = prod.sell ? 15 + invIdx * 5 : 4 + invIdx
        const unitPrice = prod.cost
        const total = qty * unitPrice
        const unitSubquery = `(SELECT id FROM public.item_units WHERE product_id = ${esc(prod.invId)} AND factor_to_base = 1 LIMIT 1)`
        stmts.push(`
          INSERT INTO public.purchase_lines (id, owner_id, business_id, purchase_id, product_id, item_unit_id, quantity, factor_snapshot, unit_price, discount_amount, tax_amount, product_name, unit_code, sort_order, notes)
          VALUES (${esc(lineId)}, ${esc(b.owner_id)}, ${esc(b.id)}, ${esc(purchaseId)}, ${esc(prod.invId)}, ${unitSubquery}, ${qty}, 1, ${unitPrice}, 0, 0, ${esc(prod.name)}, ${esc(prod.unit)}, ${lineIdx}, 'Restok supplier');
        `)
        stmts.push(`
          INSERT INTO public.expenses (
            business_id, id, scope, date, category, amount, note, from_drawer, created_by, created_at,
            product_id, product_name, quantity, item_unit_id, unit_label, purchase_line_id,
            entry_group_id, entry_position, supplier_id, supplier_name
          ) VALUES (
            ${esc(b.id)}, ${esc(`EXP-PO-${bi + 1}-${invIdx}-${lineIdx}`)}, 'daily', ${esc(pDate)},
            'Pembelian Bahan', ${total}, ${esc(`Restok ${prod.name}`)}, FALSE, ${esc(owner.name)},
            ${esc(`${pDate}T10:35:00+07:00`)}::timestamptz, ${esc(prod.invId)}, ${esc(prod.name)},
            ${qty}, ${unitSubquery}, ${esc(prod.unit)}, ${esc(lineId)},
            ${esc(entryGroupId)}, ${lineIdx}, ${esc(supplier.id)}, ${esc(supplier.name)}
          );
        `)
        summary.expenses++
      })

      stmts.push(`UPDATE public.purchases SET status = 'posted' WHERE id = ${esc(purchaseId)};`)
      summary.purchases++
    }

    // 3e. Stock adjustments (opname, usage, damage)
    const tracked = seededProducts.filter((p) => p.stock >= 0)
    const adjConfigs = [
      { daysAgo: 1, mode: 'count', prod: tracked[0], before: tracked[0].stock + 2, after: tracked[0].stock, qty: tracked[0].stock, reason: 'Stok opname harian tutup shift' },
      { daysAgo: 3, mode: 'usage', prod: tracked[tracked.length - 1], before: tracked[tracked.length - 1].stock + 2, after: tracked[tracked.length - 1].stock, qty: 2, reason: 'Pemakaian produksi bar/dapur' },
      { daysAgo: 6, mode: 'damage', prod: tracked[3], before: tracked[3].stock + 1, after: tracked[3].stock, qty: 1, reason: 'Kemasan bocor / rusak' },
    ]
    for (const adj of adjConfigs) {
      const adjId = uuid()
      const adjDate = addDays(today, -adj.daysAgo)
      stmts.push(`
        INSERT INTO public.stock_adjustments (id, business_id, owner_id, created_at, created_by, created_by_name, note, request)
        VALUES (${esc(adjId)}, ${esc(b.id)}, ${esc(b.owner_id)}, ${esc(`${adjDate}T21:15:00+07:00`)}::timestamptz, ${esc(b.owner_id)}, ${esc(owner.name)}, ${esc(adj.reason)}, ${jsonb({ mode: adj.mode, seeded: true })});
      `)
      stmts.push(`
        INSERT INTO public.stock_adjustment_lines (adjustment_id, business_id, owner_id, product_id, product_name, unit_code, mode, quantity, before_stock, after_stock, reason, created_at)
        VALUES (${esc(adjId)}, ${esc(b.id)}, ${esc(b.owner_id)}, ${esc(adj.prod.invId)}, ${esc(adj.prod.name)}, ${esc(adj.prod.unit)}, ${esc(adj.mode)}, ${adj.qty}, ${adj.before}, ${adj.after}, ${esc(adj.reason)}, ${esc(`${adjDate}T21:15:00+07:00`)}::timestamptz);
      `)
    }

    // 3f. Shifts + Transactions (24 transaksi per cabang: hari ini, kemarin, 7 hari, 30 hari)
    const sellables = seededProducts.filter((p) => p.sell)
    const txDays = [
      // Hari ini (6 transaksi)
      { d: 0, h: 8, m: 15, pay: 'tunai', status: 'completed' },
      { d: 0, h: 9, m: 40, pay: 'qris', status: 'completed' },
      { d: 0, h: 11, m: 10, pay: 'qris', status: 'completed' },
      { d: 0, h: 12, m: 25, pay: 'tunai', status: 'completed', overpay: 3000 },
      { d: 0, h: 13, m: 5, pay: 'ewallet', status: 'completed' },
      { d: 0, h: 14, m: 20, pay: 'hutang', status: 'completed', debt: 'unpaid' },
      // Kemarin (5 transaksi)
      { d: 1, h: 9, m: 10, pay: 'tunai', status: 'completed' },
      { d: 1, h: 11, m: 45, pay: 'qris', status: 'completed' },
      { d: 1, h: 14, m: 30, pay: 'transfer', status: 'completed' },
      { d: 1, h: 16, m: 15, pay: 'tunai', status: 'cancelled' },
      { d: 1, h: 19, m: 50, pay: 'qris', status: 'completed' },
      // 2-7 hari lalu (7 transaksi)
      { d: 2, h: 10, m: 20, pay: 'qris', status: 'completed' },
      { d: 2, h: 17, m: 10, pay: 'tunai', status: 'completed' },
      { d: 3, h: 13, m: 35, pay: 'qris', status: 'completed' },
      { d: 4, h: 15, m: 0, pay: 'hutang', status: 'completed', debt: 'paid' },
      { d: 5, h: 11, m: 5, pay: 'tunai', status: 'completed' },
      { d: 6, h: 18, m: 40, pay: 'ewallet', status: 'completed' },
      { d: 7, h: 10, m: 15, pay: 'qris', status: 'completed' },
      // 8-28 hari lalu (6 transaksi)
      { d: 10, h: 12, m: 0, pay: 'tunai', status: 'completed' },
      { d: 13, h: 16, m: 20, pay: 'qris', status: 'completed' },
      { d: 16, h: 19, m: 10, pay: 'transfer', status: 'completed' },
      { d: 20, h: 11, m: 30, pay: 'qris', status: 'completed' },
      { d: 24, h: 15, m: 45, pay: 'tunai', status: 'completed' },
      { d: 27, h: 18, m: 0, pay: 'qris', status: 'completed' },
    ]

    const shiftByDay = new Map()
    for (let ti = 0; ti < txDays.length; ti++) {
      const spec = txDays[ti]
      const txDay = addDays(today, -spec.d)
      const shiftId = `SHF-${bi + 1}-${txDay}`
      const cashier = cashiers[1 + (ti % 2)]

      const p1 = sellables[(ti * 2 + bi) % sellables.length]
      const p2 = sellables[(ti * 2 + bi + 3) % sellables.length]
      const q1 = 1 + (ti % 3)
      const q2 = ti % 2 === 0 ? 1 : 2
      const items = [
        { quantity: q1, unitPrice: p1.price, totalPrice: q1 * p1.price, product: { id: p1.prodId, name: p1.name, price: p1.price, categoryId: p1.cat, costPrice: p1.cost } },
        { quantity: q2, unitPrice: p2.price, totalPrice: q2 * p2.price, product: { id: p2.prodId, name: p2.name, price: p2.price, categoryId: p2.cat, costPrice: p2.cost } },
      ]
      const subtotal = items.reduce((s, it) => s + it.totalPrice, 0)
      const discount = ti % 5 === 0 ? 2000 : 0
      const grandTotal = Math.max(0, subtotal - discount)
      const overpay = spec.overpay || 0
      const amountPaid = spec.pay === 'hutang' ? (spec.debt === 'paid' ? grandTotal : 0) : (spec.pay === 'tunai' ? Math.ceil((grandTotal + overpay) / 5000) * 5000 : grandTotal)
      const change = spec.pay === 'tunai' ? Math.max(0, amountPaid - grandTotal - overpay) : 0
      const ts = `${txDay}T${String(spec.h).padStart(2, '0')}:${String(spec.m).padStart(2, '0')}:00+07:00`
      const txId = `TRX-${txDay.replace(/-/g, '')}-${bi + 1}${String(ti + 1).padStart(2, '0')}`
      const customer = CUSTOMERS[(ti + bi * 3) % CUSTOMERS.length]

      const sh = shiftByDay.get(txDay) || { id: shiftId, day: txDay, cashier, cash: 0, nonCash: 0, debt: 0, count: 0 }
      if (spec.status === 'completed') {
        sh.count++
        if (spec.pay === 'tunai') sh.cash += grandTotal
        else if (spec.pay === 'hutang') sh.debt += grandTotal
        else sh.nonCash += grandTotal
      }
      shiftByDay.set(txDay, sh)

      stmts.push(`
        INSERT INTO public.transactions (
          business_id, id, created_at, device_code, shift_id, cashier_id, cashier_name,
          order_type, customer_name, items, subtotal, discount_amount, discount_reason,
          tax_amount, grand_total, payment_type, payment_detail, amount_paid, change_amount,
          overpay_amount, status, cancel_reason, cancelled_at, cancelled_by,
          debt_status, debt_paid_at, debt_paid_method, notes
        ) VALUES (
          ${esc(b.id)}, ${esc(txId)}, ${esc(ts)}::timestamptz, ${esc(deviceCode)}, ${esc(shiftId)},
          ${esc(cashier.id)}, ${esc(cashier.name)}, ${esc(ti % 3 === 0 ? 'takeaway' : 'dine_in')},
          ${esc(customer)}, ${jsonb(items)}, ${subtotal}, ${discount}, ${discount ? esc('Promo pelanggan') : 'NULL'},
          0, ${grandTotal}, ${esc(spec.pay)}, ${esc(spec.pay === 'qris' ? 'QRIS Statis' : spec.pay === 'transfer' ? 'BCA' : null)},
          ${amountPaid}, ${change}, ${overpay}, ${esc(spec.status)},
          ${spec.status === 'cancelled' ? esc('Pelanggan ubah pesanan') : 'NULL'},
          ${spec.status === 'cancelled' ? `${esc(ts)}::timestamptz + interval '5 minutes'` : 'NULL'},
          ${spec.status === 'cancelled' ? esc(cashier.name) : 'NULL'},
          ${spec.pay === 'hutang' ? esc(spec.debt) : 'NULL'},
          ${spec.debt === 'paid' ? `${esc(ts)}::timestamptz + interval '1 day'` : 'NULL'},
          ${spec.debt === 'paid' ? esc('tunai') : 'NULL'},
          ${spec.overpay ? esc('Tips kasir / lebih bayar') : 'NULL'}
        );
      `)
      summary.transactions++
    }

    for (const sh of shiftByDay.values()) {
      const startTs = `${sh.day}T07:30:00+07:00`
      const isOpen = sh.day === today
      const endTs = isOpen ? null : `${sh.day}T22:00:00+07:00`
      const startingCash = 300000
      const expectedCash = startingCash + sh.cash
      stmts.push(`
        INSERT INTO public.shifts (
          business_id, id, cashier_id, cashier_name, start_time, end_time,
          starting_cash, ending_cash_actual, expected_cash,
          total_sales_cash, total_sales_non_cash, total_sales_debt,
          expenses_cash, total_transactions, status
        ) VALUES (
          ${esc(b.id)}, ${esc(sh.id)}, ${esc(sh.cashier.id)}, ${esc(sh.cashier.name)},
          ${esc(startTs)}::timestamptz, ${endTs ? `${esc(endTs)}::timestamptz` : 'NULL'},
          ${startingCash}, ${isOpen ? 'NULL' : expectedCash}, ${expectedCash},
          ${sh.cash}, ${sh.nonCash}, ${sh.debt}, 0, ${sh.count}, ${esc(isOpen ? 'open' : 'closed')}
        );
      `)
    }

    // 3g. Pengeluaran operasional harian & bulanan
    const dailyExps = [
      { d: 0, cat: 'Operasional', amount: 25000, note: 'Es batu kristal 2 karung', drawer: true },
      { d: 0, cat: 'Operasional', amount: 22000, note: 'Isi ulang air galon', drawer: true },
      { d: 1, cat: 'Gas & Dapur', amount: 42000, note: 'Gas LPG 3kg (2 tabung)', drawer: true },
      { d: 3, cat: 'Kemasan', amount: 65000, note: 'Sedotan, tisu & kantong plastik', drawer: false },
      { d: 5, cat: 'Kebersihan', amount: 38000, note: 'Sabun cuci piring & lap microfiber', drawer: true },
      { d: 12, cat: 'Perawatan', amount: 120000, note: 'Servis ringan grinder / kompor', drawer: false },
    ]
    for (let ei = 0; ei < dailyExps.length; ei++) {
      const e = dailyExps[ei]
      const eDate = addDays(today, -e.d)
      stmts.push(`
        INSERT INTO public.expenses (business_id, id, scope, date, category, amount, note, from_drawer, shift_id, created_by, created_at)
        VALUES (
          ${esc(b.id)}, ${esc(`EXP-DAY-${bi + 1}-${ei + 1}`)}, 'daily', ${esc(eDate)},
          ${esc(e.cat)}, ${e.amount}, ${esc(e.note)}, ${esc(e.drawer)},
          ${e.drawer && shiftByDay.has(eDate) ? esc(shiftByDay.get(eDate).id) : 'NULL'},
          ${esc(e.drawer ? cashiers[1].name : owner.name)},
          ${esc(`${eDate}T13:00:00+07:00`)}::timestamptz
        );
      `)
      summary.expenses++
    }

    const monthlyExps = [
      { m: thisMonth, cat: 'Sewa Tempat', amount: 2500000, note: 'Sewa ruko bulanan' },
      { m: thisMonth, cat: 'Listrik & Air', amount: 680000, note: 'Token listrik PLN & PDAM' },
      { m: thisMonth, cat: 'Internet', amount: 350000, note: 'WiFi bisnis bulanan' },
      { m: prevMonth, cat: 'Sewa Tempat', amount: 2500000, note: 'Sewa ruko bulanan' },
      { m: prevMonth, cat: 'Listrik & Air', amount: 640000, note: 'Token listrik PLN & PDAM' },
      { m: prevMonth, cat: 'Internet', amount: 350000, note: 'WiFi bisnis bulanan' },
    ]
    for (let mi = 0; mi < monthlyExps.length; mi++) {
      const e = monthlyExps[mi]
      stmts.push(`
        INSERT INTO public.expenses (business_id, id, scope, date, category, amount, note, from_drawer, created_by, created_at)
        VALUES (
          ${esc(b.id)}, ${esc(`EXP-MON-${bi + 1}-${mi + 1}`)}, 'monthly', ${esc(e.m)},
          ${esc(e.cat)}, ${e.amount}, ${esc(e.note)}, FALSE, ${esc(owner.name)},
          ${esc(`${e.m}-01T09:00:00+07:00`)}::timestamptz
        );
      `)
      summary.expenses++
    }

    // 3h. Pegawai + Pembayaran Gaji (+ pengeluaran gaji terkait dengan guard session config)
    const empTemplates = employeesForBranch(b.name)
    const activeEmps = []
    for (let epi = 0; epi < empTemplates.length; epi++) {
      const emp = empTemplates[epi]
      const empId = uuid()
      const linkedCashierId = epi === 0 ? cashiers[3].id : epi === 1 ? cashiers[1].id : epi === 2 ? cashiers[2].id : null
      if (emp.active) activeEmps.push({ id: empId, ...emp })
      summary.employees++

      stmts.push(`
        INSERT INTO public.employees (id, business_id, name, job_title, base_salary, pay_cycle, is_active, cashier_id, note)
        VALUES (${esc(empId)}, ${esc(b.id)}, ${esc(emp.name)}, ${esc(emp.job)}, ${emp.salary}, ${esc(emp.cycle)}, ${esc(emp.active)}, ${esc(linkedCashierId)}, ${esc(emp.active ? 'Pegawai aktif cabang' : 'Sudah tidak bekerja')});
      `)
    }

    stmts.push(`SELECT set_config('kasirku.payroll_write', 'on', true);`)
    for (let epi = 0; epi < activeEmps.length; epi++) {
      const emp = activeEmps[epi]
      // Bulan lalu: semua sudah dibayar
      const payPrevId = uuid()
      const paidPrevDate = `${prevMonth}-28`
      const prevReq = { employee: emp.id, period: prevMonth, amount: emp.salary, paid_date: paidPrevDate, note: 'Gaji penuh bulan lalu' }
      stmts.push(`
        INSERT INTO public.salary_payments (id, business_id, employee_id, employee_name, period, amount, paid_date, note, created_by, request)
        VALUES (${esc(payPrevId)}, ${esc(b.id)}, ${esc(emp.id)}, ${esc(emp.name)}, ${esc(prevMonth)}, ${emp.salary}, ${esc(paidPrevDate)}::date, 'Gaji penuh bulan lalu', ${esc(owner.name)}, ${jsonb(prevReq)});
      `)
      stmts.push(`
        INSERT INTO public.expenses (business_id, id, scope, date, category, amount, note, from_drawer, created_by, created_at, salary_payment_id)
        VALUES (${esc(b.id)}, ${esc(`EXP-SALARY-${payPrevId}`)}, 'monthly', ${esc(prevMonth)}, 'Gaji Karyawan', ${emp.salary}, ${esc(`Gaji ${emp.name} · Gaji penuh bulan lalu`)}, FALSE, ${esc(owner.name)}, ${esc(`${paidPrevDate}T16:00:00+07:00`)}::timestamptz, ${esc(payPrevId)});
      `)
      summary.salaryPayments++
      summary.expenses++

      // Bulan ini: 2 pertama sudah dibayar, sisanya belum (agar mudah tes tombol bayar gaji)
      if (epi < 2) {
        const payCurId = uuid()
        const curReq = { employee: emp.id, period: thisMonth, amount: emp.salary, paid_date: today, note: 'Transfer rekening BCA' }
        stmts.push(`
          INSERT INTO public.salary_payments (id, business_id, employee_id, employee_name, period, amount, paid_date, note, created_by, request)
          VALUES (${esc(payCurId)}, ${esc(b.id)}, ${esc(emp.id)}, ${esc(emp.name)}, ${esc(thisMonth)}, ${emp.salary}, ${esc(today)}::date, 'Transfer rekening BCA', ${esc(owner.name)}, ${jsonb(curReq)});
        `)
        stmts.push(`
          INSERT INTO public.expenses (business_id, id, scope, date, category, amount, note, from_drawer, created_by, created_at, salary_payment_id)
          VALUES (${esc(b.id)}, ${esc(`EXP-SALARY-${payCurId}`)}, 'monthly', ${esc(thisMonth)}, 'Gaji Karyawan', ${emp.salary}, ${esc(`Gaji ${emp.name} · Transfer rekening BCA`)}, FALSE, ${esc(owner.name)}, ${esc(`${today}T10:00:00+07:00`)}::timestamptz, ${esc(payCurId)});
        `)
        summary.salaryPayments++
        summary.expenses++
      }
    }
    stmts.push(`SELECT set_config('kasirku.payroll_write', 'off', true);`)

    // 3i. Jadwal Shift (Pagi, Siang, Malam) + Penugasan minggu ini & minggu depan
    const shiftDefs = [
      { id: uuid(), name: 'Pagi (07:00-15:00)', order: 0 },
      { id: uuid(), name: 'Siang (12:00-20:00)', order: 1 },
      { id: uuid(), name: 'Malam (15:00-23:00)', order: 2 },
    ]
    for (const sd of shiftDefs) {
      stmts.push(`
        INSERT INTO public.schedule_shifts (id, business_id, name, sort_order, is_active)
        VALUES (${esc(sd.id)}, ${esc(b.id)}, ${esc(sd.name)}, ${sd.order}, TRUE);
      `)
    }
    // Minggu ini (7 hari) + Minggu depan (5 hari)
    for (let dayOffset = 0; dayOffset < 12; dayOffset++) {
      const workDate = dayOffset < 7 ? addDays(weekStart, dayOffset) : addDays(nextWeekStart, dayOffset - 7)
      const pagiEmp = activeEmps[dayOffset % activeEmps.length]
      const siangEmp = activeEmps[(dayOffset + 1) % activeEmps.length]
      const malamEmp = activeEmps[(dayOffset + 2) % activeEmps.length]
      const isSwapped = dayOffset === 2
      const pairs = [
        { shift: shiftDefs[0], emp: pagiEmp, orig: null, reason: null },
        { shift: shiftDefs[1], emp: siangEmp, orig: isSwapped ? activeEmps[3].id : null, reason: isSwapped ? 'Tukar shift izin keluarga' : null },
        { shift: shiftDefs[2], emp: malamEmp, orig: null, reason: null },
      ]
      for (const p of pairs) {
        stmts.push(`
          INSERT INTO public.schedule_assignments (business_id, work_date, shift_id, employee_id, original_employee_id, change_reason)
          VALUES (${esc(b.id)}, ${esc(workDate)}::date, ${esc(p.shift.id)}, ${esc(p.emp.id)}, ${esc(p.orig)}, ${esc(p.reason)});
        `)
        summary.scheduleAssignments++
      }
    }

    // 3j. Modal & Balik Modal + Tutup Buku + Ringkasan Data Lama
    const initDate = `${threeMonthsAgo}-01`
    const addCapDate = `${twoMonthsAgo}-15`
    stmts.push(`
      INSERT INTO public.capital_entries (business_id, date, kind, amount, note) VALUES
        (${esc(b.id)}, ${esc(initDate)}::date, 'initial', ${bi % 2 === 0 ? 45000000 : 25000000}, 'Modal awal peralatan, renovasi & bahan awal'),
        (${esc(b.id)}, ${esc(addCapDate)}::date, 'additional', ${bi % 2 === 0 ? 8500000 : 5000000}, 'Tambahan modal upgrade mesin & stok');
    `)
    stmts.push(`
      INSERT INTO public.book_period_rules (business_id, start_day, effective_from)
      VALUES (${esc(b.id)}, 1, ${esc(initDate)}::date);
    `)
    stmts.push(`
      INSERT INTO public.manual_summaries (business_id, period, date, sales, expenses, overpay, note) VALUES
        (${esc(b.id)}, 'month', ${esc(threeMonthsAgo)}, ${bi % 2 === 0 ? 28500000 : 19200000}, ${bi % 2 === 0 ? 17400000 : 11800000}, 45000, 'Rekap historis sebelum pakai POS penuh'),
        (${esc(b.id)}, 'month', ${esc(twoMonthsAgo)}, ${bi % 2 === 0 ? 32400000 : 21500000}, ${bi % 2 === 0 ? 18900000 : 12600000}, 62000, 'Rekap bulanan tutup buku');
    `)

    // 3k. Sync events (sehat + 1 riwayat warning lama)
    const syncSamples = [
      { mins: 8, dir: 'push', status: 200, ok: true, dur: 185, tx: 3, exp: 1, err: null },
      { mins: 12, dir: 'pull', status: 200, ok: true, dur: 112, tx: 0, exp: 0, err: null },
      { mins: 65, dir: 'push', status: 200, ok: true, dur: 210, tx: 4, exp: 0, err: null },
      { mins: 180, dir: 'push', status: 200, ok: true, dur: 195, tx: 2, exp: 1, err: null },
      { mins: 420, dir: 'push', status: bi === 0 ? 503 : 200, ok: bi !== 0, dur: 480, tx: 0, exp: 0, err: bi === 0 ? 'Timeout jaringan sementara' : null },
      { mins: 720, dir: 'pull', status: 200, ok: true, dur: 130, tx: 0, exp: 0, err: null },
    ]
    for (const ev of syncSamples) {
      stmts.push(`
        INSERT INTO public.sync_events (
          business_id, created_at, direction, http_status, error,
          device_code, duration_ms, tx_count, expense_count, pending_tx, pending_expenses
        ) VALUES (
          ${esc(b.id)}, now() - interval '${ev.mins} minutes', ${esc(ev.dir)}, ${ev.status}, ${esc(ev.err)},
          ${esc(deviceCode)}, ${ev.dur}, ${ev.tx}, ${ev.exp}, 0, 0
        );
      `)
    }
  }

  stmts.push('COMMIT;')

  await runQuery(config, stmts.join('\n'))

  console.log('\n✅ Seeder DEV selesai!')
  console.log(JSON.stringify(summary, null, 2))
  console.log('PIN POS default per cabang -> Owner: 1234 | Kasir 1: 1111 | Kasir 2: 1122 | Supervisor POS: 2222')
}

main().catch((err) => {
  console.error('❌ Seeder gagal:', err.message)
  process.exit(1)
})
