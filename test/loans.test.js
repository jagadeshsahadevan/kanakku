import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, trueRate, principalPlan } from '../lib/loans.js';
import { addMonths, toISO, toSerial } from '../lib/util.js';

const base = { method: 'Reducing', rateUnit: '% per year', firstDue: '2026-12-01', gst: 0, fee: 0, roundUp: 0, plan: '' };

test('reducing balance: 32 lakh, 9%, 84 months', () => {
  const s = schedule({ ...base, principal: 3200000, rate: 9, months: 84 });
  assert.equal(s.emi, 51485.05);
  assert.equal(s.interest, 1124744.26);
  assert.equal(s.rows[0].principal, 27485.05);
  assert.equal(s.rows[1].interest, 23793.86);
  assert.equal(s.rows[83].close, 0);
});
test('card EMI: GST on interest, fee in month 1, rounded up to 5', () => {
  const l = { ...base, principal: 100000, rate: 18, months: 6, gst: 18, fee: 352.82 };
  const s = schedule(l);
  assert.equal(s.emi, 17552.52);
  assert.deepEqual(s.rows.map((r) => r.gst), [270, 226.66, 182.67, 138.01, 92.69, 46.69]);
  assert.equal(s.rows[1].total, 17779.18);
  assert.equal(schedule({ ...l, roundUp: 5 }).rows[1].total, 17780);
  assert.equal(schedule({ ...l, roundUp: 5 }).rows[2].total, 17740);
});
test('fixed interest: paise per month with a stepped plan', () => {
  const a = schedule({ ...base, method: 'Fixed', principal: 1500000, rate: 3.5, rateUnit: 'paise per month', months: 13, firstDue: '2026-11-30', plan: '2-12:120000, 13:180000' });
  assert.equal(a.interest, 682500); assert.equal(a.total, 2182500); assert.equal(a.rows[1].total, 172500);
  assert.equal(a.rows[3].due, '2027-02-28'); assert.equal(a.rows[4].due, '2027-03-30');
  const b = schedule({ ...base, method: 'Fixed', principal: 400000, rate: 3.5, rateUnit: 'paise per month', months: 24, plan: '11-23:28000, 24:36000' });
  assert.equal(b.interest, 336000); assert.equal(b.total, 736000); assert.equal(b.rows[23].close, 0);
});
test('plans, zero interest and comparison rate', () => {
  assert.throws(() => principalPlan('1-3:100', 1000, 12), /add up/);
  assert.throws(() => principalPlan('1-30:100', 3000, 12), /outside/);
  assert.equal(principalPlan('', 1000, 3).reduce((a, b) => a + b), 1000);
  const z = schedule({ ...base, method: 'Fixed', principal: 50000, rate: 0, months: 5 });
  assert.equal(z.total, 50000);
  const s = schedule({ ...base, principal: 3200000, rate: 9, months: 84 });
  assert.ok(Math.abs(trueRate(3200000, s.rows) - 9) < 0.001);
});
test('dates', () => {
  assert.equal(toISO(46258), '2026-08-24');
  assert.equal(toSerial('2026-08-24'), 46258);
  assert.equal(addMonths('2026-10-31', 1), '2026-11-30');
  assert.equal(addMonths('2027-01-31', -1), '2026-12-31');
});
