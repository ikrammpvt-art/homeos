import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPendingDeletions, applySheetDeletions } from '../server/sheetsDeletions.js';
import { visitLayout, DATA_START_ROW } from '../server/sheetsMirror.js';

// A pretend visit tab: two header rows, then one row per visit (PRN in column C, visit number in column N).
const TAB = 'Dr Example';
const spec = visitLayout(TAB);
const dataRow = (prn, visitNo, name) => {
  const row = Array(spec.totalColumns).fill('');
  row[2] = prn;
  row[13] = String(visitNo);
  row[4] = name;
  return row;
};

function fakeClient(initial) {
  const rows = initial.map(r => r.slice());
  const calls = { batch: [] };
  return {
    rows, calls,
    async readRows(_id, tab, { startRow }) {
      assert.equal(tab, TAB);
      return rows.slice(startRow - 1);
    },
    async info() { return { sheets: [{ title: TAB, sheetId: 77 }, { title: 'Patients', sheetId: 78 }] }; },
    async batchUpdate(_id, requests) {
      calls.batch.push(requests);
      for (const r of requests) {
        const { sheetId, dimension, startIndex, endIndex } = r.deleteDimension.range;
        assert.equal(sheetId, 77);
        assert.equal(dimension, 'ROWS');
        rows.splice(startIndex, endIndex - startIndex);
      }
    },
  };
}

function fakeDb({ visits = [], notes = [] } = {}) {
  const state = { visits, notes: notes.map(n => ({ ...n })), requests: [] };
  const request = async (path, opts = {}) => {
    state.requests.push(path);
    if (path.startsWith('/rest/v1/sheet_row_deletions?clinic_id=')) {
      return { ok: true, status: 200, json: state.notes.filter(n => !n.done_at) };
    }
    if (path.startsWith('/rest/v1/visits?patient_id=')) {
      const m = path.match(/patient_id=eq\.([^&]+)&visit_no=eq\.(\d+)/);
      const found = state.visits.some(v => v.patient_id === m[1] && v.visit_no === Number(m[2]));
      return { ok: true, status: 200, json: found ? [{ id: 'x' }] : [] };
    }
    if (path.startsWith('/rest/v1/sheet_row_deletions?id=') && opts.method === 'PATCH') {
      const ids = path.match(/in\.\(([^)]*)\)/)[1].split(',');
      for (const n of state.notes) if (ids.includes(n.id)) n.done_at = opts.body.done_at;
      return { ok: true, status: 204, json: null };
    }
    throw new Error(`unexpected request ${path}`);
  };
  return { state, request };
}

const sheet = { spreadsheet_id: 'sheet-1', tab_name: TAB, clinic_id: 'c1' };
const header = [Array(spec.totalColumns).fill('SECTION'), Array(spec.totalColumns).fill('HEADER')];
const note = (id, prn, visit_no, patient_id = 'p1') => ({ id, clinic_id: 'c1', patient_id, prn, visit_no });

test('removes exactly the noted row and marks the note done', async () => {
  const client = fakeClient([...header, dataRow('0042', 1, 'Keep A'), dataRow('0042', 2, 'Remove me'), dataRow('0043', 2, 'Keep B')]);
  const { state, request } = fakeDb({ notes: [note('n1', '0042', 2)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  const out = await applySheetDeletions({ client, sheet, notes, request });
  assert.equal(out.removed, 1);
  assert.deepEqual(client.rows.slice(2).map(r => r[4]), ['Keep A', 'Keep B']);
  assert.ok(state.notes[0].done_at, 'note marked done');
});

test('PRN match ignores leading zeros but never confuses another patient or visit number', async () => {
  const client = fakeClient([...header, dataRow('42', 1, 'A'), dataRow('0042', 2, 'B'), dataRow('142', 2, 'C')]);
  const { request } = fakeDb({ notes: [note('n1', '0042', 2)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  await applySheetDeletions({ client, sheet, notes, request });
  assert.deepEqual(client.rows.slice(2).map(r => r[4]), ['A', 'C']);
});

test('several rows go bottom first so the shifting rows are not mixed up', async () => {
  const client = fakeClient([...header, dataRow('1', 1, 'a'), dataRow('2', 1, 'b'), dataRow('3', 1, 'c'), dataRow('4', 1, 'd')]);
  const { request } = fakeDb({ notes: [note('n1', '1', 1), note('n2', '3', 1)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  const out = await applySheetDeletions({ client, sheet, notes, request });
  assert.equal(out.removed, 2);
  assert.deepEqual(client.rows.slice(2).map(r => r[4]), ['b', 'd']);
  const starts = client.calls.batch[0].map(r => r.deleteDimension.range.startIndex);
  assert.deepEqual(starts, [...starts].sort((a, b) => b - a), 'requests run from the bottom up');
});

test('header rows are never removed, even if a note points at one', async () => {
  const headerWithPrn = Array(spec.totalColumns).fill('');
  headerWithPrn[2] = '0042';
  headerWithPrn[13] = '1';
  const client = fakeClient([headerWithPrn, header[1], dataRow('0099', 1, 'Keep')]);
  const { request } = fakeDb({ notes: [note('n1', '0042', 1)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  await applySheetDeletions({ client, sheet, notes, request });
  assert.equal(client.rows.length, 3);
  assert.equal(client.calls.batch.length, 0);
});

test('a note whose row was never copied just finishes', async () => {
  const client = fakeClient([...header, dataRow('0050', 1, 'Other')]);
  const { state, request } = fakeDb({ notes: [note('n1', '0042', 1)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  const out = await applySheetDeletions({ client, sheet, notes, request });
  assert.equal(out.removed, 0);
  assert.equal(client.calls.batch.length, 0);
  assert.ok(state.notes[0].done_at);
});

test('a newer visit that reused the number keeps its row', async () => {
  const client = fakeClient([...header, dataRow('0042', 1, 'New visit one')]);
  const { state, request } = fakeDb({ visits: [{ patient_id: 'p1', visit_no: 1 }], notes: [note('n1', '0042', 1)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  const out = await applySheetDeletions({ client, sheet, notes, request });
  assert.equal(out.removed, 0);
  assert.equal(client.rows.length, 3, 'the live visit row stays');
  assert.ok(state.notes[0].done_at);
});

test('Google failing leaves the note pending so the next pass retries', async () => {
  const client = fakeClient([...header, dataRow('0042', 1, 'Remove me')]);
  client.batchUpdate = async () => { throw new Error('Google is down'); };
  const { state, request } = fakeDb({ notes: [note('n1', '0042', 1)] });
  const notes = (await fetchPendingDeletions(['c1'], request)).get('c1');
  await assert.rejects(() => applySheetDeletions({ client, sheet, notes, request }), /Google is down/);
  assert.equal(state.notes[0].done_at, undefined, 'still pending');
  assert.equal(client.rows.length, 3);
});

test('no table yet (migration not applied) or a failed lookup changes nothing and does not throw', async () => {
  const missing = await fetchPendingDeletions(['c1'], async () => ({ ok: false, status: 404, json: { code: 'PGRST205' } }));
  assert.equal(missing.size, 0);
  const broken = await fetchPendingDeletions(['c1'], async () => { throw new Error('network'); });
  assert.equal(broken.size, 0);
  assert.equal((await fetchPendingDeletions([], async () => { throw new Error('should not be called'); })).size, 0);
});

test('no notes means no Google calls at all', async () => {
  const client = fakeClient([...header]);
  client.readRows = async () => { throw new Error('should not read'); };
  const out = await applySheetDeletions({ client, sheet, notes: [], request: async () => { throw new Error('no'); } });
  assert.equal(out.removed, 0);
  assert.equal(DATA_START_ROW, 3);
});
