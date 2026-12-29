import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleStore, AuthError, rangeOf } from '../lib/store.js';
import { SHEET_TABS, APP_TABS } from '../lib/schema.js';
import { build } from '../lib/model.js';
import { demoData } from '../demo.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const setup = () => {
  globalThis.sessionStorage = mem();
  sessionStorage.setItem('token', JSON.stringify({ value: 'tok', exp: Date.now() + 3e6 }));
  const data = demoData(), names = Object.keys(data), sent = [];
  globalThis.fetch = async (url, o) => {
    const u = new URL(url); sent.push({ u, o });
    assert.equal(u.origin, 'https://sheets.googleapis.com'); assert.equal(o.headers.Authorization, 'Bearer tok');
    const body = u.pathname.endsWith('/values:batchGet') ? { valueRanges: u.searchParams.getAll('ranges').map((r) => ({ values: data[names.find((n) => rangeOf(n) === r)] })) }
      : u.pathname.endsWith(':batchUpdate') ? {} : { sheets: names.map((title, i) => ({ properties: { title, sheetId: i, gridProperties: { rowCount: 100 } } })) };
    return { ok: true, status: 200, json: async () => body };
  };
  return sent;
};
test('loads every tab and saves in one request', async () => {
  const sent = setup(), s = new GoogleStore({ sheetId: 'x' }), r = await s.load();
  assert.deepEqual(r.missing, []); assert.equal(build(r.data).cash, 257650);
  await s.commit([{ op: 'append', tab: 'CB', rows: [['CASH', { d: '2027-01-01' }, '', -5, 'a']] }, { op: 'append', tab: 'BILL', rows: [['BLUE CARD', { d: '2027-01-01' }, 5, '', 'b']] }]);
  const posts = sent.filter((x) => x.o.method === 'POST'); assert.equal(posts.length, 1);
  assert.equal(JSON.parse(posts[0].o.body).requests[0].updateCells.start.rowIndex, 6);
});
test('an ended session asks for sign-in and forgets the token', async () => {
  setup(); globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(new GoogleStore({ sheetId: 'x' }).load(), AuthError);
  assert.equal(GoogleStore.token(), null);
});
test('sign-in answers are accepted only when this device started them', () => {
  setup(); sessionStorage.removeItem('token'); globalThis.history = { replaceState() {} };
  const scope = encodeURIComponent('https://www.googleapis.com/auth/spreadsheets');
  sessionStorage.setItem('oauthState', 'good');
  globalThis.location = { hash: `#access_token=a&state=bad&expires_in=3600&scope=${scope}`, pathname: '/', search: '' };
  assert.equal(GoogleStore.finishSignIn(), 'state_mismatch'); assert.equal(GoogleStore.token(), null);
  sessionStorage.setItem('oauthState', 'good'); location.hash = `#access_token=a&state=good&expires_in=3600&scope=${scope}`;
  assert.equal(GoogleStore.finishSignIn(), null); assert.equal(GoogleStore.token(), 'a');
});
