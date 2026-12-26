import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import ts from 'typescript'

function load(name) {
  const target = { exports: {} }
  const source = fs.readFileSync(fileURLToPath(new URL(`../src/app/dashboard/${name}.ts`, import.meta.url)), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  vm.runInNewContext(compiled, { module: target, exports: target.exports, Intl, Date, Math, Number, Map, Set, String, Array, require: (n) => { throw new Error(`Unexpected dependency ${n}`) } })
  return target.exports
}
const d = load('schedule/domain')
const emp = (id, name, active = true) => ({ id, name, job_title: null, is_active: active })
const asg = (id, work_date, shift_id, employee_id, extra = {}) => ({ id, work_date, shift_id, employee_id, original_employee_id: null, change_reason: null, ...extra })

test('weeks start on Monday', () => {
  assert.equal(d.weekStart('2026-12-25'), '2026-12-21') // Friday
  assert.equal(d.weekStart('2026-12-27'), '2026-12-21') // Sunday belongs to the week that began Monday
  assert.equal(d.weekStart('2026-12-21'), '2026-12-21')
  assert.equal(d.addDays('2026-12-31', 1), '2027-01-01')
})

test('range resolution for week and month', () => {
  const week = d.resolveRange('week', '2026-12-25', '2026-12-25')
  assert.deepEqual([week.from, week.to, week.days.length], ['2026-12-21', '2026-12-27', 7])
  const month = d.resolveRange('month', '2026-02', '2026-12-25')
  assert.deepEqual([month.from, month.to, month.days.length], ['2026-02-01', '2026-02-28', 28])
  assert.equal(d.resolveRange('month', '2028-02', '2026-12-25').days.length, 29)
  const fallback = d.resolveRange('x', 'bogus', '2026-12-25')
  assert.deepEqual([fallback.mode, fallback.from], ['week', '2026-12-21'])
  assert.equal(d.resolveRange('month', undefined, '2026-12-25').anchor, '2026-12')
  assert.equal(d.prevAnchor(month), '2026-01')
  assert.equal(d.nextAnchor(month), '2026-03')
  assert.equal(d.prevAnchor(week), '2026-12-14')
  assert.equal(d.nextAnchor(week), '2026-12-28')
})

test('invalid dates are rejected', () => {
  assert.equal(d.validDate('2026-02-30'), false)
  assert.equal(d.validDate('2026-12-25'), true)
  assert.equal(d.validDate(undefined), false)
})

test('cells are grouped per date and shift, sorted by name', () => {
  const employees = [emp('a', 'Budi'), emp('b', 'Andi')]
  const cells = d.groupCells([asg('1', '2026-12-21', 's1', 'a'), asg('2', '2026-12-21', 's1', 'b'), asg('3', '2026-12-22', 's1', 'a')], employees)
  assert.deepEqual([...cells.get(d.cellKey('2026-12-21', 's1')).map(a => a.id)], ['2', '1'])
  assert.equal(cells.get(d.cellKey('2026-12-22', 's1')).length, 1)
  assert.equal(cells.get(d.cellKey('2026-12-23', 's1')), undefined)
})

test('same person in two shifts on one day is flagged as overlap', () => {
  const overlaps = d.overlapKeys([asg('1', '2026-12-21', 's1', 'a'), asg('2', '2026-12-21', 's2', 'a'), asg('3', '2026-12-22', 's1', 'a')])
  assert.deepEqual([...overlaps], ['2026-12-21|a'])
})

test('work day estimate counts distinct dates, not shifts', () => {
  const employees = [emp('a', 'Andi'), emp('b', 'Budi'), emp('c', 'Citra'), emp('d', 'Dewi', false), emp('e', 'Eko', false)]
  const rows = d.workDayEstimate([
    asg('1', '2026-12-21', 's1', 'a'), asg('2', '2026-12-21', 's2', 'a'), asg('3', '2026-12-22', 's1', 'a'),
    asg('4', '2026-12-21', 's1', 'b'), asg('5', '2026-12-23', 's1', 'd'),
  ], employees)
  assert.deepEqual(rows.map(r => [r.employee.id, r.days, r.shifts]), [['a', 2, 3], ['b', 1, 1], ['d', 1, 1], ['c', 0, 0]])
})

test('shift name and reason validation', () => {
  assert.equal(d.validateShiftName('  Pagi '), 'Pagi')
  assert.throws(() => d.validateShiftName(' '), /Nama shift/)
  assert.throws(() => d.validateShiftName('x'.repeat(41)), /Nama shift/)
  assert.equal(d.validateReason('  '), null)
  assert.equal(d.validateReason(' Sakit '), 'Sakit')
  assert.throws(() => d.validateReason('x'.repeat(201)), /Alasan/)
})

test('draft toggling, replacement, and batch diff compute clean net changes', () => {
  const initial = [
    asg('id-1', '2026-12-21', 's1', 'a'),
    asg('id-2', '2026-12-21', 's1', 'b'),
  ]
  // Tambah baru lalu hapus lagi -> nol perubahan
  let draft = d.toggleDraftEmployee(initial, initial, '2026-12-22', 's1', 'a')
  assert.equal(d.computeScheduleDiff(initial, draft).totalChanges, 1)
  draft = d.toggleDraftEmployee(draft, initial, '2026-12-22', 's1', 'a')
  assert.equal(d.computeScheduleDiff(initial, draft).totalChanges, 0)

  // Hapus data DB lalu tambah ulang pegawai yang sama -> memulihkan ID asli, nol perubahan
  draft = d.toggleDraftEmployee(initial, initial, '2026-12-21', 's1', 'a')
  assert.deepEqual([...d.computeScheduleDiff(initial, draft).removals], ['id-1'])
  draft = d.toggleDraftEmployee(draft, initial, '2026-12-21', 's1', 'a')
  assert.equal(d.computeScheduleDiff(initial, draft).totalChanges, 0)

  // Gabungan: hapus id-2, ganti id-1 ke c dengan alasan, tambah baru di tgl 22
  draft = d.removeDraftAssignment(initial, 'id-2')
  draft = d.replaceDraftEmployee(draft, 'id-1', 'c', 'Sakit')
  draft = d.toggleDraftEmployee(draft, initial, '2026-12-22', 's2', 'b')
  const diff = JSON.parse(JSON.stringify(d.computeScheduleDiff(initial, draft)))
  assert.deepEqual(diff.removals, ['id-2'])
  assert.deepEqual(diff.replacements, [{ id: 'id-1', employee_id: 'c', reason: 'Sakit' }])
  assert.deepEqual(diff.additions, [{ work_date: '2026-12-22', shift_id: 's2', employee_id: 'b' }])
  assert.equal(diff.totalChanges, 3)

  // Mengembalikan penggantian ke pegawai asal menghapus tanda ganti
  const reverted = d.replaceDraftEmployee(draft, 'id-1', 'a', null)
  assert.equal(d.computeScheduleDiff(initial, reverted).replacements.length, 0)
  assert.equal(reverted.find(x => x.id === 'id-1').original_employee_id, null)
})

test('initials and dayParts helpers', () => {
  assert.equal(d.initials('Fajar Prayoga'), 'FP')
  assert.equal(d.initials('Wulan'), 'WU')
  assert.equal(d.initials(''), '?')
  assert.equal(d.dayParts('2026-12-26').weekend, true) // Saturday
  assert.equal(d.dayParts('2026-12-28').weekend, false) // Monday
})

test('switchModeAnchor keeps viewed period and copyPreviousWeekToDraft shifts +7 days safely', () => {
  const nextMonth = d.resolveRange('month', '2027-01', '2026-12-26')
  assert.equal(d.switchModeAnchor(nextMonth, 'week'), '2027-01-01')
  const nextWeek = d.resolveRange('week', '2027-01-04', '2026-12-26')
  assert.equal(d.switchModeAnchor(nextWeek, 'month'), '2027-01')

  const prevWeek = [
    asg('p1', '2026-12-21', 's1', 'a'),
    asg('p2', '2026-12-22', 's1', 'inactive'),
    asg('p3', '2026-12-23', 'deleted-shift', 'a'),
  ]
  const current = [asg('c1', '2026-12-28', 's1', 'b')]
  const { next, added } = d.copyPreviousWeekToDraft(current, current, prevWeek, new Set(['a', 'b']), new Set(['s1']))
  assert.equal(added, 1)
  assert.equal(next.length, 2)
  assert.equal(next.some(x => x.work_date === '2026-12-28' && x.shift_id === 's1' && x.employee_id === 'a'), true)
  // Memanggil ulang tidak menggandakan
  assert.equal(d.copyPreviousWeekToDraft(next, current, prevWeek, new Set(['a', 'b']), new Set(['s1'])).added, 0)
})
