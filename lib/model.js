import { APP_TABS } from './schema.js';
import { num, r2, toISO, today, addDays } from './util.js';
import { schedule } from './loans.js';

export const ME = 'Me';
export const nice = (id) => String(id).replace(/\s*\[JS[\]}]\s*$/, '').replace(/\s+LFJ$/, '');
const sum = (a, f) => r2(a.reduce((s, x) => s + f(x), 0));

function table(data, tab) {
  return (data[tab] || []).slice(1).map((r, i) => {
    const o = { _row: i + 1 };
    APP_TABS[tab].forEach(([k, , kind], j) => { o[k] = kind === 'num' ? num(r[j]) : kind === 'date' ? toISO(r[j]) : kind === 'month' && typeof r[j] === 'number' ? toISO(r[j]).slice(0, 7) : String(r[j] ?? ''); o['_' + k] = r[j] ?? ''; });
    return o;
  }).filter((o) => o.id);
}
const ledger = (rows) => (rows || []).slice(1).map((r, i) => ({ row: i + 1, id: String(r[0] ?? ''), date: toISO(r[1]), in: num(r[2]), out: num(r[3]), desc: String(r[4] ?? '') })).filter((x) => x.id);

export function build(data, now = today()) {
  const m = { now };
  const vv = (data['Valid Value'] || []).slice(1).filter((r) => r[0]);
  const kind = (k) => vv.filter((r) => r[1] === k).map((r) => String(r[0]));
  m.cb = ledger(data.CB); m.loanRows = ledger(data['JS LOAN']); m.assetRows = ledger(data['JS OTHER ASSETS']); m.billRows = ledger(data.BILL);
  const net = (rows, id) => sum(rows.filter((x) => x.id === id), (x) => x.in + x.out);

  // Same arithmetic as the SUMMARY tab.
  m.accounts = vv.filter((r) => r[1] === 'CB').map((r) => ({ id: String(r[0]), min: num(r[11]), balance: net(m.cb, String(r[0])) }));
  m.cash = sum(m.cb, (x) => x.in + x.out);
  m.minimum = sum(vv, (r) => num(r[11]));
  m.planned = (data['PLANNED EXPENSES'] || []).slice(1).map((r, i) => ({ row: i + 1, title: String(r[0] ?? ''), amount: num(r[1]), date: toISO(r[2]), done: r[3] === 'Yes', desc: String(r[4] ?? '') })).filter((x) => x.title);
  m.plannedOpen = sum(m.planned.filter((x) => !x.done), (x) => x.amount);
  m.free = r2(m.cash - m.minimum + m.plannedOpen);
  m.lastEntry = m.cb.reduce((d, x) => (x.date > d ? x.date : d), '');
  m.bankLoans = kind('LOAN').map((id) => ({ id, owed: net(m.loanRows, id) }));
  m.friendLoans = kind('OTHER ASSET').map((id) => ({ id, owed: -net(m.assetRows, id) || 0 }));
  m.bills = kind('BILL').map((id) => ({ id, due: -net(m.billRows, id) || 0 }));

  // Loans with a schedule
  const paid = table(data, 'APP_LOAN_PAYMENTS');
  m.loans = table(data, 'APP_LOANS').map((l) => {
    const pays = paid.filter((p) => p.loanId === l.id), done = new Map(pays.map((p) => [p.no, p]));
    try {
      const s = schedule(l);
      s.rows.forEach((r) => { r.payment = done.get(r.no) || null; });
      const left = s.rows.filter((r) => !r.payment);
      return { ...l, s, pays, outstanding: sum(left, (r) => r.principal), toPay: sum(left, (r) => r.total), nextRow: left[0] || null };
    } catch (e) { return { ...l, error: e.message, pays, outstanding: 0, toPay: 0, nextRow: null }; }
  });
  const live = (d) => m.loans.filter((l) => l.direction === d && l.status !== 'Closed');

  // Shared card spends
  m.shared = table(data, 'APP_SHARED');
  const names = [...new Set(m.shared.map((x) => x.person))].filter((p) => p && p !== ME);
  m.people = names.map((name) => ({ name, owes: sum(m.shared.filter((x) => x.person === name), (x) => x.amount) }));
  m.billMonths = [...new Set(m.shared.map((x) => x.bill))].filter(Boolean).sort();
  m.sharedOwed = sum(m.people, (p) => p.owes);

  m.oweTotal = r2(sum(m.bankLoans, (l) => l.owed) + sum(live('I owe'), (l) => l.outstanding));
  m.owedLoans = r2(sum(m.friendLoans, (l) => l.owed) + sum(live('Owed to me'), (l) => l.outstanding));
  m.owedTotal = r2(m.owedLoans + m.sharedOwed);

  const gl = table(data, 'APP_GOAL_LOG');
  m.goals = table(data, 'APP_GOALS').map((g) => ({ ...g, log: gl.filter((x) => x.goalId === g.id), saved: sum(gl.filter((x) => x.goalId === g.id), (x) => x.amount) }));
  m.gold = table(data, 'APP_GOLD');
  m.routineLog = table(data, 'APP_ROUTINE_LOG');
  m.routine = table(data, 'APP_ROUTINE').map((r) => ({ ...r, last: m.routineLog.filter((x) => x.routineId === r.id).sort((a, b) => b.date.localeCompare(a.date))[0] }));

  // What needs doing: overdue plus the next 35 days
  const until = addDays(now, 35);
  m.due = [
    ...m.routine.filter((r) => r.status !== 'Paused' && r.next && r.next <= until).map((r) => ({ kind: 'routine', date: r.next, title: r.name, amount: r._amount === '' ? null : r.amount, ref: r })),
    ...m.loans.filter((l) => l.direction !== 'Planning' && l.status !== 'Closed' && l.s).flatMap((l) => l.s.rows.filter((r) => !r.payment && r.due <= until).map((r) => ({ kind: 'loan', date: r.due, title: l.name, amount: r.total, ref: l, inst: r }))),
    ...m.planned.filter((p) => !p.done && p.date && p.date <= until).map((p) => ({ kind: 'planned', date: p.date, title: p.title, amount: -p.amount, ref: p })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  // Cards and benefits
  m.benefits = (data['CC Benefit'] || []).slice(1).filter((r) => r[0] && r[3]).map((r) => ({ use: String(r[0]), count: r[1] ?? '', per: String(r[2] ?? ''), card: String(r[3]), terms: String(r[4] ?? '') }));
  m.cards = table(data, 'APP_CARDS').map((c) => ({ ...c, benefits: m.benefits.filter((b) => c.name === b.card || c.name.startsWith(b.card + ' ')) }));
  return m;
}

export const SPEND_TYPES = ['Shopping in India', 'Spending abroad', 'Utility bills', 'UPI', 'Tata brands', 'Partner stores', 'Airport lounge', 'Movies'];

const RE = {
  'Shopping in India': /reward point.*(\(india\)|non-tata)/i, 'Spending abroad': /reward point.*\(international\)/i,
  'Utility bills': /reward point.*\(utility\)/i, UPI: /reward point.*upi/i, 'Tata brands': /reward point.*– tata/i,
  'Partner stores': /^\d+x reward/i, 'Airport lounge': /lounge/i, Movies: /bookmyshow/i,
};
// Percentage back for one benefit line, or null when the sheet's wording has no rate.
function pct(b, card) {
  if (typeof b.count === 'number' && b.count > 0 && b.count < 1) return b.count * 100;
  const p = String(b.count).match(/^RP\s*([\d.]+)$/i), per = b.per.match(/([\d.]+)\s*Rs/i);
  if (p && Number(p[1]) === 0) return 0;
  return p && per ? (Number(p[1]) / Number(per[1])) * card.pointValue * 100 : null;
}
export function bestCards(m, type) {
  const out = [];
  for (const c of m.cards) {
    for (const b of c.benefits.filter((x) => RE[type].test(x.use))) {
      let back = ['Airport lounge', 'Movies'].includes(type) ? null : pct(b, c);
      if (type === 'Partner stores') {
        const base = c.benefits.find((x) => RE['Shopping in India'].test(x.use));
        back = base ? parseInt(b.use, 10) * pct(base, c) : null;
      }
      out.push({ card: c, benefit: b, back });
    }
  }
  return out.sort((a, b) => (b.back ?? -1) - (a.back ?? -1));
}
