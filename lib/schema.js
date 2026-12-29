// Tabs that already exist in the sheet: the app reads them and only ever adds or updates single rows.
export const SHEET_TABS = {
  CB: 'A:E', 'JS LOAN': 'A:E', 'JS OTHER ASSETS': 'A:E', BILL: 'A:E',
  'PLANNED EXPENSES': 'A:E', 'Valid Value': 'A:L', 'CC Benefit': 'A:E',
};
// Tabs owned by the app. [key, column heading, kind]; column A is always the row id.
const t = (...cols) => [['id', 'ID', 'text'], ...cols];
export const APP_TABS = {
  APP_LOANS: t(['name', 'Name', 'text'], ['direction', 'Direction', 'text'], ['person', 'Person', 'text'], ['via', 'Collected by', 'text'],
    ['principal', 'Principal', 'num'], ['method', 'Interest method', 'text'], ['rate', 'Rate', 'num'], ['rateUnit', 'Rate unit', 'text'],
    ['months', 'Months', 'num'], ['firstDue', 'First due', 'date'], ['gst', 'GST % on interest', 'num'], ['fee', 'Processing fee', 'num'],
    ['roundUp', 'Round up to', 'num'], ['plan', 'Principal plan', 'text'], ['status', 'Status', 'text'], ['note', 'Note', 'text']),
  APP_LOAN_PAYMENTS: t(['loanId', 'Loan ID', 'text'], ['no', 'Month no', 'num'], ['date', 'Date', 'date'], ['amount', 'Amount', 'num'], ['note', 'Note', 'text']),
  APP_SHARED: t(['entryId', 'Entry ID', 'text'], ['date', 'Date', 'date'], ['bill', 'Bill month', 'month'], ['desc', 'Description', 'text'],
    ['type', 'Type', 'text'], ['card', 'Card', 'text'], ['person', 'Person', 'text'], ['amount', 'Amount', 'num'], ['note', 'Note', 'text']),
  APP_GOALS: t(['name', 'Name', 'text'], ['target', 'Target', 'num'], ['by', 'Target date', 'date'], ['account', 'Kept in', 'text'], ['status', 'Status', 'text'], ['note', 'Note', 'text']),
  APP_GOAL_LOG: t(['goalId', 'Goal ID', 'text'], ['date', 'Date', 'date'], ['amount', 'Amount', 'num'], ['note', 'Note', 'text']),
  APP_GOLD: t(['date', 'Date', 'date'], ['scheme', 'Scheme', 'text'], ['rate', 'Rate per gram', 'num'], ['amount', 'Amount', 'num'], ['grams', 'Grams', 'num'], ['note', 'Note', 'text']),
  APP_ROUTINE: t(['name', 'Name', 'text'], ['amount', 'Amount', 'num'], ['every', 'Every months', 'num'], ['next', 'Next due', 'date'], ['account', 'Pay from', 'text'], ['status', 'Status', 'text'], ['note', 'Note', 'text']),
  APP_ROUTINE_LOG: t(['routineId', 'Routine ID', 'text'], ['due', 'Due', 'date'], ['date', 'Paid on', 'date'], ['amount', 'Amount', 'num'], ['account', 'Paid from', 'text']),
  APP_CARDS: t(['name', 'Card', 'text'], ['last4', 'Last 4', 'text'], ['pointValue', 'Rupees per point', 'num'], ['statementDay', 'Statement day', 'num'], ['dueDay', 'Due day', 'num'], ['note', 'Note', 'text']),
};
export const header = (tab) => APP_TABS[tab].map((c) => c[1]);
export const toRow = (tab, o) => APP_TABS[tab].map(([k, , kind]) => {
  const v = o[k];
  if (v === undefined || v === null || v === '') return '';
  return kind === 'date' ? { d: v } : kind === 'num' ? Number(v) : String(v);
});
