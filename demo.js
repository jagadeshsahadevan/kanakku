// Entirely made-up people and amounts, used by the "sample data" view.
import { APP_TABS, header, toRow } from './lib/schema.js';
import { today, toSerial, addMonths, addDays } from './lib/util.js';
export function demoData() {
  const t = today(), s = toSerial, m1 = addMonths(t.slice(0, 7) + '-01', 1), bill = m1.slice(0, 7);
  const flat = (r) => r.map((v) => (v && typeof v === 'object' ? s(v.d) : v));
  const tab = (name, rows) => [header(name), ...rows.map((o, i) => flat(toRow(name, { id: 'd' + (i + 1), ...o })))];
  const L = ['ID', 'DATE', 'In', 'Out', 'Description'];
  const d = {
    CB: [L, ['CASH', s(addDays(t, -40)), 6000, '', 'Opening Balance'], ['HDFC BANK', s(addDays(t, -40)), 182000, '', 'Opening Balance'], ['HDFC BANK', s(addDays(t, -9)), 95000, '', 'Salary'], ['HDFC BANK', s(addDays(t, -6)), '', -24500, 'Rent'], ['CASH', s(addDays(t, -2)), '', -850, 'Vegetables']],
    'JS LOAN': [L, ['HOME LOAN', s(addDays(t, -40)), 1850000, '', 'Opening balance'], ['HOME LOAN', s(addDays(t, -6)), '', -22000, 'Repayment']],
    'JS OTHER ASSETS': [L, ['RAVI', s(addDays(t, -30)), '', -15000, 'Loan given']],
    BILL: [L, ['BLUE CARD', s(addDays(t, 8)), '', -12400, 'Card bill']],
    'PLANNED EXPENSES': [['Title', 'Amount', 'Planned Date', 'Settled?', 'Description'], ['Bike service', -3500, s(addDays(t, 12)), 'Not Yet', '']],
    'Valid Value': [['ID', 'Type'], ['CASH', 'CB', '', '', '', '', '', '', '', '', '', 0], ['HDFC BANK', 'CB', '', '', '', '', '', '', '', '', '', 10000], ['BLUE CARD', 'BILL'], ['HOME LOAN', 'LOAN'], ['RAVI', 'OTHER ASSET']],
    'CC Benefit': [['Use Case', 'Count', 'Per', 'Card', 'Eligibility'], ['Reward Point (India)', 'RP 4', '150 Rs', 'Blue Card'], ['Reward Point (India)', 'RP 2', '100 Rs', 'Green Card'], ['Airport Lounge', 2, 'Quarter', 'Green Card', 'Spend 5K in previous quarter']],
  };
  for (const k of Object.keys(APP_TABS)) d[k] = tab(k, []);
  d.APP_LOANS = tab('APP_LOANS', [
    { name: 'Anita phone EMI', direction: 'Card EMI', person: 'Anita', principal: 60000, method: 'Reducing', rate: 15, rateUnit: '% per year', months: 6, firstDue: addMonths(t, 0), gst: 18, roundUp: 5, status: 'Active' },
    { name: 'Kumar shop loan', direction: 'Owed to me', person: 'Kumar', principal: 100000, method: 'Fixed', rate: 1, rateUnit: 'paise per month', months: 10, firstDue: addDays(t, 5), status: 'Active' }]);
  d.APP_SHARED = tab('APP_SHARED', [{ entryId: 'a', date: addDays(t, -3), bill, desc: 'Dinner', type: 'Spend', person: 'Anita', amount: 900 }, { entryId: 'a', date: addDays(t, -3), bill, desc: 'Dinner', type: 'Spend', person: 'Me', amount: 900 }, { entryId: 'b', date: addDays(t, -1), bill, desc: 'Train tickets', type: 'Spend', person: 'Kumar', amount: 2350 }]);
  d.APP_GOALS = tab('APP_GOALS', [{ name: 'New car', target: 300000, by: addMonths(t, 14), account: 'HDFC', status: 'Active' }]);
  d.APP_GOAL_LOG = tab('APP_GOAL_LOG', [{ goalId: 'd1', date: addDays(t, -10), amount: 45000 }]);
  d.APP_GOLD = tab('APP_GOLD', [{ date: addDays(t, -20), scheme: 'Monthly scheme', rate: 12500, amount: 10000, grams: 0.8 }]);
  d.APP_ROUTINE = tab('APP_ROUTINE', [{ name: 'Car wash', amount: 600, every: 1, next: addDays(t, 2), status: 'Active' }, { name: 'Society maintenance', amount: 9000, every: 3, next: addDays(t, 20), status: 'Active' }]);
  d.APP_CARDS = tab('APP_CARDS', [{ name: 'Blue Card', pointValue: 0.5 }, { name: 'Green Card', pointValue: 0.25 }]);
  return d;
}
