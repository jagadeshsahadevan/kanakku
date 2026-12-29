// Dates are plain 'YYYY-MM-DD' strings everywhere; Google Sheets stores them as day serials.
const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30);
const pad = (n) => String(n).padStart(2, '0');

export const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(String(v ?? '').replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const toSerial = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY);
};
export const toISO = (v) => {
  if (typeof v === 'number' && v > 0) return new Date(EPOCH + Math.floor(v) * DAY).toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
};
// Adds months, keeping the original day where the month is long enough (30 Jan -> 28 Feb -> 30 Mar).
export const addMonths = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = y * 12 + (m - 1) + n, yy = Math.floor(t / 12), mm = t - yy * 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${pad(mm + 1)}-${pad(Math.min(d, last))}`;
};
export const addDays = (iso, n) => toISO(toSerial(iso) + n);
export const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = (iso) => {
  if (!iso) return 'No date';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MON[m - 1]} ${y}`;
};
export const fmtMonth = (ym) => (/^\d{4}-\d{2}/.test(ym) ? `${MON[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : 'No month');
export const money = (n, dp) => {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  const opt = dp === 0 || Number.isInteger(r2(v)) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN', opt);
};
