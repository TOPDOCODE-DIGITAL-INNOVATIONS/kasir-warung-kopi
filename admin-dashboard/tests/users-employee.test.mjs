import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as crypto from 'node:crypto'
import vm from 'node:vm'
import ts from 'typescript'

const BUSINESS = '11111111-1111-4111-8111-111111111111'

function compile(name, requireMock) {
  const target = { exports: {} }
  const source = fs.readFileSync(new URL(`../src/app/dashboard/users/${name}.ts`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { module: target, exports: target.exports, require: requireMock })
  return target.exports
}

function setup({ employees = [], employeeError = null, isSupervisor = false } = {}) {
  const inserted = []
  const config = { products: [], categories: [], settings: {}, cashiers: [{ id: 'c-1', name: 'Bos', role: 'Owner' }] }
  const row = { id: BUSINESS, name: 'Cabang', pos_config: config, pos_config_updated_at: null }
  const supabase = {
    rpc: async (fn) => ({ data: fn === 'accessible_businesses' ? [row] : true, error: null }),
    from(table) {
      const query = {
        select: () => query, eq: () => query, is: () => query, update: () => query, limit: () => query,
        maybeSingle: async () => ({ data: row, error: null }),
        insert: async (value) => { if (!employeeError) inserted.push({ table, ...value }); return { error: employeeError } },
        then: (resolve) => resolve({ data: table === 'employees' ? employees : [{ id: BUSINESS }], error: null }),
      }
      return query
    },
  }
  const types = compile('types', () => ({}))
  const mocks = {
    '@/lib/billing/owner-billing': { getCurrentOwnerAccess: async () => ({ access: { readOnly: false } }) },
    'next/cache': { revalidatePath() {} },
    'node:crypto': crypto,
    '@/lib/business-context': { getBusinessContext: async () => ({ supabase, user: { id: 'u' }, businessId: BUSINESS, isSupervisor }) },
    '../../../../../shared/branch-defaults': {},
    './types': types,
  }
  const { addCashier } = compile('actions', (n) => mocks[n] ?? {})
  const submit = (extra = {}) => {
    const form = new FormData()
    const values = { business_id: BUSINESS, config_version: '', name: 'Budi', role: 'Kasir', avatar_color: types.AVATAR_COLORS[0].value, pin: '1234', pin_confirmation: '1234', ...extra }
    for (const [k, v] of Object.entries(values)) form.set(k, v)
    return addCashier(form)
  }
  return { submit, inserted }
}

test('checkbox on: new cashier is also registered as employee', async () => {
  const s = setup()
  const result = await s.submit({ register_employee: 'on' })
  assert.equal(result.success, true)
  assert.equal(s.inserted.length, 1)
  assert.equal(s.inserted[0].table, 'employees')
  assert.equal(s.inserted[0].name, 'Budi')
  assert.equal(s.inserted[0].business_id, BUSINESS)
  assert.match(s.inserted[0].cashier_id, /^c-/)
})

test('checkbox off: no employee', async () => {
  const s = setup()
  await s.submit()
  assert.equal(s.inserted.length, 0)
})

test('same name already an employee: no duplicate', async () => {
  const s = setup({ employees: [{ name: ' budi ' }] })
  const result = await s.submit({ register_employee: 'on' })
  assert.equal(result.success, true)
  assert.equal(s.inserted.length, 0)
  assert.match(result.message, /sudah ada/)
})

test('employee insert fails: user stays saved and message says to add manually', async () => {
  const s = setup({ employeeError: { message: 'x' } })
  const result = await s.submit({ register_employee: 'on' })
  assert.equal(result.success, true)
  assert.match(result.message, /Gaji Pegawai/)
})

test('supervisor cannot create employees', async () => {
  const s = setup({ isSupervisor: true })
  await s.submit({ register_employee: 'on' })
  assert.equal(s.inserted.length, 0)
})
