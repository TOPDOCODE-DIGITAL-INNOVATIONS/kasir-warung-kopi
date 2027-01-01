import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import ts from 'typescript'
const moduleUnderTest = { exports: {} }
const source = fs.readFileSync(fileURLToPath(new URL('../src/app/dashboard/products/domain.ts', import.meta.url)), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
vm.runInNewContext(compiled, { module: moduleUnderTest, exports: moduleUnderTest.exports, require: () => { throw new Error('Unexpected runtime dependency') } })
const d = moduleUnderTest.exports

test('stock/cost calculations retain six decimal places without binary float drift', () => {
  assert.equal(d.multiply('0.1', '0.2'), '0.020000')
  assert.equal(d.multiply('0.000001', '1000'), '0.001000')
  assert.equal(d.addStock(0.1, '0.2'), 0.3)
  assert.equal(d.amount('0.123456', 'Harga'), '0.123456')
})
test('invalid amounts are rejected before a stock operation is written', () => {
  for (const value of ['NaN', 'Infinity', '-1', '1e9', '0.1234567', '1000000000']) assert.throws(() => d.amount(value, 'Jumlah'))
  assert.throws(() => d.amount('0', 'Jumlah', true))
  assert.throws(() => d.addStock(999999999, '1'))
})
test('an unlimited product stays unlimited when receiving stock', () => {
  assert.equal(d.addStock(-1, '50'), -1)
})

test('stock counts set the physical balance, while usage, damage and additions apply exact deltas', () => {
  assert.equal(d.stockChange(15, 'count', '4'), 4)
  assert.equal(d.stockChange(4, 'count', '0'), 0)
  assert.equal(d.stockChange(0.3, 'usage', '0.1'), 0.2)
  assert.equal(d.stockChange(4, 'damage', '1'), 3)
  assert.equal(d.stockChange(0.1, 'addition', '0.2'), 0.3)
})

test('stock changes reject missing counts, negative balances and untracked items', () => {
  assert.throws(() => d.stockChange(4, 'count', ''))
  assert.throws(() => d.stockChange(4, 'damage', '5'))
  assert.throws(() => d.stockChange(-1, 'count', '5'))
  assert.throws(() => d.stockChange(4, 'addition', '0'))
  assert.throws(() => d.stockChange(4, 'unknown', '1'))
})
test('journal finalization is idempotent and preserves existing product options', () => {
  const event = { id: 'one', kind: 'purchase', status: 'pending', before: 0, after: 2, quantity: 2 }
  const raw = d.withEvent({ options: [{ name: 'Ice' }] }, event, true)
  assert.equal(raw._inventory.pending, 'one')
  const completed = d.withEvent(raw, { ...event, status: 'complete' })
  assert.equal(d.events(completed).length, 1)
  assert.equal(completed._inventory.pending, undefined)
  assert.equal(completed.options[0].name, 'Ice')
})
test('POS config contains no admin journal and retains the newest POS options', () => {
  const p = { id: 'p-1', name: 'Latte', price: 22000, stock: -1, cost_price: null, raw: { _inventory: { events: ['private'] } } }
  const config = d.productForPos(p, { id: 'p-1', options: [{ name: 'New option' }], _inventory: { secret: true } })
  assert.equal(config._inventory, undefined)
  assert.equal(config.options[0].name, 'New option')
  assert.equal(config.stock, -1)
  assert.equal(config.costPrice, undefined)
})

test('the database photo overrides a stale POS photo, including explicit removal', () => {
  const p = { id: 'latte', image_url: 'https://images.test/new.webp', price: 23000, stock: -1 }
  assert.equal(d.productForPos(p, { imageUrl: 'https://images.test/old.webp' }).imageUrl, p.image_url)
  assert.equal(d.productForPos({ ...p, image_url: null }, { imageUrl: p.image_url }).imageUrl, undefined)
})
test('sales totals use historical item amounts, exclude cancellations and separate branches', () => {
  const item = (q, total) => ({ product: { id: 'p-1', price: 999999 }, quantity: q, totalPrice: total })
  const totals = d.summarizeSales([
    { business_id: 'a', status: 'completed', items: [item(0.1, 1000.1), item(0.2, 1000.2)] },
    { business_id: 'a', status: 'cancelled', items: [item(10, 999999)] },
    { business_id: 'b', status: 'completed', items: [item(1, 5000)] },
  ])
  assert.equal(totals.get('a:p-1').quantity, 0.3)
  assert.equal(totals.get('a:p-1').amount, 2000.3)
  assert.equal(totals.get('b:p-1').amount, 5000)
})

test('typed quantities accept a decimal comma and refuse ambiguous thousand separators', () => {
  assert.equal(d.normalizeQuantity(' 1,5 '), '1.5')
  assert.equal(d.normalizeQuantity('0.125'), '0.125')
  assert.equal(d.normalizeQuantity('1500'), '1500')
  assert.throws(() => d.normalizeQuantity('1.500'), /titik/)
  assert.throws(() => d.normalizeQuantity('12.000'), /titik/)
})
test('stepper never goes below zero and keeps decimals exact', () => {
  assert.equal(d.stepQuantity('', 1), '1')
  assert.equal(d.stepQuantity('1,1', 1), '2,1')
  assert.equal(d.stepQuantity('0,5', -1), '0')
  assert.equal(d.stepQuantity('abc', 1), '1')
})
test('stock status labels', () => {
  assert.equal(d.stockStatus(-1, 5), 'untracked')
  assert.equal(d.stockStatus(0, 0), 'out')
  assert.equal(d.stockStatus(5, 5), 'low')
  assert.equal(d.stockStatus(6, 5), 'ok')
})
test('saved opname drafts are dropped when the product changed or is gone', () => {
  const products = [{ inventoryId: 'a', version: 'v2' }, { inventoryId: 'b', version: 'v1' }]
  const saved = JSON.stringify({ a: { quantity: '3', version: 'v1' }, b: { quantity: '0', version: 'v1' }, x: { quantity: '1', version: 'v1' } })
  assert.deepEqual({ ...d.restoreCounts(saved, products) }, { b: '0' })
  assert.deepEqual({ ...d.restoreCounts('rusak{', products) }, {})
  assert.deepEqual({ ...d.restoreCounts(null, products) }, {})
})
