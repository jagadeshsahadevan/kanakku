import test from 'node:test';
import assert from 'node:assert/strict';
import { build, bestCards } from '../lib/model.js';
import { MemoryStore, buildRequests, cell } from '../lib/store.js';
import { toRow } from '../lib/schema.js';
import { demoData } from '../demo.js';

const load = async (s) => build((await s.load()).data);

test('totals follow the SUMMARY formulas', async () => {
  const m = await load(new MemoryStore(demoData()));
  assert.equal(m.cash, 257650); assert.equal(m.free, 257650 - 10000 - 3500);
  assert.equal(m.oweTotal, 1828000); assert.equal(m.owedLoans, 115000); assert.equal(m.sharedOwed, 3250);
  assert.equal(bestCards(m, 'Shopping in India')[0].card.name, 'Blue Card');
});
test('commit appends, updates and deletes together', async () => {
  const s = new MemoryStore(demoData()); let m = await load(s);
  const r = m.routine[0], row = toRow('APP_ROUTINE', { ...r, next: '2030-02-01' });
  await s.commit([{ op: 'append', tab: 'CB', rows: [['CASH', { d: '2027-01-01' }, '', -600, 'Car wash']] },
    { op: 'set', tab: 'APP_ROUTINE', row: r._row, expect: [0, r.id], cells: { 4: row[4] } },
    { op: 'delete', tab: 'APP_SHARED', row: m.shared[0]._row, expect: [0, m.shared[0].id] }, { op: 'delete', tab: 'APP_SHARED', row: m.shared[2]._row, expect: [0, m.shared[2].id] }]);
  m = await load(s);
  assert.equal(m.cash, 257050); assert.equal(m.cb.at(-1).date, '2027-01-01'); assert.equal(m.routine[0].next, '2030-02-01');
  assert.deepEqual(m.shared.map((x) => x.person), ['Me']);
});
test('a moved row is refused and nothing is written', async () => {
  const s = new MemoryStore(demoData());
  await assert.rejects(s.commit([{ op: 'append', tab: 'CB', rows: [['CASH', { d: '2027-01-01' }, 1, '', 'x']] }, { op: 'delete', tab: 'APP_SHARED', row: 1, expect: [0, 'other'] }]), /changed or moved/);
  assert.equal((await load(s)).cash, 257650);
});
test('rows in the original tabs can never be deleted; text is never a formula', () => {
  assert.throws(() => buildRequests([{ op: 'delete', tab: 'CB', row: 1, expect: [0, 'A'] }], { CB: [[], ['A']] }, { CB: { sheetId: 1, rowCount: 9 } }), /not allowed/);
  assert.deepEqual(cell('=1+1'), { userEnteredValue: { stringValue: '=1+1' } });
});
test('appending past the last row grows the tab first', () => {
  const q = buildRequests([{ op: 'append', tab: 'CB', rows: [['A']] }], { CB: [['h'], ['x']] }, { CB: { sheetId: 1, rowCount: 2 } });
  assert.ok(q[0].appendDimension); assert.equal(q[1].updateCells.start.rowIndex, 2);
});
