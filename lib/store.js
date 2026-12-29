import { SHEET_TABS, APP_TABS, header } from './schema.js';
import { toSerial } from './util.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets/';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const col = (n) => String.fromCharCode(64 + n);
const quoted = (tab) => `'${tab.replace(/'/g, "''")}'`;
export const rangeOf = (tab) => (SHEET_TABS[tab] ? `${quoted(tab)}!${SHEET_TABS[tab]}` : `${quoted(tab)}!A:${col(APP_TABS[tab].length)}`);
const blank = (r) => !r || r.every((c) => c === '' || c === null || c === undefined);

// A value is a string, a number, '' (empty) or { d: 'YYYY-MM-DD' }. Text is stored as text, never run as a formula.
export function cell(v) {
  if (v === '' || v === null || v === undefined) return {};
  if (typeof v === 'object') return { userEnteredValue: { numberValue: toSerial(v.d) }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'd"-"mmm"-"yyyy' } } };
  if (typeof v === 'number') return { userEnteredValue: { numberValue: v } };
  return { userEnteredValue: { stringValue: String(v) } };
}

/* Changes:
   { op:'append', tab, rows }                         add after the last used row
   { op:'set', tab, row, expect:[col,value], cells }  cells = { colIndex: value }
   { op:'delete', tab, row, expect }                  app tabs only
   Everything in one commit is saved together or not at all. `row` counts from 0 (0 = heading). */
export function buildRequests(changes, fresh, sheets) {
  const out = [], dels = [], next = {};
  for (const c of changes) {
    const rows = fresh[c.tab], info = sheets[c.tab];
    if (!rows || !info) throw new Error(`The sheet has no "${c.tab}" tab.`);
    if (c.op === 'append') {
      if (next[c.tab] === undefined) { let n = rows.length; while (n > 0 && blank(rows[n - 1])) n--; next[c.tab] = n; }
      const at = next[c.tab], end = at + c.rows.length;
      if (end > info.rowCount) { out.push({ appendDimension: { sheetId: info.sheetId, dimension: 'ROWS', length: end - info.rowCount + 50 } }); info.rowCount = end + 50; }
      // Dates carry their own format; other cells keep whatever format the sheet already has.
      c.rows.forEach((r, i) => r.forEach((v, j) => {
        if (v === '' || v === null || v === undefined) return;
        out.push(one(info.sheetId, at + i, j, v));
      }));
      next[c.tab] = end;
      continue;
    }
    const [k, want] = c.expect;
    if (String(rows[c.row]?.[k] ?? '') !== String(want)) throw new Error('This entry was changed or moved in the sheet. Refresh and try again.');
    if (c.op === 'set') for (const [j, v] of Object.entries(c.cells)) out.push(one(info.sheetId, c.row, Number(j), v));
    else if (c.op === 'delete' && APP_TABS[c.tab]) dels.push([info.sheetId, c.row]);
    else throw new Error('That change is not allowed.');
  }
  dels.sort((a, b) => b[1] - a[1]);
  for (const [sheetId, r] of dels) out.push({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: r, endIndex: r + 1 } } });
  return out;
}
const one = (sheetId, rowIndex, columnIndex, v) => {
  const x = cell(v);
  return { updateCells: { start: { sheetId, rowIndex, columnIndex }, rows: [{ values: [x] }], fields: x.userEnteredFormat ? 'userEnteredValue,userEnteredFormat.numberFormat' : 'userEnteredValue' } };
};

export class AuthError extends Error {}

export class GoogleStore {
  constructor(cfg) { this.cfg = cfg; this.label = 'Google Sheet'; }
  get url() { return `https://docs.google.com/spreadsheets/d/${this.cfg.sheetId}/edit`; }
  static token() {
    try { const t = JSON.parse(sessionStorage.getItem('token')); return t && t.exp > Date.now() + 60000 ? t.value : null; } catch { return null; }
  }
  static minutesLeft() { try { return (JSON.parse(sessionStorage.getItem('token')).exp - Date.now()) / 60000; } catch { return 0; } }
  static signIn(clientId, silent) {
    const state = crypto.randomUUID();
    sessionStorage.setItem('oauthState', state);
    const q = new URLSearchParams({ client_id: clientId, redirect_uri: location.origin + location.pathname, response_type: 'token', scope: SCOPE, state });
    if (silent) q.set('prompt', 'none');
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
  }
  // Reads Google's answer from the address bar, then removes it. Returns an error code, or null.
  static finishSignIn() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has('state') || !(q.has('access_token') || q.has('error'))) return null;
    const ok = q.get('state') === sessionStorage.getItem('oauthState');
    sessionStorage.removeItem('oauthState');
    history.replaceState(null, '', location.pathname + location.search);
    if (!ok) return 'state_mismatch';
    if (q.has('error')) return q.get('error');
    if (!(q.get('scope') || '').split(' ').includes(SCOPE)) return 'scope_missing';
    sessionStorage.setItem('token', JSON.stringify({ value: q.get('access_token'), exp: Date.now() + Number(q.get('expires_in')) * 1000 }));
    return null;
  }
  async call(path, body) {
    const token = GoogleStore.token();
    if (!token) throw new AuthError('Your Google session ended.');
    let res;
    try {
      res = await fetch(API + encodeURIComponent(this.cfg.sheetId) + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
    } catch { throw new Error('Could not reach Google Sheets. Check your connection and try again.'); }
    if (res.status === 401) { sessionStorage.removeItem('token'); throw new AuthError('Your Google session ended.'); }
    if (!res.ok) {
      const msg = (await res.json().catch(() => null))?.error?.message;
      if (res.status === 403) throw new Error(`Google refused access to the sheet. ${msg || ''}`);
      if (res.status === 404) throw new Error('No sheet was found at that link for this Google account.');
      throw new Error(msg || `Google Sheets returned error ${res.status}.`);
    }
    return res.json();
  }
  async meta() {
    const m = await this.call('?fields=sheets.properties(sheetId,title,gridProperties(rowCount))');
    return Object.fromEntries(m.sheets.map(({ properties: p }) => [p.title, { sheetId: p.sheetId, rowCount: p.gridProperties?.rowCount ?? 0 }]));
  }
  async values(tabs) {
    const q = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' });
    tabs.forEach((x) => q.append('ranges', rangeOf(x)));
    const res = await this.call('/values:batchGet?' + q);
    return Object.fromEntries(tabs.map((x, i) => [x, res.valueRanges[i].values || []]));
  }
  async load() {
    this.sheets = await this.meta();
    const all = [...Object.keys(SHEET_TABS), ...Object.keys(APP_TABS)];
    const data = await this.values(all.filter((x) => this.sheets[x]));
    return { data, missing: all.filter((x) => !this.sheets[x]) };
  }
  async commit(changes) {
    const tabs = [...new Set(changes.map((c) => c.tab))];
    const [sheets, fresh] = await Promise.all([this.meta(), this.values(tabs)]);
    await this.call(':batchUpdate', { requests: buildRequests(changes, fresh, sheets) });
  }
  async createTabs(tabs) {
    const id = () => Math.floor(Math.random() * 2e9) + 1;
    await this.call(':batchUpdate', { requests: tabs.flatMap((title) => tabRequests(title, id())) });
  }
}
export const tabRequests = (title, sheetId) => [
  { addSheet: { properties: { sheetId, title, gridProperties: { rowCount: 200, columnCount: APP_TABS[title].length, frozenRowCount: 1 } } } },
  { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values: header(title).map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }], fields: 'userEnteredValue,userEnteredFormat.textFormat.bold' } },
];

// Same behaviour in memory, used by the demo and the tests. It replays the exact Google requests.
export class MemoryStore {
  constructor(data) { this.data = data; this.label = 'Sample data'; this.url = ''; }
  info() { return Object.fromEntries(Object.keys(this.data).map((k, i) => [k, { sheetId: i, rowCount: Math.max(200, this.data[k].length) }])); }
  async load() {
    const all = [...Object.keys(SHEET_TABS), ...Object.keys(APP_TABS)];
    return { data: structuredClone(this.data), missing: all.filter((x) => !this.data[x]) };
  }
  async commit(changes) {
    const names = Object.keys(this.data), draft = structuredClone(this.data);
    for (const r of buildRequests(changes, draft, this.info())) {
      if (r.updateCells) {
        const { sheetId, rowIndex, columnIndex } = r.updateCells.start, t = draft[names[sheetId]];
        while (t.length <= rowIndex) t.push([]);
        const row = t[rowIndex], v = r.updateCells.rows[0].values[0].userEnteredValue;
        while (row.length <= columnIndex) row.push('');
        row[columnIndex] = v ? v.numberValue ?? v.stringValue : '';
      } else if (r.deleteDimension) draft[names[r.deleteDimension.range.sheetId]].splice(r.deleteDimension.range.startIndex, 1);
    }
    this.data = draft;
  }
  async createTabs(tabs) { tabs.forEach((x) => { this.data[x] = [header(x)]; }); }
}
