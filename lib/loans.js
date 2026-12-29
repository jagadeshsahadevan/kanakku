import { r2, addMonths } from './util.js';

export const monthlyRate = (l) => (l.rateUnit === 'paise per month' ? l.rate / 100 : l.rate / 1200);

export function emi(principal, rate, n) {
  return rate === 0 ? r2(principal / n) : r2((principal * rate) / (1 - (1 + rate) ** -n));
}

// '' = equal parts, 'end' = everything in the last month,
// or steps such as '1-10:0, 11-23:28000, 24:36000'. Months not named repay nothing.
export function principalPlan(plan, principal, n) {
  const p = String(plan ?? '').trim();
  if (!p) {
    const part = r2(principal / n), out = Array(n).fill(part);
    out[n - 1] = r2(principal - part * (n - 1));
    return out;
  }
  const out = Array(n).fill(0);
  if (p === 'end') { out[n - 1] = principal; return out; }
  for (const step of p.split(',')) {
    const m = step.trim().match(/^(\d+)(?:\s*-\s*(\d+))?\s*:\s*([\d.]+)$/);
    if (!m) throw new Error(`"${step.trim()}" is not a valid step. Write it like 2-12:120000.`);
    const a = Number(m[1]), b = Number(m[2] ?? m[1]);
    if (a < 1 || b > n || b < a) throw new Error(`Months ${step.split(':')[0].trim()} are outside this ${n}-month loan.`);
    for (let i = a; i <= b; i++) out[i - 1] = Number(m[3]);
  }
  const sum = r2(out.reduce((x, y) => x + y, 0));
  if (Math.abs(sum - principal) > 0.01) throw new Error(`The repayment steps add up to ${sum}, but the loan is ${principal}.`);
  return out;
}

/* loan: { principal, method: 'Reducing'|'Fixed', rate, rateUnit, months, firstDue, gst, fee, roundUp, plan }
   Reducing: interest on the balance still owed, equal EMI.
   Fixed: interest on the original amount every month, principal repaid by plan. */
export function schedule(loan) {
  const { principal, months: n } = loan;
  if (!(principal > 0)) throw new Error('Enter the loan amount.');
  if (!Number.isInteger(n) || n < 1 || n > 600) throw new Error('Enter the number of months, from 1 to 600.');
  if (!(loan.rate >= 0)) throw new Error('Enter the interest rate, or 0.');
  if (!loan.firstDue) throw new Error('Choose the first due date.');
  const rate = monthlyRate(loan), fixed = loan.method === 'Fixed';
  const parts = fixed ? principalPlan(loan.plan, principal, n) : null;
  const pay = fixed ? 0 : emi(principal, rate, n);
  const rows = [];
  let bal = principal;
  for (let i = 1; i <= n; i++) {
    const interest = r2((fixed ? principal : bal) * rate);
    const prin = fixed ? parts[i - 1] : i === n ? bal : Math.min(bal, r2(pay - interest));
    const gst = r2((interest * (loan.gst || 0)) / 100);
    const fee = i === 1 ? loan.fee || 0 : 0;
    let total = r2(prin + interest + gst + fee);
    if (loan.roundUp > 0) total = Math.ceil(r2(total / loan.roundUp)) * loan.roundUp;
    const close = r2(bal - prin);
    rows.push({ no: i, due: addMonths(loan.firstDue, i - 1), open: bal, principal: prin, interest, gst, fee, total, close });
    bal = close;
  }
  const sum = (k) => r2(rows.reduce((s, r) => s + r[k], 0));
  return { rows, emi: fixed ? null : pay, interest: sum('interest'), charges: r2(sum('gst') + sum('fee')), total: sum('total') };
}

// Yearly reducing-balance rate with the same cash flows, so loans of either kind can be compared.
export function trueRate(principal, rows) {
  const pv = (r) => rows.reduce((s, x, i) => s + x.total / (1 + r) ** (i + 1), 0);
  if (pv(0) <= principal) return 0;
  let lo = 0, hi = 1;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; pv(mid) > principal ? (lo = mid) : (hi = mid); }
  return lo * 1200;
}
