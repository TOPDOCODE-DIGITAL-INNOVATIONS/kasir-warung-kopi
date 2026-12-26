import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/utils/supabase/admin'
import { financialChange, sameExpense, validateExpense } from '@/app/dashboard/expenses/edit-domain'
import { readOwnerBilling } from '@/lib/billing/owner-billing'
import { monitorSync, type SyncLog } from '@/lib/sync-monitor'
import { parseDeviceHealth } from '@/lib/sync-health'
import { computeAccess, toDeviceAccess, type DeviceAccess } from '../../../../../shared/billing-access'
import { isSalaryExpense } from '../../../../../shared/expense-categories'
import { expenseNoteSuggestions, isExpenseQuantity, type ExpensePurchaseCatalog } from '../../../../../shared/expense-products'

// Sama dengan region database Supabase (Sydney); lihat src/app/layout.tsx.
export const preferredRegion = 'syd1'

/**
 * Endpoint sinkronisasi dua arah dengan aplikasi kasir (app-kasir).
 *
 * POST: kasir mengirim transaksi, pengeluaran, shift, dan (jika berubah) data master
 *       (menu, kategori, kasir, pengaturan toko). Lihat app-kasir/src/lib/storage.ts -> doCloudSync().
 * GET:  kasir menarik data dari perangkat lain sejak cursor terakhir. Lihat pullFromCloud().
 *
 * Auth: header `Authorization: Bearer <sync_token>` atau `x-api-key: <sync_token>`,
 * token diambil dari halaman Cabang Usaha di dashboard.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key',
  'Access-Control-Max-Age': '86400',
}

const MAX_ROWS = 5000
/** Baris per jenis data per halaman GET. Harus lebih besar dari batch kirim kasir (200 transaksi / 500 pengeluaran). */
const PULL_PAGE = 1000
/** Tarikan pertama di perangkat baru: transaksi sekian hari terakhir (+ semua bon yang belum lunas). */
const INITIAL_TX_DAYS = 31
const INITIAL_EXPENSE_DAYS = 62
const INITIAL_SHIFT_DAYS = 14
const PURCHASE_BATCH_SIZE = 100
const OFFLINE_PRODUCT_LIMIT = 30

type Row = Record<string, unknown>

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS })
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
const optNum = (v: unknown) => (v === undefined || v === null || v === '' ? null : num(v))
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
const ts = (v: unknown) => {
  if (typeof v !== 'string' || !v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
const list = (v: unknown): Row[] =>
  Array.isArray(v) ? v.filter((x): x is Row => !!x && typeof x === 'object' && typeof (x as Row).id === 'string') : []
/** Buang properti bernilai null agar bentuk objek sama dengan data asli di kasir. */
const compact = (o: Row): Row => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined))

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

type Business = { id: string; name?: string | null; owner_id: string; pos_config: Row | null; pos_config_updated_at: string | null }

async function authenticate(
  request: Request
): Promise<{ supabase: SupabaseClient; business: Business } | { error: NextResponse }> {
  const token =
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
    request.headers.get('x-api-key')?.trim()
  if (!token) return { error: json({ success: false, error: 'Token sync tidak ada' }, 401) }

  let supabase: SupabaseClient
  try {
    supabase = createAdminClient(token)
  } catch (e) {
    console.error(e)
    return { error: json({ success: false, error: 'Server belum dikonfigurasi (env Supabase)' }, 500) }
  }

  const { data: business, error } = await supabase
    .from('businesses')
    .select('id, name, owner_id, pos_config, pos_config_updated_at')
    .eq('sync_token', token)
    .maybeSingle()
  if (error) {
    console.error('sync: lookup business', error)
    return { error: json({ success: false, error: 'Gagal memeriksa token' }, 500) }
  }
  if (!business) return { error: json({ success: false, error: 'Token sync tidak valid' }, 401) }
  return { supabase, business: business as Business }
}

/**
 * Status langganan untuk perangkat kasir. Kegagalan baca billing -> null (kasir tidak dibatasi).
 * Transaksi yang dikirim kasir SELALU diterima agar data offline tidak hilang; pembatasan
 * hanya mencegah transaksi baru dibuat di perangkat.
 */
async function deviceAccess(ownerId: string): Promise<DeviceAccess | null> {
  const billing = await readOwnerBilling(ownerId)
  return billing ? toDeviceAccess(computeAccess(billing)) : null
}

async function purchaseFormOptions(supabase: SupabaseClient, business: Business) {
  const suppliers: NonNullable<ExpensePurchaseCatalog['suppliers']> = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('suppliers').select('id,name')
      .eq('owner_id', business.owner_id).eq('is_active', true).order('name').order('id').range(offset, offset + 499)
    if (error) throw error
    suppliers.push(...data)
    if (data.length < 500) break
  }
  const { data, error } = await supabase.from('expenses').select('id,category,note,salary_payment_id')
    .eq('business_id', business.id).is('product_id', null).is('salary_payment_id', null).not('note', 'is', null)
    .order('created_at', { ascending: false, nullsFirst: false }).order('id').limit(300)
  if (error) throw error
  return { suppliers, notes: expenseNoteSuggestions(data.filter(expense => !isSalaryExpense(expense)).map(expense => expense.note), '', 100) }
}

async function expensePurchaseCatalog(supabase: SupabaseClient, business: Business, term: string, limit: number): Promise<ExpensePurchaseCatalog> {
  const businessId = business.id
  let query = supabase.from('products').select('inventory_id,name,stock,base_unit:units!products_base_unit_id_fkey(code)')
    .eq('business_id', businessId).eq('is_active', true).eq('can_buy', true)
    .order('name').order('inventory_id').limit(limit)
  if (term) query = query.ilike('name', `%${term.replace(/[\\%_]/g, '\\$&')}%`)
  const [{ data: products, error }, options] = await Promise.all([
    query,
    term ? undefined : purchaseFormOptions(supabase, business),
  ])
  if (error) throw error
  if (!products.length) return { businessId, products: [], ...options }
  const unitsByProduct = new Map<string, ExpensePurchaseCatalog['products'][number]['units']>()
  for (let offset = 0; ; offset += 500) {
    const { data: units, error } = await supabase.from('item_units').select('id,product_id,label,factor_to_base')
      .in('product_id', products.map(product => product.inventory_id)).eq('is_active', true).order('id').range(offset, offset + 499)
    if (error) throw error
    for (const unit of units) {
      const options = unitsByProduct.get(unit.product_id) ?? []
      options.push({ id: unit.id, label: unit.label, factor: Number(unit.factor_to_base) })
      unitsByProduct.set(unit.product_id, options)
    }
    if (units.length < 500) break
  }
  return { businessId, ...options, products: products.map(product => ({
    id: product.inventory_id, name: product.name, stock: Number(product.stock),
    unitCode: (product.base_unit as unknown as { code?: string } | null)?.code ?? 'pcs',
    units: unitsByProduct.get(product.inventory_id) ?? [],
  })) }
}

/** Data master yang dibagi ke semua perangkat kasir dalam satu cabang. */
function parseConfig(v: unknown): Row | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Row
  if (!Array.isArray(c.products) || !Array.isArray(c.categories) || !Array.isArray(c.cashiers)) return null
  if (c.cashiers.length === 0) return null
  if (!c.settings || typeof c.settings !== 'object') return null
  return { products: c.products, categories: c.categories, cashiers: c.cashiers, settings: c.settings }
}

/** An old device must not reintroduce an archived item or a buy-only ingredient. */
async function reconcileProductConfig(supabase: SupabaseClient, businessId: string, config: Row): Promise<Row> {
  const incoming = list(config.products)
  const existing = new Map<string, Row>()
  for (let start = 0; start < incoming.length; start += 500) {
    const { data, error } = await supabase.from('products')
      .select('id,name,price,cost_price,cost_verified_at,stock,category_id,description,is_available,is_active,can_sell,pos_sync_enabled,image_url')
      .eq('business_id', businessId).in('id', incoming.slice(start, start + 500).map(p => String(p.id)))
    if (error) throw error
    for (const p of data ?? []) existing.set(String(p.id), p)
  }
  const products = new Map<string, Row>()
  for (const incomingProduct of incoming) {
    const p = { ...incomingProduct }
    delete p._inventory
    const stored = existing.get(String(p.id))
    if (stored && (!stored.is_active || !stored.can_sell)) continue
    // Admin owns the photo; stale POS configs cannot restore a removed/replaced image.
    if (stored) {
      p.stock = num(stored.stock)
      if (typeof stored.image_url === 'string' && stored.image_url) p.imageUrl = stored.image_url
      else delete p.imageUrl
      // An HPP edited on the cashier device has not been checked by the Owner.
      if (optNum(p.costPrice) !== (stored.cost_price === null ? null : num(stored.cost_price))) p.costVerified = false
    } else p.costVerified = false
    products.set(String(p.id), stored?.pos_sync_enabled === false ? {
      ...p, name: stored.name, price: num(stored.price), costPrice: stored.cost_price === null ? undefined : num(stored.cost_price), costVerified: typeof stored.cost_verified_at === 'string',
      stock: num(stored.stock), categoryId: stored.category_id || 'uncategorized',
      description: stored.description || '', isAvailable: stored.is_available !== false,
    } : p)
  }
  return { ...config, products: [...products.values()] }
}

/** Perbarui master products dari POS tanpa menghapus bahan atau relasi inventory. */
async function mirrorProducts(supabase: SupabaseClient, businessId: string, products: Row[], now: string) {
  // Never replace raw on an existing row: the first admin stock event could be
  // written after this lookup. Omitting the column also protects that race.
  // Latest POS options remain in businesses.pos_config; raw retains its snapshot
  // and the append-only admin inventory journal without a per-product query.
  const existingIds = new Set<string>()
  for (let start = 0; start < products.length; start += 500) {
    const ids = products.slice(start, start + 500).map(p => String(p.id))
    const { data, error } = await supabase.from('products')
      .select('id').eq('business_id', businessId).in('id', ids)
    if (error) throw error
    for (const row of data ?? []) existingIds.add(String(row.id))
  }
  const rows = products.map((p) => {
    // Gambar (bisa berupa data URL besar) tidak ikut disimpan.
    const raw = { ...p }
    delete raw.imageUrl
    delete raw._inventory
    return {
      business_id: businessId,
      id: p.id,
      name: str(p.name) ?? '(tanpa nama)',
      category_id: str(p.categoryId),
      price: num(p.price),
      cost_price: optNum(p.costPrice),
      stock: num(p.stock),
      is_available: p.isAvailable !== false,
      raw,
      synced_at: now,
    }
  })
  const ordinary = rows.filter(row => !existingIds.has(String(row.id)))
  const protectedRows = rows.filter(row => existingIds.has(String(row.id))).map(row => {
    const { raw: ignored, ...fields } = row
    void ignored
    return fields
  })
  for (const batch of [ordinary, protectedRows]) {
    if (!batch.length) continue
    const { error } = await supabase.from('products').upsert(batch, { onConflict: 'business_id,id' })
    if (error) throw error
  }
  const { error: delError } = await supabase
    .from('products')
    .update({ is_available: false })
    .eq('business_id', businessId)
    .eq('pos_managed', true)
    .eq('pos_sync_enabled', true)
    .lt('synced_at', now)
  if (delError) throw delError
}

async function fetchSaleStocks(supabase: SupabaseClient, businessId: string) {
  const stocks: { id: string; stock: number }[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('products').select('id,stock')
      .eq('business_id', businessId).eq('can_sell', true).eq('is_active', true)
      .order('id').range(offset, offset + 499)
    if (error) throw error
    stocks.push(...data.map(row => ({ id: String(row.id), stock: Number(row.stock) })))
    if (data.length < 500) return stocks
  }
}

/**
 * Draf pesanan (open bill / bayar nanti). Versi yang lebih baru (updatedAt) yang menang.
 * Gagal di sini (mis. tabel draft_orders belum dibuat) tidak menggagalkan sync transaksi;
 * kasir cukup mengirim ulang drafnya nanti.
 */
async function syncDrafts(
  supabase: SupabaseClient,
  businessId: string,
  drafts: Row[],
  deletedIds: string[],
  deviceCode: string | null,
  now: string
): Promise<boolean> {
  try {
    const deleted = new Set(deletedIds)
    const incoming = drafts.filter((d) => !deleted.has(d.id as string))
    if (incoming.length) {
      const { data: existing, error: readError } = await supabase
        .from('draft_orders')
        .select('id, updated_at')
        .eq('business_id', businessId)
        .in('id', incoming.map((d) => d.id as string))
      if (readError) throw readError
      const current = new Map((existing ?? []).map((r) => [r.id as string, ts(r.updated_at)]))
      const rows = incoming
        .map((d) => {
          const raw = { ...d }
          delete raw.isSynced
          delete raw.syncedAt
          return {
            business_id: businessId,
            id: d.id,
            label: str(d.label),
            updated_at: ts(d.updatedAt) ?? now,
            device_code: str(d.deviceCode) ?? deviceCode,
            raw,
            synced_at: now,
          }
        })
        .filter((r) => {
          const cur = current.get(r.id as string)
          return !cur || r.updated_at >= cur
        })
      if (rows.length) {
        const { error } = await supabase.from('draft_orders').upsert(rows, { onConflict: 'business_id,id' })
        if (error) throw error
      }
    }
    if (deletedIds.length) {
      const { error } = await supabase
        .from('draft_orders')
        .delete()
        .eq('business_id', businessId)
        .in('id', deletedIds)
      if (error) throw error
      const { error: tombError } = await supabase.from('deleted_records').upsert(
        deletedIds.map((id) => ({ business_id: businessId, kind: 'draft', id, deleted_at: now })),
        { onConflict: 'business_id,kind,id' }
      )
      if (tombError) throw tombError
    }
    return true
  } catch (e) {
    console.error('sync: drafts', e)
    return false
  }
}

/**
 * Upsert yang tetap jalan walau database belum dimigrasi: jika PostgREST menolak karena kolom
 * belum ada (PGRST204), kolom kompatibilitas itu dibuang lalu dicoba lagi.
 * Riwayat koreksi wajib disimpan: edit_history yang belum dimigrasi harus gagal
 * agar kasir tidak menandai koreksi sebagai tersinkron padahal auditnya hilang.
 */
async function upsertTolerant(supabase: SupabaseClient, table: string, rows: Row[]) {
  let current = rows
  const dropped: string[] = []
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await supabase.from(table).upsert(current, { onConflict: 'business_id,id' })
    if (!error) {
      if (dropped.length) {
        console.warn(`sync: kolom ${dropped.join(', ')} belum ada di tabel ${table}; jalankan supabase/schema.sql terbaru`)
      }
      return
    }
    const missing = error.code === 'PGRST204' ? /'([^']+)' column/.exec(error.message)?.[1] : undefined
    if (missing === 'pos_stock_applied' && table === 'transactions') {
      // An older database lacks the trigger that protects revisions from stale receipts.
      const restored = current.map(({ pos_stock_applied: ignored, ...row }) => {
        void ignored
        return row
      })
      const unedited = restored.filter(row => row.edit_history == null).map(({ edit_history: ignored, ...row }) => {
        void ignored
        return row
      })
      const corrected = restored.filter(row => row.edit_history != null)
      if (unedited.length) await upsertTolerant(supabase, table, unedited)
      if (corrected.length) await upsertTolerant(supabase, table, corrected)
      return
    }
    if (missing === 'edit_history' && current.some(row => row.edit_history != null)) {
      throw new Error('Riwayat koreksi belum dapat disimpan. Jalankan migration database terbaru sebelum mengulangi sync.')
    }
    if (!missing || dropped.includes(missing)) throw error
    dropped.push(missing)
    current = current.map((r) => {
      const copy = { ...r }
      delete copy[missing]
      return copy
    })
  }
  throw new Error(`Gagal menyimpan ke ${table}: terlalu banyak kolom yang belum dimigrasi`)
}

// ---------------------------------------------------------------------
// POST: kasir -> server
// ---------------------------------------------------------------------

function crashResponse() {
  return json({ success: false, error: 'Internal error' }, 500)
}

export const POST = monitorSync('push', handlePush, crashResponse)
export const GET = monitorSync('pull', handlePull, crashResponse)

async function handlePush(request: Request, log: SyncLog) {
  const auth = await authenticate(request)
  if ('error' in auth) return auth.error
  const { supabase, business } = auth
  log.supabase = supabase
  log.businessId = business.id
  const accessPromise = deviceAccess(business.owner_id)

  let body: Row
  try {
    body = await request.json()
  } catch {
    return json({ success: false, error: 'Body harus JSON' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ success: false, error: 'Body harus objek JSON' }, 400)

  const businessId = business.id
  const deviceCode = str(body.deviceCode)
  const now = new Date().toISOString()
  log.deviceCode = deviceCode
  log.health = parseDeviceHealth(body.health)

  const transactions = list(body.transactions)
  log.txCount = transactions.length
  const stockEdits = Array.isArray(body.stockEdits) ? body.stockEdits : []
  const expenses = list(body.expenses)
  const productExpenses = list(body.productExpenses)
  log.expenseCount = expenses.length + productExpenses.length
  if (productExpenses.length > PURCHASE_BATCH_SIZE) {
    return json({ success: false, error: 'Maksimal 100 item pembelian per pengiriman.' }, 413)
  }
  const knownDeletedExpenses = new Set<string>()
  const legacyProducts = list(body.products)
  const shifts = list(body.shifts)
  if (body.shift && typeof body.shift === 'object' && typeof (body.shift as Row).id === 'string') {
    shifts.push(body.shift as Row)
  }
  const deletedExpenseIds = Array.isArray(body.deletedExpenseIds)
    ? body.deletedExpenseIds.filter((x): x is string => typeof x === 'string')
    : []
  const drafts = list(body.drafts)
  const deletedDraftIds = Array.isArray(body.deletedDraftIds)
    ? body.deletedDraftIds.filter((x): x is string => typeof x === 'string')
    : []
  let config = parseConfig(body.config)
  // Data master cabang bersumber dari server. Cabang yang belum punya data hanya boleh diisi
  // perangkat bila Owner menyiapkannya secara eksplisit (configSeed), bukan otomatis dari data
  // lokal perangkat (mencegah menu/karyawan cabang lain atau data contoh masuk ke cabang ini).
  if (config && !business.pos_config && body.configSeed !== true) config = null
  // Jam perangkat bisa lebih cepat; jangan biarkan versi data master melampaui jam server.
  const editedAt = ts(body.configEditedAt)
  const configEditedAt = editedAt && editedAt > now ? now : editedAt

  if (stockEdits.length > 500) {
    return json({ success: false, error: 'Maksimal 500 penyesuaian stok per pengiriman.' }, 413)
  }
  if ([transactions, expenses, legacyProducts, shifts, deletedExpenseIds, drafts, deletedDraftIds].some((a) => a.length > MAX_ROWS)) {
    return json({ success: false, error: `Maksimal ${MAX_ROWS} baris per jenis data` }, 413)
  }

  try {
    if (stockEdits.length) {
      const { error } = await supabase.rpc('record_pos_stock_edits', { p_business: businessId, p_edits: stockEdits })
      if (error) throw error
    }
    if (config) config = await reconcileProductConfig(supabase, businessId, config)
    if (transactions.length) {
      const rows = transactions.map((t) => ({
        business_id: businessId,
        id: t.id,
        created_at: ts(t.timestamp) ?? now,
        device_code: deviceCode,
        shift_id: str(t.shiftId),
        cashier_id: str(t.cashierId),
        cashier_name: str(t.cashierName),
        order_type: str(t.orderType),
        customer_name: str(t.customerName),
        customer_phone: str(t.customerPhone),
        items: Array.isArray(t.items) ? t.items : [],
        subtotal: num(t.subtotal),
        discount_amount: num(t.discountAmount),
        discount_reason: str(t.discountReason),
        tax_amount: num(t.taxAmount),
        grand_total: num(t.grandTotal),
        payment_type: str(t.paymentType),
        payment_detail: str(t.paymentDetail),
        amount_paid: num(t.amountPaid),
        change_amount: num(t.changeAmount),
        overpay_amount: num(t.overpayAmount),
        status: t.status === 'cancelled' ? 'cancelled' : 'completed',
        cancel_reason: str(t.cancelReason),
        cancelled_at: ts(t.cancelledAt),
        cancelled_by: str(t.cancelledBy),
        debt_status: str(t.debtStatus),
        debt_paid_at: ts(t.debtPaidAt),
        debt_paid_method: str(t.debtPaidMethod),
        debt_paid_shift_id: str(t.debtPaidShiftId),
        notes: str(t.notes),
        // Null marks a receipt snapshot without revisions, including a retry from an older device.
        edit_history: Array.isArray(t.editHistory) && t.editHistory.length ? t.editHistory : null,
        pos_stock_applied: null, // The database trigger owns this value.
        synced_at: now,
      }))
      await upsertTolerant(supabase, 'transactions', rows)
    }

    if (expenses.length) {
      const incoming = new Map(expenses.map(e => [String(e.id), e]))
      const existing = new Map<string, Row>()
      for (let from = 0; from < expenses.length; from += 500) {
        const ids = expenses.slice(from, from + 500).map(e => e.id)
        const { data, error } = await supabase.from('expenses').select('*').eq('business_id', businessId).in('id', ids)
        if (error) throw error
        for (const row of data ?? []) existing.set(String(row.id), row)
        const { data: tombstones, error: tombError } = await supabase.from('deleted_records').select('id')
          .eq('business_id', businessId).eq('kind', 'expense').in('id', ids)
        if (tombError) throw tombError
        for (const row of tombstones ?? []) knownDeletedExpenses.add(String(row.id))
      }
      const conflicts: Row[] = []
      for (const e of expenses) {
        if (knownDeletedExpenses.has(String(e.id))) continue
        const previous = existing.get(String(e.id))
        if (!previous && e.quantity != null && !isExpenseQuantity(e.quantity)) {
          return json({ success: false, error: 'Jumlah pengeluaran tidak valid.' }, 400)
        }
        if (!previous || !e.editBase || sameExpense(previous, e)) continue
        const base = e.editBase as Row
        if (!sameExpense(previous, base) || (e.serverVersion && e.serverVersion !== previous.synced_at)) conflicts.push(rowToExpense(previous))
        if (previous.purchase_line_id && financialChange(previous, e)) return json({ success: false, error: 'Pengeluaran terkait pembelian: hanya kategori dan catatan yang dapat diedit.' }, 400)
        if (previous.salary_payment_id && (financialChange(previous, e) || String(previous.category ?? '') !== String(e.category ?? '').trim())) return json({ success: false, error: 'Pengeluaran gaji: hanya catatan yang dapat diedit. Ubah nominal atau periode dari dashboard admin.' }, 400)
        if (previous.from_drawer && (previous.date !== e.date || previous.scope !== e.scope)) return json({ success: false, error: 'Tanggal dan jenis pengeluaran laci tetap mengikuti shift asal.' }, 400)
        try { validateExpense(e) } catch (error) { return json({ success: false, error: error instanceof Error ? error.message : 'Isian pengeluaran tidak valid.' }, 400) }
      }
      if (conflicts.length) return json({ success: false, error: 'Pengeluaran telah berubah. Muat data terbaru sebelum mengedit ulang.', expenseConflicts: conflicts }, 409)
      const rows = expenses.filter(e => !knownDeletedExpenses.has(String(e.id))).map((e) => ({
        business_id: businessId,
        id: e.id,
        scope: e.scope === 'monthly' ? 'monthly' : 'daily',
        date: str(e.date) ?? now.slice(0, 10),
        category: str(e.category),
        amount: num(e.amount),
        note: str(e.note),
        from_drawer: e.fromDrawer === true,
        shift_id: str(e.shiftId),
        created_by: str(e.createdBy),
        created_at: ts(e.createdAt),
        synced_at: now,
      }))
      const fresh = rows.filter(row => !existing.has(String(row.id)))
      if (fresh.length) {
        const hasQuantity = fresh.some(row => isExpenseQuantity(incoming.get(String(row.id))?.quantity))
        const inserts = hasQuantity ? fresh.map(row => ({ ...row, quantity: incoming.get(String(row.id))?.quantity ?? null })) : fresh
        const { error } = await supabase.from('expenses').upsert(inserts, { onConflict: 'business_id,id', ignoreDuplicates: true })
        if (error) throw error
      }
      for (const row of rows) {
        const previous = existing.get(String(row.id)), source = incoming.get(String(row.id))!
        // A retry or an older POS without an explicit edit must not undo an admin correction.
        if (!previous || !source.editBase || sameExpense(previous, source)) continue
        const fields = validateExpense(source)
        const { data, error } = await supabase.from('expenses').update({ ...fields, note: fields.note || null, synced_at: now })
          .eq('business_id', businessId).eq('id', row.id).eq('synced_at', previous.synced_at).select('id')
        if (error) throw error
        if (!data?.length) {
          const { data: latest, error: readError } = await supabase.from('expenses').select('*').eq('business_id', businessId).eq('id', row.id).maybeSingle()
          if (readError) throw readError
          return json({ success: false, error: 'Pengeluaran berubah saat disimpan. Periksa data terbaru.', expenseConflicts: latest ? [rowToExpense(latest)] : [] }, 409)
        }
      }
    }

    if (deletedExpenseIds.length) {
      const { data: linked, error: linkedError } = await supabase.from('expenses').select('id,purchase_line_id,salary_payment_id')
        .eq('business_id', businessId).in('id', deletedExpenseIds)
      if (linkedError) throw linkedError
      if (linked?.some(e => e.purchase_line_id)) return json({ success: false, error: 'Pengeluaran terkait pembelian/stok tidak dapat dihapus dari sini.' }, 400)
      if (linked?.some(e => e.salary_payment_id)) return json({ success: false, error: 'Pengeluaran gaji hanya dapat dibatalkan dari dashboard admin.' }, 400)
      const { error } = await supabase
        .from('expenses')
        .delete()
        .eq('business_id', businessId)
        .in('id', deletedExpenseIds)
      if (error) throw error
      // Catat agar perangkat lain ikut menghapusnya saat menarik data.
      const { error: tombError } = await supabase.from('deleted_records').upsert(
        deletedExpenseIds.map((id) => ({ business_id: businessId, kind: 'expense', id, deleted_at: now })),
        { onConflict: 'business_id,kind,id' }
      )
      if (tombError) throw tombError
    }

    if (shifts.length) {
      const byId = new Map(shifts.map((s) => [s.id as string, s]))
      const rows = [...byId.values()].map((s) => ({
        business_id: businessId,
        id: s.id,
        cashier_id: str(s.cashierId),
        cashier_name: str(s.cashierName),
        start_time: ts(s.startTime),
        end_time: ts(s.endTime),
        starting_cash: num(s.startingCash),
        ending_cash_actual: optNum(s.endingCashActual),
        expected_cash: optNum(s.expectedCash),
        total_sales_cash: num(s.totalSalesCash),
        total_sales_non_cash: num(s.totalSalesNonCash),
        total_sales_debt: num(s.totalSalesDebt),
        expenses_cash: num(s.expensesCash),
        total_transactions: Math.trunc(num(s.totalTransactions)),
        status: str(s.status),
        raw: s,
        synced_at: now,
      }))
      await upsertTolerant(supabase, 'shifts', rows)
    }

    const draftsAccepted =
      drafts.length || deletedDraftIds.length
        ? await syncDrafts(supabase, businessId, drafts, deletedDraftIds, deviceCode, now)
        : true

    // Data master: yang terakhir diubah (berdasarkan waktu edit di perangkat) yang dipakai.
    let configAccepted = false
    let configUpdatedAt = business.pos_config_updated_at
    if (config && configEditedAt) {
      const current = business.pos_config_updated_at ? new Date(business.pos_config_updated_at).toISOString() : null
      if (!current || configEditedAt > current) {
        let update = supabase
          .from('businesses')
          .update({ pos_config: config, pos_config_updated_at: configEditedAt })
          .eq('id', businessId)
        update = business.pos_config_updated_at
          ? update.eq('pos_config_updated_at', business.pos_config_updated_at)
          : update.is('pos_config_updated_at', null)
        const { data: accepted, error } = await update.select('id')
        if (error) throw error
        if (accepted?.length) {
          await mirrorProducts(supabase, businessId, list(config.products), now)
          configAccepted = true
          configUpdatedAt = configEditedAt
        } else {
          // A concurrent admin/device write won. Let the client pull its current version.
          const { data: latest, error: readError } = await supabase.from('businesses')
            .select('pos_config_updated_at').eq('id', businessId).single()
          if (readError) throw readError
          configUpdatedAt = latest.pos_config_updated_at
        }
      }
    } else if (legacyProducts.length && !business.pos_config) {
      // Kasir versi lama (belum kirim data master): pertahankan perilaku lama.
      await mirrorProducts(supabase, businessId, legacyProducts, now)
    }

    let productExpenseResults: unknown = undefined
    if (productExpenses.length) {
      // The verified branch is fixed here. Use service role without a POS header so the inventory write follows the owner stock rules.
      const result = await createAdminClient().rpc('record_pos_expense_purchases', { p_business: businessId, p_expenses: productExpenses })
      if (result.error) {
        console.error('sync: product expenses', result.error.code)
        productExpenseResults = productExpenses.map(e => ({ id: e.id, error: 'Pembelian belum tersinkron. Coba lagi setelah server siap.' }))
      } else {
        productExpenseResults = result.data
      }
    }

    await supabase
      .from('businesses')
      .update({ last_synced_at: now, last_device_code: deviceCode })
      .eq('id', businessId)

    return json({
      success: true,
      data: {
        transactions: transactions.length,
        ...(stockEdits.length && { stockEditsAccepted: true }),
        expenses: expenses.length,
        productExpenseResults,
        deletedExpenseIds: [...knownDeletedExpenses],
        deletedExpenses: deletedExpenseIds.length,
        shifts: shifts.length,
        draftsAccepted,
        configAccepted,
        configUpdatedAt: configUpdatedAt ? new Date(configUpdatedAt).toISOString() : null,
      },
      access: await accessPromise,
      branch: { id: business.id, name: business.name ?? null },
    })
  } catch (error) {
    console.error('sync error', error)
    const message =
      error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Internal error'
    return json({ success: false, error: message }, 500)
  }
}

// ---------------------------------------------------------------------
// GET: server -> kasir
// ---------------------------------------------------------------------

function rowToTransaction(r: Row): Row {
  return compact({
    id: r.id,
    timestamp: ts(r.created_at),
    cashierId: r.cashier_id ?? '',
    cashierName: r.cashier_name ?? '',
    orderType: r.order_type ?? 'Dine In',
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    items: Array.isArray(r.items) ? r.items : [],
    subtotal: num(r.subtotal),
    discountAmount: num(r.discount_amount),
    discountReason: r.discount_reason,
    taxAmount: num(r.tax_amount),
    grandTotal: num(r.grand_total),
    paymentType: r.payment_type ?? 'tunai',
    paymentDetail: r.payment_detail,
    amountPaid: num(r.amount_paid),
    changeAmount: num(r.change_amount),
    overpayAmount: num(r.overpay_amount) || null,
    status: r.status === 'cancelled' ? 'cancelled' : 'completed',
    shiftId: r.shift_id,
    cancelReason: r.cancel_reason,
    cancelledAt: ts(r.cancelled_at),
    cancelledBy: r.cancelled_by,
    debtStatus: r.debt_status,
    debtPaidAt: ts(r.debt_paid_at),
    debtPaidMethod: r.debt_paid_method,
    debtPaidShiftId: r.debt_paid_shift_id,
    notes: r.notes,
    editHistory: Array.isArray(r.edit_history) && r.edit_history.length ? r.edit_history : null,
    deviceCode: r.device_code,
  })
}

function rowToExpense(r: Row): Row {
  return compact({
    id: r.id,
    businessId: r.business_id,
    scope: r.scope === 'monthly' ? 'monthly' : 'daily',
    date: r.date,
    category: r.category ?? '',
    amount: num(r.amount),
    note: r.note,
    fromDrawer: r.from_drawer === true,
    shiftId: r.shift_id,
    createdBy: r.created_by ?? '',
    createdAt: ts(r.created_at) ?? ts(r.synced_at),
    serverVersion: r.synced_at,
    purchaseLineId: r.purchase_line_id,
    salaryPaymentId: r.salary_payment_id,
    productName: r.product_name,
    quantity: r.quantity == null ? undefined : num(r.quantity),
    unitLabel: r.unit_label,
    supplierName: r.supplier_name,
    entryGroupId: r.entry_group_id,
  })
}

type Page = { rows: Row[]; next: string | null; more: boolean }

/** Jadwal staff (read-only untuk kasir): jendela tanggal tetap, selalu dikirim utuh. */
const SCHEDULE_PAST_DAYS = 8
const SCHEDULE_FUTURE_DAYS = 62
async function fetchSchedule(supabase: SupabaseClient, businessId: string) {
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
  const from = day(-SCHEDULE_PAST_DAYS), to = day(SCHEDULE_FUTURE_DAYS)
  const [shifts, entries, employees] = await Promise.all([
    supabase.from('schedule_shifts').select('id,name,sort_order').eq('business_id', businessId).eq('is_active', true).order('sort_order').limit(100),
    supabase.from('schedule_assignments').select('id,work_date,shift_id,employee_id,original_employee_id')
      .eq('business_id', businessId).gte('work_date', from).lte('work_date', to).order('work_date').limit(5000),
    supabase.from('employees').select('id,name').eq('business_id', businessId).limit(1000),
  ])
  if (shifts.error || entries.error || employees.error) throw shifts.error ?? entries.error ?? employees.error
  const names = new Map((employees.data ?? []).map((e: Row) => [String(e.id), String(e.name)]))
  return {
    from, to,
    shifts: (shifts.data ?? []).map((s: Row) => ({ id: String(s.id), name: String(s.name) })),
    entries: (entries.data ?? []).filter((a: Row) => names.has(String(a.employee_id))).map((a: Row) => ({
      id: String(a.id), date: String(a.work_date), shiftId: String(a.shift_id), employee: names.get(String(a.employee_id)) as string,
      replacedFrom: a.original_employee_id ? names.get(String(a.original_employee_id)) ?? null : null,
    })),
  }
}

/** Ambil satu halaman baris yang synced_at >= cursor, urut naik. */
async function fetchPage(
  supabase: SupabaseClient,
  table: string,
  businessId: string,
  cursor: string | null,
  timeCol: string,
  extra?: (q: any) => any // eslint-disable-line @typescript-eslint/no-explicit-any
): Promise<Page> {
  let q = supabase.from(table).select('*').eq('business_id', businessId)
  if (cursor) q = q.gte(timeCol, cursor)
  if (extra) q = extra(q)
  const { data, error } = await q.order(timeCol, { ascending: true }).limit(PULL_PAGE)
  if (error) throw error
  const rows = (data ?? []) as Row[]
  const last = rows.length ? ts(rows[rows.length - 1][timeCol]) : null
  return { rows, next: last ?? cursor, more: rows.length === PULL_PAGE }
}

/**
 * Query string:
 *   tx, exp, shift, del  = cursor per jenis data (ISO). Kosong = tarikan pertama.
 *   init=1               = masih tarikan pertama (bisa beberapa halaman): batasi ke data terbaru.
 *   config               = versi data master yang sudah ada di perangkat.
 */
async function handlePull(request: Request, log: SyncLog) {
  const params = new URL(request.url).searchParams
  // Pencarian katalog dipanggil per ketikan; bukan sinkronisasi data.
  log.skip = params.has('expenseSearch')
  const auth = await authenticate(request)
  if ('error' in auth) return auth.error
  const { supabase, business } = auth
  const businessId = business.id
  log.supabase = supabase
  log.businessId = businessId
  log.deviceCode = str(params.get('device'))
  const accessPromise = params.has('expenseSearch') ? null : deviceAccess(business.owner_id)
  if (params.has('expenseSearch')) {
    const term = params.get('expenseSearch')?.trim() ?? ''
    if (term.length > 150) return json({ success: false, error: 'Pencarian maksimal 150 karakter.' }, 400)
    try {
      const catalog = await expensePurchaseCatalog(supabase, business, term, term ? 20 : OFFLINE_PRODUCT_LIMIT)
      return json({ success: true, expenseCatalog: catalog })
    } catch {
      return json({ success: false, error: 'Katalog pembelian belum berhasil dimuat.' }, 503)
    }
  }
  const cur = (k: string) => ts(params.get(k))
  const serverTime = new Date().toISOString()
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString()

  try {
    const txCursor = cur('tx')
    const expCursor = cur('exp')
    const shiftCursor = cur('shift')
    const delCursor = cur('del')
    const draftCursor = cur('draft')
    const init = params.get('init') === '1' || !txCursor

    const [tx, exp, shift, del, draft, expenseCatalog, saleStocks, schedule] = await Promise.all([
      fetchPage(supabase, 'transactions', businessId, txCursor, 'synced_at', (q) =>
        init
          ? q.or(`created_at.gte."${daysAgo(INITIAL_TX_DAYS)}",and(payment_type.eq.hutang,debt_status.eq.unpaid)`)
          : q
      ),
      fetchPage(supabase, 'expenses', businessId, expCursor, 'synced_at', (q) => {
        const nonSalary = q.is('salary_payment_id', null)
        return !init ? nonSalary : nonSalary.gte('date', daysAgo(INITIAL_EXPENSE_DAYS).slice(0, 7))
      }),
      fetchPage(supabase, 'shifts', businessId, shiftCursor, 'synced_at', (q) =>
        !init ? q : q.gte('start_time', daysAgo(INITIAL_SHIFT_DAYS))
      ),
      // Perangkat baru tidak perlu riwayat hapus lama: mulai dari sekarang.
      delCursor
        ? fetchPage(supabase, 'deleted_records', businessId, delCursor, 'deleted_at')
        : Promise.resolve<Page>({ rows: [], next: serverTime, more: false }),
      // Draf: semua draf yang masih terbuka (jumlahnya sedikit). Tabel belum ada -> kosong saja.
      fetchPage(supabase, 'draft_orders', businessId, draftCursor, 'synced_at').catch((e) => {
        console.error('sync pull: drafts', e)
        return { rows: [], next: draftCursor, more: false } as Page
      }),
      params.get('expenseCatalog') === '1'
        ? expensePurchaseCatalog(supabase, business, '', OFFLINE_PRODUCT_LIMIT).catch(() => undefined)
        : undefined,
      params.get('saleStocks') === '1' ? fetchSaleStocks(supabase, businessId) : undefined,
      // Jadwal tidak boleh menggagalkan sync: tabel belum ada / error -> kasir memakai salinan terakhir.
      params.get('schedule') === '1'
        ? fetchSchedule(supabase, businessId).catch((e) => { console.error('sync pull: schedule', e); return undefined })
        : undefined,
    ])

    const configUpdatedAt = business.pos_config_updated_at
      ? new Date(business.pos_config_updated_at).toISOString()
      : null
    const knownConfig = cur('config')
    const sendConfig = !!business.pos_config && configUpdatedAt !== knownConfig

    const visibleExpenses = exp.rows.filter((r) => !isSalaryExpense(r))
    const hiddenSalaryExpenseIds = exp.rows.filter((r) => isSalaryExpense(r)).map((r) => String(r.id))
    const deletedExpenseIds = [...new Set([
      ...del.rows.filter((r) => r.kind === 'expense').map((r) => String(r.id)),
      ...hiddenSalaryExpenseIds,
    ])]

    return json({
      success: true,
      access: await accessPromise,
      branch: { id: business.id, name: business.name ?? null },
      serverTime,
      configUpdatedAt,
      config: sendConfig ? business.pos_config : null,
      transactions: tx.rows.map(rowToTransaction),
      expenses: visibleExpenses.map(rowToExpense),
      expenseCatalog,
      saleStocks,
      schedule,
      shifts: shift.rows.map((r) => (r.raw && typeof r.raw === 'object' ? r.raw : { id: r.id })),
      deletedExpenseIds,
      drafts: draft.rows.map((r) => (r.raw && typeof r.raw === 'object' ? r.raw : null)).filter(Boolean),
      deletedDraftIds: del.rows.filter((r) => r.kind === 'draft').map((r) => r.id),
      // Cursor kosong (tidak ada data) diisi serverTime agar tarikan berikutnya tidak mengulang dari awal.
      cursors: {
        tx: tx.next ?? serverTime,
        exp: exp.next ?? serverTime,
        shift: shift.next ?? serverTime,
        del: del.next ?? serverTime,
        draft: draft.next ?? serverTime,
      },
      hasMore: tx.more || exp.more || shift.more || del.more || draft.more,
    })
  } catch (error) {
    console.error('sync pull error', error)
    const message =
      error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Internal error'
    return json({ success: false, error: message }, 500)
  }
}
