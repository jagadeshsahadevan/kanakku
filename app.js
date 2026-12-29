import { CLIENT_ID } from './config.js';
import { APP_TABS, toRow } from './lib/schema.js';
import { GoogleStore, MemoryStore, AuthError } from './lib/store.js';
import { build, bestCards, SPEND_TYPES, ME, nice } from './lib/model.js';
import { schedule, trueRate } from './lib/loans.js';
import { h, formDialog, openDialog, closeDialog, toast } from './lib/ui.js';
import { money, fmtDate, fmtMonth, today, addMonths, addDays, toSerial, uid, r2 } from './lib/util.js';

const $app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let store, m, missing = [], view = 'home', person = '', spendType = SPEND_TYPES[0], search = '', loadedAt = 0;

/* ---------- saving ---------- */
const add = (tab, ...objs) => ({ op: 'append', tab, rows: objs.map((o) => toRow(tab, { id: uid(''), ...o })) });
const change = (tab, o, patch) => {
  const row = toRow(tab, { ...o, ...patch }), cells = {};
  APP_TABS[tab].forEach(([k], j) => { if (k in patch) cells[j] = row[j]; });
  return { op: 'set', tab, row: o._row, expect: [0, o.id], cells };
};
const drop = (tab, o) => ({ op: 'delete', tab, row: o._row, expect: [0, o.id] });
// Existing ledger tabs keep the sheet's convention: money in is positive, money out is negative.
const ledger = (tab, id, date, amount, desc) => ({ op: 'append', tab, rows: [[id, { d: date }, amount > 0 ? r2(amount) : '', amount < 0 ? r2(amount) : '', desc]] });
const bank = (account, date, amount, desc) => (account ? [ledger('CB', account, date, amount, desc)] : []);

async function commit(changes, done) {
  try { await store.commit(changes); } catch (e) {
    if (e instanceof AuthError) {
      sessionStorage.setItem('pending', JSON.stringify({ changes, done }));
      GoogleStore.signIn(store.cfg.clientId);
      throw new Error('Your Google session ended. Signing you in again, then this will be saved.');
    }
    throw e;
  }
  closeDialog(); toast(done);
  try { await reload(); } catch (e) { toast('Saved, but the latest figures could not be loaded. ' + e.message); }
}
async function reload() {
  const r = await store.load();
  missing = r.missing; m = build(r.data); loadedAt = Date.now(); render();
}

/* ---------- shared field helpers ---------- */
const accounts = () => m.accounts.map((a) => [a.id, nice(a.id)]);
const acctField = (label, value = '') => ({ name: 'account', label, type: 'select', value, optional: true, options: [['', "Don't record in the cash book"], ...accounts()] });
const amount = (value, label = 'Amount (₹)') => ({ name: 'amount', label, type: 'number', value });
const date = (value = today(), label = 'Date') => ({ name: 'date', label, type: 'date', value });
const positive = (n) => { if (!(n > 0)) throw new Error('Enter an amount above zero.'); return r2(n); };
const nextBill = () => m.billMonths.at(-1) > today().slice(0, 7) ? m.billMonths.at(-1) : addMonths(today(), 1).slice(0, 7);
const billOptions = (cur) => [...new Set([cur, ...[0, 1, 2, 3].map((i) => addMonths(today().slice(0, 7) + '-01', i).slice(0, 7)), ...m.billMonths.slice(-3)])].filter(Boolean).sort().map((b) => [b, fmtMonth(b) + ' bill']);
const names = () => m.people.map((p) => p.name);

/* ---------- forms: money ---------- */
const entryForm = (dir) => formDialog({
  title: dir < 0 ? 'Money spent' : 'Money received',
  fields: [amount(), { name: 'desc', label: 'What for', suggest: [...new Set(m.cb.slice(-300).map((x) => x.desc))].filter(Boolean).slice(0, 60) },
    { name: 'account', label: dir < 0 ? 'Paid from' : 'Received in', type: 'select', options: accounts(), value: lastAccount() }, date()],
  submit: (v) => commit(bank(v.account, v.date, dir * positive(v.amount), v.desc), 'Entry saved'),
});
const lastAccount = () => m.cb.filter((x) => x.desc !== 'Reset').at(-1)?.id || m.accounts[0]?.id;
const transferForm = () => formDialog({
  title: 'Move between accounts',
  fields: [amount(), { name: 'from', label: 'From', type: 'select', options: accounts(), value: lastAccount() }, { name: 'to', label: 'To', type: 'select', options: accounts() }, date()],
  submit: (v) => {
    if (v.from === v.to) throw new Error('Choose two different accounts.');
    const a = positive(v.amount);
    return commit([...bank(v.from, v.date, -a, `Transferred to ${nice(v.to)}`), ...bank(v.to, v.date, a, `Transferred from ${nice(v.from)}`)], 'Transfer saved');
  },
});
const balancesForm = () => formDialog({
  title: 'Set actual balances', intro: 'Type what each account really holds now. The app adds one adjustment entry for each account that differs. Leave the rest as they are.',
  fields: m.accounts.map((a, i) => ({ name: 'a' + i, label: nice(a.id), type: 'number', value: a.balance, optional: true })), action: 'Update balances',
  submit: (v) => {
    const ch = m.accounts.flatMap((a, i) => { const d = v['a' + i] === '' ? 0 : r2(v['a' + i] - a.balance); return d ? bank(a.id, today(), d, 'Balance adjustment') : []; });
    if (!ch.length) throw new Error('No balance is different from the cash book.');
    return commit(ch, 'Balances updated');
  },
});

/* ---------- forms: shared card spends ---------- */
function sharedForm() {
  const all = [ME, ...names()];
  formDialog({
    title: 'Shared card spend', intro: 'Tick everyone who has to pay a part. If you paid it all for a friend, tick only them.',
    fields: [amount(undefined, 'Total bill (₹)'), { name: 'desc', label: 'What for' }, date(),
      { name: 'who', label: 'Who shares it', type: 'checks', options: all.map((n) => [n, n]), optional: true },
      { name: 'other', label: 'Someone new', optional: true, hint: 'Type a name to add another person.' },
      { name: 'split', label: 'Split', type: 'select', options: [['eq', 'Equally'], ['ex', 'Exact amounts']] },
      ...all.map((n, i) => ({ name: 'x' + i, label: `${n} pays (₹)`, type: 'number', when: (v) => v.split === 'ex' && v.who.includes(n) })),
      { name: 'xn', label: 'New person pays (₹)', type: 'number', when: (v) => v.split === 'ex' && !!v.other },
      { name: 'card', label: 'Card used', type: 'select', optional: true, options: [['', 'Not noted'], ...cardNames()] },
      { name: 'bill', label: 'Add to', type: 'select', options: billOptions(nextBill()), value: nextBill() }],
    live: (v) => (v.amount > 0 && (v.who.length || v.other) ? h('p', {}, shares(v, all).map((s) => `${s.person} ${money(s.amount)}`).join(', ')) : h('p.soft', {}, 'Each share will show here.')),
    submit: (v) => {
      positive(v.amount);
      const s = shares(v, all), total = r2(s.reduce((a, x) => a + x.amount, 0));
      if (!s.length) throw new Error('Tick at least one person.');
      if (new Set(s.map((x) => x.person)).size !== s.length) throw new Error(`${v.other} is already in the list.`);
      if (Math.abs(total - v.amount) > 0.01) throw new Error(`The amounts add up to ${money(total)}, but the bill is ${money(v.amount)}.`);
      const entryId = uid('e');
      return commit([add('APP_SHARED', ...s.map((x) => ({ entryId, date: v.date, bill: v.bill, desc: v.desc, type: 'Spend', card: v.card, ...x })))], 'Shared spend saved');
    },
  });
}
function shares(v, all) {
  const who = [...v.who, ...(v.other ? [v.other] : [])];
  if (v.split === 'ex') return who.map((p) => ({ person: p, amount: Number(p === v.other ? v.xn : v['x' + all.indexOf(p)]) || 0 }));
  const each = Math.floor((v.amount / who.length) * 100) / 100;
  return who.map((p, i) => ({ person: p, amount: i ? each : r2(v.amount - each * (who.length - 1)) }));
}
const cardNames = () => [...new Set([...m.cards.map((c) => c.name), ...m.bills.map((b) => nice(b.id))])].map((x) => [x, x]);
const receivedForm = (who) => formDialog({
  title: 'Friend paid me back',
  fields: [{ name: 'person', label: 'Who paid', type: 'select', options: m.people.map((p) => [p.name, `${p.name} (owes ${money(p.owes)})`]), value: who || m.people[0]?.name }, amount(), date(), acctField('Received in')],
  submit: (v) => {
    const a = positive(v.amount);
    return commit([add('APP_SHARED', { entryId: uid('e'), date: v.date, bill: m.billMonths.at(-1) || nextBill(), desc: 'Paid back', type: 'Received', person: v.person, amount: -a }), ...bank(v.account, v.date, a, `Received from ${v.person}`)], 'Payment saved');
  },
});
const sharedEdit = (x) => formDialog({
  title: `${x.person}: ${x.desc}`, intro: 'This changes one person\'s part only.',
  fields: [{ name: 'desc', label: 'What for', value: x.desc }, { name: 'amount', label: 'Amount (₹)', type: 'number', value: x.amount, hint: 'Payments received are negative.' }, { ...date(x.date), optional: true }, { name: 'bill', label: 'Bill', type: 'select', options: billOptions(x.bill), value: x.bill }],
  submit: (v) => commit([change('APP_SHARED', x, v)], 'Entry updated'), remove: () => commit([drop('APP_SHARED', x)], 'Entry deleted'),
});
async function shareStatement(p) {
  const bill = m.billMonths.at(-1), rows = m.shared.filter((x) => x.person === p.name), cur = rows.filter((x) => x.bill === bill);
  const before = r2(rows.filter((x) => x.bill !== bill).reduce((s, x) => s + x.amount, 0));
  const text = [`${p.name}: card dues as of ${fmtDate(today())}`, before && `Earlier balance: ${money(before)}`, ...cur.map((x) => `${x.desc}: ${money(x.amount)}`), `Total due: ${money(p.owes)}`].filter(Boolean).join('\n');
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Statement copied'); } } catch (e) { if (e.name !== 'AbortError') toast('Could not share the statement.'); }
}

/* ---------- forms: loans ---------- */
const loanFrom = (v) => ({ ...v, principal: Number(v.principal), rate: Number(v.rate), months: Number(v.months), gst: Number(v.gst) || 0, fee: Number(v.fee) || 0, roundUp: Number(v.roundUp) || 0, plan: v.method !== 'Fixed' || v.repay === 'eq' ? '' : v.repay === 'end' ? 'end' : v.plan });
function loanForm(l = {}, title) {
  const isFixed = (v) => v.method === 'Fixed';
  formDialog({
    title: title || (l.id ? 'Edit loan' : 'New loan'), action: l.id ? 'Save changes' : 'Save loan',
    fields: [{ name: 'name', label: 'Loan name', value: l.name },
      { name: 'direction', label: 'What is it', type: 'select', value: l.direction || 'Planning', options: [['Planning', 'Only planning, not counted anywhere'], ['I owe', 'A loan I have to repay'], ['Owed to me', 'A loan I gave'], ['Card EMI', 'A friend\'s EMI on my card']] },
      { name: 'person', label: 'Who borrowed it', value: l.person, suggest: names(), when: (v) => ['Owed to me', 'Card EMI'].includes(v.direction) },
      { name: 'via', label: 'Collected through', value: l.via, suggest: names(), optional: true, hint: 'If someone else collects it and pays you.', when: (v) => v.direction === 'Owed to me' },
      { name: 'principal', label: 'Loan amount (₹)', type: 'number', value: l.principal },
      { name: 'method', label: 'Interest is charged on', type: 'select', value: l.method || 'Reducing', options: [['Reducing', 'Reducing balance (what is still owed)'], ['Fixed', 'Fixed (the original amount, every month)']] },
      { name: 'rate', label: 'Interest rate', type: 'number', value: l.rate }, { name: 'rateUnit', label: 'Rate is in', type: 'select', value: l.rateUnit || '% per year', options: [['% per year', '% per year'], ['paise per month', 'Paise per ₹1, per month']] },
      { name: 'months', label: 'Number of months', type: 'number', value: l.months }, { name: 'firstDue', label: 'First payment due', type: 'date', value: l.firstDue || addMonths(today(), 1) },
      { name: 'repay', label: 'Principal is repaid', type: 'select', value: !l.plan ? 'eq' : l.plan === 'end' ? 'end' : 'step', options: [['eq', 'In equal parts every month'], ['end', 'All in the last month'], ['step', 'In steps I choose']], when: isFixed },
      { name: 'plan', label: 'Repayment steps', value: l.plan === 'end' ? '' : l.plan, hint: 'Months and amount per month, e.g. 2-12:120000, 13:180000. Months you leave out pay only interest.', when: (v) => isFixed(v) && v.repay === 'step' },
      { name: 'gst', label: 'GST on interest (%)', type: 'number', value: l.gst || '', optional: true, hint: 'Usually 18 for credit card EMIs. Leave empty if none.' },
      { name: 'fee', label: 'Processing fee with GST (₹)', type: 'number', value: l.fee || '', optional: true }, { name: 'roundUp', label: 'Round each payment up to (₹)', type: 'number', value: l.roundUp || '', optional: true },
      { name: 'note', label: 'Note', value: l.note, optional: true }],
    live: (v) => { const x = loanFrom(v), s = schedule(x); return [summary(x, s), scheduleTable(s.rows)]; },
    submit: (v) => {
      const x = loanFrom(v); schedule(x); delete x.repay;
      if (!['Owed to me', 'Card EMI'].includes(x.direction)) x.person = '';
      if (x.direction !== 'Owed to me') x.via = '';
      return commit([l.id ? change('APP_LOANS', l, x) : add('APP_LOANS', { ...x, status: 'Active' })], 'Loan saved');
    },
    remove: l.id && (() => commit([drop('APP_LOANS', l), ...l.pays.map((p) => drop('APP_LOAN_PAYMENTS', p))], 'Loan deleted')),
  });
}
const line = (a, b, cls) => h('li', {}, h('div.row', {}, h('span', {}, a), h('strong' + (cls || ''), {}, b)));
const summary = (l, s) => h('ul.rows', {}, s.emi !== null ? line('EMI', money(s.emi)) : line('First payment', money(s.rows[0].total)), line('Total interest', money(s.interest)),
  s.charges > 0 && line('GST and fees', money(s.charges)), line('Total to repay', money(s.total)),
  (l.method === 'Fixed' || s.charges > 0) && line(h('span', {}, 'Real yearly rate', h('small.soft', {}, ' if it were on reducing balance')), trueRate(l.principal, s.rows).toFixed(1) + '%'));
function scheduleTable(rows, act) {
  const extra = rows.some((r) => r.gst || r.fee);
  return h('div.scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, ['No.', 'Due', 'Pay', 'Principal', 'Interest', extra && 'GST, fee', 'Balance', act && ''].filter((x) => x !== false && x !== undefined).map((x) => h('th', {}, x)))),
    h('tbody', {}, rows.map((r) => h(r.payment ? 'tr.paid' : 'tr', {}, h('td', {}, r.no), h('td', {}, fmtDate(r.due)), h('td', {}, h('strong', {}, money(r.total))), h('td', {}, money(r.principal)), h('td', {}, money(r.interest)), extra && h('td', {}, money(r2(r.gst + r.fee))), h('td', {}, money(r.close)), act && h('td', {}, act(r)))))));
}
function loanDetail(l) {
  if (l.error) return loanForm(l);
  const plan = l.direction === 'Planning';
  openDialog(h('div.pad', {}, h('h2', {}, l.name), h('p.soft', {}, `${l.direction}. ${l.rate}${l.rateUnit === '% per year' ? '% a year' : ' paise a month'} on ${l.method === 'Fixed' ? 'the original amount' : 'reducing balance'}.${l.person ? ` Borrowed by ${l.person}.` : ''}${l.via ? ` Collected by ${l.via}.` : ''}`), l.note && h('p.soft', {}, l.note),
    h('ul.rows', {}, line('Loan amount', money(l.principal)), !plan && line('Principal left', money(l.outstanding)), !plan && line('Still to pay with interest', money(l.toPay))), summary(l, l.s),
    h('div.acts', {}, !plan && l.nextRow && h('button.btn.main', { onclick: () => payForm(l, l.nextRow) }, l.direction === 'Card EMI' ? `Add month ${l.nextRow.no} to ${l.person}'s dues` : `Mark month ${l.nextRow.no} paid`),
      h('button.btn', { onclick: () => loanForm(l) }, 'Edit'), h('button.btn', { onclick: closeDialog }, 'Close')),
    scheduleTable(l.s.rows, plan ? undefined : (r) => (r.payment ? h('button.btn.small', { onclick: () => undoPay(l, r) }, 'Undo') : 'Due'))));
}
const undoPay = (l, r) => formDialog({ title: `Undo month ${r.no}?`, intro: `${l.name} will show month ${r.no} as unpaid. Any cash book or shared entry made with it stays, so remove that separately if needed.`, fields: [], action: 'Undo payment', submit: () => commit([drop('APP_LOAN_PAYMENTS', r.payment)], 'Payment undone') });
function payForm(l, r) {
  const emi = l.direction === 'Card EMI', mine = l.direction === 'I owe', payer = l.via || l.person;
  formDialog({
    title: `${l.name}, month ${r.no} of ${l.months}`, action: emi ? 'Add to dues' : 'Mark paid',
    intro: emi ? `Adds this instalment to what ${l.person} owes you.` : `Principal ${money(r.principal)}, interest ${money(r.interest)}. Due ${fmtDate(r.due)}.`,
    fields: [amount(r.total), emi ? { name: 'bill', label: 'Add to', type: 'select', options: billOptions(r.due.slice(0, 7)), value: r.due.slice(0, 7) } : date(),
      ...(emi ? [] : [{ ...acctField(mine ? 'Paid from' : 'Received in'), hint: mine ? undefined : `If ${payer || 'your friend'} pays this together with their card dues, don't record it here again.` }])],
    submit: (v) => {
      const a = positive(v.amount), desc = `${l.name} ${r.no}/${l.months}`;
      const ch = [add('APP_LOAN_PAYMENTS', { loanId: l.id, no: r.no, date: v.date || today(), amount: a })];
      if (emi) ch.push(add('APP_SHARED', { entryId: uid('e'), date: today(), bill: v.bill, desc, type: 'EMI', person: l.person, amount: a }));
      else ch.push(...bank(v.account, v.date, mine ? -a : a, desc));
      return commit(ch, emi ? 'Added to dues' : 'Marked paid');
    },
  });
}
// Balances kept in the sheet's own JS LOAN and JS OTHER ASSETS tabs
function ledgerDetail(tab, l) {
  const mine = tab === 'JS LOAN', rows = (mine ? m.loanRows : m.assetRows).filter((x) => x.id === l.id).reverse();
  const form = (label, sign, desc) => formDialog({
    title: `${nice(l.id)}: ${label.toLowerCase()}`, fields: [amount(), date(), { name: 'desc', label: 'Note', value: desc }, acctField(sign > 0 ? 'Received in' : 'Paid from')],
    submit: (v) => { const a = positive(v.amount); return commit([ledger(tab, l.id, v.date, sign * a, v.desc), ...bank(v.account, v.date, mine ? -a : sign * a, `${nice(l.id)}: ${v.desc}`)], 'Entry saved'); },
  });
  openDialog(h('div.pad', {}, h('h2', {}, nice(l.id)), h('p', {}, mine ? 'You owe ' : 'Owes you ', h('strong', {}, money(l.owed))),
    h('div.acts', {}, mine ? h('button.btn.main', { onclick: () => form('Repayment', -1, 'Repayment') }, 'Record repayment') : h('button.btn.main', { onclick: () => form('Money back', 1, 'Received') }, 'Got money back'),
      mine ? h('button.btn', { onclick: () => interestForm(l) }, 'Add interest or fee') : h('button.btn', { onclick: () => form('Gave more', -1, 'Loan given') }, 'Gave more'), h('button.btn', { onclick: closeDialog }, 'Close')),
    h('ul.rows', {}, rows.map((x) => line(h('span', {}, x.desc || 'No note', h('small.soft', {}, ` ${fmtDate(x.date)}`)), money(x.in + x.out))))));
}
const interestForm = (l) => formDialog({ title: `${nice(l.id)}: interest or fee`, fields: [amount(), date(), { name: 'desc', label: 'Note', value: 'Interest' }], submit: (v) => commit([ledger('JS LOAN', l.id, v.date, positive(v.amount), v.desc)], 'Entry saved') });

/* ---------- forms: plans, gold, routine, cards ---------- */
const goalForm = (g = {}) => formDialog({
  title: g.id ? 'Edit goal' : 'New savings goal',
  fields: [{ name: 'name', label: 'Saving for', value: g.name }, { name: 'target', label: 'Target (₹)', type: 'number', value: g.target }, { name: 'by', label: 'Needed by', type: 'date', value: g.by, optional: true }, { name: 'account', label: 'Kept in', value: g.account, optional: true }, { name: 'note', label: 'Note', value: g.note, optional: true }],
  submit: (v) => { positive(v.target); return commit([g.id ? change('APP_GOALS', g, v) : add('APP_GOALS', { ...v, status: 'Active' })], 'Goal saved'); },
  remove: g.id && (() => commit([drop('APP_GOALS', g), ...g.log.map((x) => drop('APP_GOAL_LOG', x))], 'Goal deleted')),
});
const saveForm = (g) => formDialog({
  title: `Add to ${g.name}`, fields: [{ ...amount(), hint: 'Use a minus sign if you took money out.' }, date(), { ...acctField('Paid from'), hint: 'Choose an account only if the money left it.' }],
  submit: (v) => { if (!v.amount) throw new Error('Enter an amount.'); return commit([add('APP_GOAL_LOG', { goalId: g.id, date: v.date, amount: v.amount }), ...bank(v.account, v.date, -v.amount, `Savings: ${g.name}`)], 'Savings updated'); },
});
const goldForm = () => formDialog({
  title: 'Gold bought', fields: [amount(), { name: 'rate', label: '22K rate per gram (₹)', type: 'number' }, { name: 'grams', label: 'Grams credited', type: 'number', optional: true, hint: 'Leave empty to use amount ÷ rate.' }, { name: 'scheme', label: 'Scheme or shop', value: m.gold.at(-1)?.date ? m.gold.at(-1).scheme : 'Current scheme' }, date(), acctField('Paid from')],
  live: (v) => (v.amount > 0 && v.rate > 0 ? h('p', {}, `${(v.grams || v.amount / v.rate).toFixed(3)} grams`) : h('p.soft', {}, 'Grams will show here.')),
  submit: (v) => { const a = positive(v.amount); positive(v.rate); return commit([add('APP_GOLD', { date: v.date, scheme: v.scheme, rate: v.rate, amount: a, grams: v.grams || Math.round((a / v.rate) * 1000) / 1000 }), ...bank(v.account, v.date, -a, 'Gold investment')], 'Gold saved'); },
});
const planForm = () => formDialog({
  title: 'Planned expense', fields: [{ name: 'title', label: 'What for' }, amount(), date(undefined, 'Planned date'), { name: 'desc', label: 'Note', optional: true }],
  submit: (v) => commit([{ op: 'append', tab: 'PLANNED EXPENSES', rows: [[v.title, -positive(v.amount), { d: v.date }, 'Not Yet', v.desc]] }], 'Planned expense saved'),
});
const settleForm = (p) => formDialog({
  title: `Settle ${p.title}`, fields: [amount(Math.abs(p.amount) || ''), date(), acctField('Paid from')], action: 'Mark settled',
  submit: (v) => commit([{ op: 'set', tab: 'PLANNED EXPENSES', row: p.row, expect: [0, p.title], cells: { 1: -Math.abs(v.amount), 3: 'Yes' } }, ...bank(v.account, v.date, -positive(v.amount), p.title)], 'Marked settled'),
});
const every = (n) => (n === 1 ? 'Every month' : `Every ${n} months`);
const routineForm = (r = {}) => formDialog({
  title: r.id ? 'Edit routine' : 'New routine',
  fields: [{ name: 'name', label: 'What', value: r.name }, { name: 'amount', label: 'Usual amount (₹)', type: 'number', value: r._amount, optional: true, hint: 'Leave empty if it changes each time.' }, { name: 'every', label: 'Repeats', type: 'select', value: String(r.every || 1), options: [1, 2, 3, 6, 12].map((n) => [String(n), every(n)]) }, { name: 'next', label: 'Next due', type: 'date', value: r.next, optional: !!r.id },
    { name: 'account', label: 'Usually paid from', type: 'select', optional: true, value: r.account, options: [['', 'Ask me each time'], ...accounts()] }, { name: 'status', label: 'Status', type: 'select', value: r.status || 'Active', options: [['Active', 'Active'], ['Paused', 'Paused']] }, { name: 'note', label: 'Note', value: r.note, optional: true }],
  submit: (v) => commit([r.id ? change('APP_ROUTINE', r, v) : add('APP_ROUTINE', v)], 'Routine saved'),
  remove: r.id && (() => commit([drop('APP_ROUTINE', r)], 'Routine deleted')),
});
const doneForm = (r) => {
  const next = addMonths(r.next, r.every || 1);
  formDialog({
    title: `${r.name}: done`, intro: `Next one will be due ${fmtDate(next)}.`, action: 'Mark done', fields: [amount(r._amount), date(), acctField('Paid from', r.account)],
    submit: (v) => { const a = positive(v.amount); return commit([add('APP_ROUTINE_LOG', { routineId: r.id, due: r.next, date: v.date, amount: a, account: v.account }), change('APP_ROUTINE', r, { next }), ...bank(v.account, v.date, -a, r.name)], `${r.name} done`); },
  });
};
const cardForm = (c = {}) => formDialog({
  title: c.id ? c.name : 'New card', intro: 'Benefits come from the CC Benefit tab. The name must match the card name written there.',
  fields: [{ name: 'name', label: 'Card name', value: c.name }, { name: 'last4', label: 'Last 4 digits', value: c.last4, optional: true }, { name: 'pointValue', label: 'What one reward point is worth (₹)', type: 'number', value: c.pointValue ?? 0.25, hint: 'Decides which card ranks first.' }, { name: 'dueDay', label: 'Bill due day', type: 'number', value: c._dueDay, optional: true }],
  submit: (v) => { if (v.last4 && !/^\d{4}$/.test(v.last4)) throw new Error('Enter only the last 4 digits.'); return commit([c.id ? change('APP_CARDS', c, v) : add('APP_CARDS', v)], 'Card saved'); },
  remove: c.id && (() => commit([drop('APP_CARDS', c)], 'Card removed')),
});
const billForm = (paying) => formDialog({
  title: paying ? 'Pay a card bill' : 'Add a card bill',
  fields: [{ name: 'card', label: 'Card', type: 'select', options: m.bills.map((b) => [b.id, `${nice(b.id)}${b.due ? ` (${money(b.due)} due)` : ''}`]), value: m.bills.find((b) => b.due)?.id }, amount(), date(undefined, paying ? 'Paid on' : 'Due date'), ...(paying ? [acctField('Paid from')] : [])],
  submit: (v) => { const a = positive(v.amount); return commit([ledger('BILL', v.card, v.date, paying ? a : -a, paying ? 'Bill paid' : 'Card bill'), ...(paying ? bank(v.account, v.date, -a, `CC Bill - ${nice(v.card)}`) : [])], paying ? 'Bill payment saved' : 'Bill saved'); },
});

const menu = () => {
  const go = (label, fn) => h('li', {}, h('button.row', { onclick: fn }, h('span', {}, label), h('span.soft', { 'aria-hidden': 'true' }, '›')));
  openDialog(h('div.pad', {}, h('h2', {}, 'Add'), h('ul.rows', {}, go('Money spent', () => entryForm(-1)), go('Money received', () => entryForm(1)), go('Shared card spend', sharedForm), m.people.length > 0 && go('Friend paid me back', () => receivedForm()),
    go('Move between accounts', transferForm), go('Gold bought', goldForm), go('Planned expense', planForm), go('New loan or schedule', () => loanForm())), h('div.acts', {}, h('button.btn', { onclick: closeDialog }, 'Close'))));
};

/* ---------- screens ---------- */
// "RP 3 per 100 Rs", "2 per Quarter", "1.5%". A count above 1000 is a date the sheet made out of text like 24/7.
const quota = (b) => {
  const n = typeof b.count === 'number' ? (b.count > 0 && b.count < 1 ? `${r2(b.count * 100)}%` : b.count > 1000 ? '' : String(b.count)) : b.count;
  return [n, /^(ongoing)?$/i.test(b.per) ? '' : n ? `per ${b.per}` : b.per].filter(Boolean).join(' ');
};
const item = (title, sub, right, onclick, cls) => h('li', {}, h(onclick ? 'button.row' : 'div.row', { onclick }, h('span', {}, title, sub && h('small', {}, sub)), h('strong' + (cls || ''), {}, right)));
const btn = (label, onclick, cls = '') => h('button.btn' + cls, { onclick }, label);
const empty = (t) => h('p.soft', {}, t);

const dueAction = (d) => (d.kind === 'routine' ? () => doneForm(d.ref) : d.kind === 'loan' ? () => payForm(d.ref, d.inst) : () => settleForm(d.ref));
function dueCard() {
  const undated = m.routine.filter((r) => !r.next && r.status !== 'Paused');
  return h('section.card.span', {}, h('h2', {}, 'Due in the next 5 weeks'), m.due.length ? h('ul.rows', {}, m.due.map((d) => h('li', {}, h('button.row', { onclick: dueAction(d) },
    h('span', {}, d.title, d.kind === 'loan' && ` ${d.inst.no}/${d.ref.months}`, h('small', {}, fmtDate(d.date), d.kind === 'loan' && { 'Owed to me': `, collect${d.ref.via ? ' from ' + d.ref.via : ''}`, 'Card EMI': `, add to ${d.ref.person}'s dues`, 'I owe': ', you pay' }[d.ref.direction])),
    h('span', {}, h('strong', {}, d.amount === null ? 'Enter amount' : money(d.amount)), d.date < m.now && h('div', {}, h('span.tag.late', {}, 'Overdue'))))))) : empty('Nothing is due.'),
  undated.length > 0 && h('div.note', {}, `${undated.length} routine ${undated.length === 1 ? 'item needs' : 'items need'} a due date.`, btn('Set dates', () => go('routine'), '.small')));
}
const screens = {
  home: () => {
    const stale = m.lastEntry && m.lastEntry < addDays(m.now, -14);
    return [stale && h('div.note.span', {}, `Your last bank entry is from ${fmtDate(m.lastEntry)}, so the balance below is out of date.`, btn('Set actual balances', balancesForm, '.small')),
      h('section.card.hero.span', {}, h('h2', {}, 'Free to spend'), h('p.big', {}, money(m.free, 0)), h('dl', {}, h('dt', {}, 'Cash and bank'), h('dd', {}, money(m.cash)), h('dt', {}, 'Keep as minimum balance'), h('dd', {}, money(-m.minimum)), h('dt', {}, 'Planned expenses'), h('dd', {}, money(m.plannedOpen)))),
      h('div.two.span', {}, h('button.card.stat', { onclick: () => go('people') }, h('span.soft', {}, 'Owed to me'), h('b.in', {}, money(m.owedTotal, 0)), h('span.soft', {}, `Card dues ${money(m.sharedOwed, 0)}`)), h('button.card.stat', { onclick: () => go('loans') }, h('span.soft', {}, 'I owe'), h('b.out', {}, money(m.oweTotal, 0)), h('span.soft', {}, 'Loans'))),
      dueCard()];
  },
  money: () => {
    const q = search.toLowerCase(), hit = m.cb.map((x, i) => ({ ...x, i })).filter((x) => !q || (x.desc + ' ' + x.id).toLowerCase().includes(q)).sort((a, b) => b.date.localeCompare(a.date) || b.i - a.i);
    const box = h('input', { type: 'search', value: search, placeholder: 'Search, e.g. Fastag or HDFC', 'aria-label': 'Search entries', onchange: (e) => { search = e.target.value.trim(); render(); } });
    return [h('section.card', {}, h('h2', {}, 'Accounts'), h('ul.rows', {}, m.accounts.filter((a) => a.balance || a.min || m.cb.some((x) => x.id === a.id && x.in + x.out)).map((a) => item(nice(a.id), a.min ? `Keep ${money(a.min)}` : '', money(a.balance), null, a.balance < a.min ? '.out' : ''))), h('div.acts', {}, btn('Set actual balances', balancesForm), btn('Move money', transferForm))),
      h('section.card', {}, h('h2', {}, 'Entries'), h('div.field', {}, box), h('p.soft', {}, q ? `${hit.length} found, net ${money(hit.reduce((s, x) => s + x.in + x.out, 0))}` : 'Latest 60'), h('ul.rows', {}, hit.slice(0, 60).map((x) => item(x.desc || 'No description', `${fmtDate(x.date)}, ${nice(x.id)}`, money(x.in + x.out), null, x.in + x.out > 0 ? '.in' : ''))))];
  },
  people: () => {
    const p = m.people.find((x) => x.name === person), rows = m.shared.filter((x) => !p || x.person === p.name);
    return [h('div.pick.span', {}, [null, ...m.people].map((x) => h('button', { 'aria-pressed': String((x?.name || '') === (p?.name || '')), onclick: () => { person = x?.name || ''; render(); } }, x ? x.name : 'Everyone'))),
      h('section.card', {}, h('h2', {}, p ? `${p.name} owes for card spends` : 'Owed for card spends'), h('p.stat', {}, h('b.in', {}, money(p ? p.owes : m.sharedOwed))), !p && h('ul.rows', {}, m.people.map((x) => item(x.name, '', money(x.owes), () => { person = x.name; render(); }))),
        h('div.acts', {}, btn('Add shared spend', sharedForm, '.main'), m.people.length > 0 && btn('Friend paid me', () => receivedForm(p?.name)), p && btn('Send statement', () => shareStatement(p)))),
      h('section.card', {}, h('h2', {}, 'Money I lent'), h('ul.rows', {}, m.friendLoans.filter((l) => l.owed).map((l) => item(nice(l.id), '', money(l.owed), () => ledgerDetail('JS OTHER ASSETS', l))), m.loans.filter((l) => l.direction === 'Owed to me' && l.status !== 'Closed').map((l) => item(l.name, l.via ? `Collected by ${l.via}` : l.person, money(l.outstanding), () => loanDetail(l))))),
      h('section.card.span', {}, h('h2', {}, 'Card spends by bill'), !rows.length && empty('No shared spends yet.'), [...m.billMonths].reverse().map((b) => {
        const list = rows.filter((x) => x.bill === b); if (!list.length) return null;
        const upto = r2(rows.filter((x) => x.bill <= b && x.person !== ME).reduce((s, x) => s + x.amount, 0));
        return h('div.field', {}, h('div.row', {}, h('h3', {}, `${fmtMonth(b)} bill`), h('strong', {}, `Due ${money(upto)}`)), h('ul.rows', {}, list.map((x) => item(x.desc, [!p && x.person, x.date && fmtDate(x.date), x.card].filter(Boolean).join(', '), money(x.amount), () => sharedEdit(x), x.amount < 0 ? '.in' : ''))));
      }))];
  },
  loans: () => {
    const block = (title, dir, extra = []) => { const l = m.loans.filter((x) => x.direction === dir && x.status !== 'Closed'); return (l.length || extra.length) ? h('section.card', {}, h('h2', {}, title), h('ul.rows', {}, extra, l.map((x) => item(x.name, x.error ? x.error : dir === 'Planning' ? `${x.months} months, not counted` : x.nextRow ? `Next ${fmtDate(x.nextRow.due)}: ${money(x.nextRow.total)}` : 'Fully paid', x.error ? 'Fix' : money(dir === 'Planning' ? x.principal : x.outstanding), () => loanDetail(x))))) : null; };
    return [h('div.acts.span', {}, btn('New loan or schedule', () => loanForm(), '.main')),
      block('Loans I owe', 'I owe', m.bankLoans.filter((l) => l.owed).map((l) => item(nice(l.id), 'From JS LOAN tab', money(l.owed), () => ledgerDetail('JS LOAN', l)))),
      block('Loans I gave', 'Owed to me', m.friendLoans.filter((l) => l.owed).map((l) => item(nice(l.id), 'No interest', money(l.owed), () => ledgerDetail('JS OTHER ASSETS', l)))),
      block('Friends\' EMIs on my cards', 'Card EMI'), block('Saved calculations', 'Planning')];
  },
  plans: () => {
    const open = m.planned.filter((p) => !p.done), schemes = [...new Set(m.gold.map((g) => g.scheme))], g = m.gold.reduce((a, x) => ({ a: a.a + x.amount, g: a.g + x.grams }), { a: 0, g: 0 });
    return [h('section.card', {}, h('h2', {}, 'Savings goals'), m.goals.length ? m.goals.filter((x) => x.status !== 'Closed').map((x) => h('div.field', {}, h('button.row', { onclick: () => goalForm(x) }, h('span', {}, x.name, h('small', {}, [x.account, x.by && `by ${fmtDate(x.by)}`].filter(Boolean).join(', '))), h('strong', {}, `${money(x.saved, 0)} of ${money(x.target, 0)}`)), h('progress', { max: x.target, value: String(Math.max(0, x.saved)), 'aria-label': `${x.name} saved` }), x.by && x.saved < x.target && x.by > m.now && h('p.soft', {}, `Save ${money(Math.ceil((x.target - x.saved) / Math.max(1, Math.round((toSerial(x.by) - toSerial(m.now)) / 30.4))), 0)} a month to get there.`), btn('Add money', () => saveForm(x), '.small'))) : empty('No goals yet.'), h('div.acts', {}, btn('New goal', () => goalForm(), '.main'))),
      h('div.cards', {}, h('section.card', {}, h('h2', {}, 'Gold'), m.gold.length ? h('ul.rows', {}, line('Total bought', `${g.g.toFixed(3)} g`), line('Invested', money(g.a)), line('Average rate', `${money(g.a / g.g, 0)} per g`), schemes.length > 1 && schemes.map((s) => line(s, `${m.gold.filter((x) => x.scheme === s).reduce((a, x) => a + x.grams, 0).toFixed(3)} g`))) : empty('No gold recorded yet.'), h('div.acts', {}, btn('Gold bought', goldForm))),
        h('section.card', {}, h('h2', {}, 'Planned expenses'), open.length ? h('ul.rows', {}, open.map((p) => item(p.title, [p.date && fmtDate(p.date), p.desc].filter(Boolean).join(', '), money(-p.amount), () => settleForm(p)))) : empty('Nothing planned.'), h('div.acts', {}, btn('Plan an expense', planForm))))];
  },
  routine: () => [h('section.card.span', {}, h('h2', {}, 'Routine payments'), h('p.soft', {}, `About ${money(m.routine.filter((r) => r.status !== 'Paused').reduce((s, r) => s + r.amount / (r.every || 1), 0), 0)} a month, counting only items with an amount.`),
    h('ul.rows', {}, [...m.routine].sort((a, b) => (a.next || '9').localeCompare(b.next || '9')).map((r) => h('li', {}, h('div.row', {}, h('button.row', { onclick: () => routineForm(r) }, h('span', {}, r.name, h('small', {}, [every(r.every || 1), r.status === 'Paused' ? 'paused' : r.next ? `next ${fmtDate(r.next)}` : 'no date set', r.last && `last paid ${fmtDate(r.last.date)}`, r.note].filter(Boolean).join(', ')))), h('span', {}, h('strong', {}, r._amount === '' ? 'No amount' : money(r.amount)), ' ', r.next && r.status !== 'Paused' ? btn('Done', () => doneForm(r), '.small') : btn('Set date', () => routineForm(r), '.small')))))), h('div.acts', {}, btn('New routine', () => routineForm(), '.main')))],
  cards: () => {
    const best = bestCards(m, spendType);
    return [h('section.card.span', {}, h('h2', {}, 'Which card should I use?'), h('label.field', {}, h('span', {}, 'I am paying for'), h('select', { onchange: (e) => { spendType = e.target.value; render(); } }, SPEND_TYPES.map((t) => h('option', { value: t, selected: t === spendType }, t)))),
      best.length ? h('ul.rows', {}, best.map((b, i) => item(b.card.name, `${b.benefit.use}${quota(b.benefit) && `: ${quota(b.benefit)}`}${b.benefit.terms ? `. ${b.benefit.terms}` : ''}`, b.back === null ? '' : `${b.back.toFixed(2)}% back`, null, i === 0 && b.back ? '.in' : ''))) : empty('Your CC Benefit tab has nothing for this.'), h('p.soft', {}, 'Percentages depend on what a point is worth. Tap a card below to change that.')),
      h('section.card', {}, h('h2', {}, 'Card bills'), m.bills.some((b) => b.due) ? h('ul.rows', {}, m.bills.filter((b) => b.due).map((b) => item(nice(b.id), '', money(b.due)))) : empty('No unpaid bills recorded.'), h('div.acts', {}, btn('Add bill', () => billForm(false)), btn('Pay bill', () => billForm(true)))),
      h('section.card', {}, h('h2', {}, 'My cards'), h('ul.rows', {}, m.cards.map((c) => item(c.name + (c.last4 ? ` ••${c.last4}` : ''), `Point worth ₹${c.pointValue}. ${c.benefits.length} benefits`, '', () => cardForm(c)))), h('div.acts', {}, btn('Add card', () => cardForm()))),
      ...m.cards.map((c) => h('section.card', {}, h('h2', {}, c.name), h('ul.rows', {}, c.benefits.map((b) => item(b.use, b.terms, quota(b)))))) ];
  },
  settings: () => [h('section.card', {}, h('h2', {}, 'Your data'), h('p.soft', {}, store instanceof GoogleStore ? 'Everything is saved in your Google Sheet. This website stores nothing.' : 'This is made-up sample data. Changes disappear when you close the page.'), h('div.acts', {}, store.url && h('button.btn', { onclick: () => window.open(store.url, '_blank', 'noopener') }, 'Open the sheet'), btn('Refresh', () => reload().then(() => toast('Up to date'), fail)))),
    store instanceof GoogleStore && h('section.card', {}, h('h2', {}, 'Use on another device'), h('p.soft', {}, 'Open this link on your phone to connect it to the same sheet. You still sign in with Google there. Then use Share, Add to Home Screen.'), h('div.acts', {}, btn('Copy setup link', async () => { await navigator.clipboard.writeText(`${location.origin}${location.pathname}#setup=${store.cfg.sheetId}`); toast('Setup link copied'); }))),
    h('section.card', {}, h('h2', {}, 'Connection'), h('div.acts', {}, store instanceof GoogleStore ? btn('Sign out on this device', () => { sessionStorage.clear(); localStorage.clear(); location.reload(); }, '.bad') : btn('Connect my sheet', () => { location.href = location.pathname; }, '.main')))],
  more: () => [h('section.card.span', {}, h('ul.rows', {}, [['plans', 'Savings, gold and planned expenses'], ['routine', 'Routine payments'], ['cards', 'Cards and benefits'], ['settings', 'Settings']].map(([k, t]) => h('li', {}, h('button.row', { onclick: () => go(k) }, h('span', {}, t), h('span.soft', { 'aria-hidden': 'true' }, '›'))))))],
};
const TITLES = { home: 'Home', money: 'Money', people: 'People', loans: 'Loans', plans: 'Plans', routine: 'Routine', cards: 'Cards', settings: 'Settings', more: 'More' };
function go(v) { view = v; if (location.hash !== '#' + v) history.pushState(null, '', '#' + v); render(); scrollTo(0, 0); }
addEventListener('popstate', () => { const v = location.hash.slice(1); if (m) { view = screens[v] ? v : 'home'; closeDialog(); render(); } });

function render() {
  const narrow = ['plans', 'routine', 'cards', 'settings'].includes(view) ? 'more' : view;
  const nav = (k, cls) => h('button' + cls, { 'aria-current': (cls === '.wide' ? view : narrow) === k ? 'page' : null, onclick: () => go(k) }, TITLES[k]);
  $app.replaceChildren(h('main.shell', {}, h('header.top', {}, h('h1', {}, TITLES[view]), store instanceof MemoryStore && h('span.tag', {}, 'Sample data')),
    missing.length > 0 && missingNote(), h('div.cards.grid', {}, screens[view]())),
  h('button.fab', { onclick: menu }, '+ Add'),
  h('nav', { 'aria-label': 'Main' }, ['home', 'money', 'people', 'loans'].map((k) => nav(k, '')), nav('more', '.narrow'), ['plans', 'routine', 'cards', 'settings'].map((k) => nav(k, '.wide'))));
}
function missingNote() {
  const own = missing.filter((x) => APP_TABS[x]), old = missing.filter((x) => !APP_TABS[x]);
  return h('div.note', {}, old.length ? `This sheet has no ${old.join(', ')} tab, so those figures are empty.` : 'The app needs a few new tabs in your sheet. Your existing tabs are not changed.', own.length > 0 && btn('Create tabs', async (e) => { e.target.disabled = true; try { await store.createTabs(own); await reload(); } catch (x) { fail(x); render(); } }, '.small'));
}
function fail(e) {
  if (e instanceof AuthError) return welcome('Your Google session ended. Sign in to continue.');
  if (m) return toast(e.message);
  $app.replaceChildren(h('main.shell', {}, h('section.card', {}, h('h1', {}, 'Could not open your sheet'), h('p.err', {}, e.message), h('div.acts', {}, btn('Try again', () => location.reload(), '.main'), btn('Change sheet', () => { localStorage.removeItem('sheetId'); location.reload(); })))));
}

/* ---------- start ---------- */
const cfg = () => ({ clientId: CLIENT_ID || localStorage.getItem('clientId') || '', sheetId: localStorage.getItem('sheetId') || '' });
const sheetIdFrom = (s) => s.match(/\/d\/([\w-]{20,})/)?.[1] || (/^[\w-]{20,}$/.test(s) ? s : '');
function welcome(msg) {
  const c = cfg(), err = h('p.err', { role: 'alert' });
  const sheet = h('input', { value: c.sheetId, autocomplete: 'off' }), client = h('input', { value: c.clientId, autocomplete: 'off' });
  $app.replaceChildren(h('main.shell', {}, h('section.card', {}, h('h1', {}, 'Kanakku'), h('p.soft', {}, 'Your money, loans, shared spends and routine, kept in your own Google Sheet.'), msg && h('p', {}, msg),
    !c.sheetId && h('label.field', {}, h('span', {}, 'Link to your Google Sheet'), sheet), !CLIENT_ID && !c.clientId && h('label.field', {}, h('span', {}, 'Google client ID'), client, h('small', {}, 'From the setup guide in the README.')), err,
    h('div.acts', {}, h('button.btn.main', { onclick: () => {
      const id = sheetIdFrom(sheet.value.trim()), cl = client.value.trim();
      if (!id) { err.textContent = 'Paste the full link of your Google Sheet.'; return; }
      if (!/\.apps\.googleusercontent\.com$/.test(cl)) { err.textContent = 'The client ID should end in .apps.googleusercontent.com.'; return; }
      localStorage.setItem('sheetId', id); if (!CLIENT_ID) localStorage.setItem('clientId', cl);
      GoogleStore.signIn(cl);
    } }, 'Sign in with Google'), btn('Look around with sample data', () => { location.search = '?demo'; })))));
}
const ERR = { access_denied: 'Google sign-in was cancelled or this account is not allowed.', scope_missing: 'Tick the box that lets Kanakku edit your Google Sheets, then sign in again.', state_mismatch: 'That sign-in did not start on this device. Try again.' };

async function start() {
  if (screens[location.hash.slice(1)]) view = location.hash.slice(1);
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (params.has('demo')) { store = new MemoryStore((await import('./demo.js')).demoData()); return reload(); }
  if (local && params.has('fixture')) { store = new MemoryStore(await (await fetch('local/fixture.json')).json()); return reload(); }
  const setup = location.hash.match(/^#setup=([\w-]{20,})$/);
  if (setup) {
    // A setup link must never silently point an already connected device at a different sheet.
    const now = localStorage.getItem('sheetId');
    if (!now || now === setup[1] || confirm('This link connects Kanakku to a different Google Sheet. Continue only if you made this link yourself.')) localStorage.setItem('sheetId', setup[1]);
    history.replaceState(null, '', location.pathname); }
  const error = GoogleStore.finishSignIn(), c = cfg();
  if (!c.clientId || !c.sheetId) return welcome();
  if (!GoogleStore.token()) {
    if (error || !localStorage.getItem('signedIn')) { localStorage.removeItem('signedIn'); return welcome(ERR[error] || ''); }
    return GoogleStore.signIn(c.clientId, true);
  }
  localStorage.setItem('signedIn', '1');
  store = new GoogleStore(c);
  const pending = JSON.parse(sessionStorage.getItem('pending') || 'null');
  sessionStorage.removeItem('pending');
  if (pending) { try { await store.commit(pending.changes); toast(pending.done); } catch (e) { toast('Your last change was not saved. ' + e.message); } }
  return reload();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !(store instanceof GoogleStore) || !m || document.getElementById('sheet').open) return;
  if (GoogleStore.minutesLeft() < 5) GoogleStore.signIn(store.cfg.clientId, true);
  else if (Date.now() - loadedAt > 180000) reload().catch(fail);
});
start().catch(fail);
