// Tests the Google Sheets mirror against the real Supabase database and a PRETEND Google Sheet
// kept in memory (no real Google calls). Every check must pass, or exit code is 1.
//
//   set -a; . ./.env; set +a; npx -p node@22 node scripts/sheets-sync-check.mjs
//
// Creates a fake user and clinic (@sheets-check.invalid) and removes them at the end.
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_A_URL: URL_, SUPABASE_A_PUBLISHABLE_KEY: PUB, SUPABASE_A_SECRET_KEY: SECRET } = process.env;
if (!URL_ || !PUB || !SECRET) {
  console.error('Missing SUPABASE_A_URL / SUPABASE_A_PUBLISHABLE_KEY / SUPABASE_A_SECRET_KEY');
  process.exit(1);
}

const { runSheetsSyncOnce } = await import('../server/sheetsWorker.js');
const { TAB_HEADERS, COLUMN_COUNT, SheetsError, buildRow, parseSpreadsheetId, formatTabName } = await import('../server/sheetsMirror.js');
const { sbRequest } = await import('../server/supabaseAdmin.js');

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SECRET, opts);
const tag = crypto.randomBytes(3).toString('hex');
const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

// ---------- a pretend Google Sheet ----------
function fakeSheets() {
  const sheets = new Map(); // spreadsheetId -> Map(tab -> rows[][])  (rows[0] is the header)
  const log = { updates: 0, appends: 0, valueInputOptions: new Set() };
  const state = { failWith: null, onUpdate: null };
  const tabOf = (id, tab) => {
    if (!sheets.has(id)) sheets.set(id, new Map());
    return sheets.get(id);
  };
  return {
    sheets, log, state,
    async info(id) { return { title: 'Test', tabs: [...(sheets.get(id)?.keys() || [])] }; },
    async ensureTab(id, tab) {
      if (state.failWith) throw state.failWith;
      const tabs = tabOf(id, tab);
      if (!tabs.has(tab)) tabs.set(tab, [TAB_HEADERS.slice()]);
    },
    async readRows(id, tab) { return (sheets.get(id)?.get(tab) || [[]]).slice(1).map(r => r.slice()); },
    async updateRows(id, tab, updates) {
      if (state.failWith) throw state.failWith;
      log.valueInputOptions.add('RAW');
      const rows = sheets.get(id).get(tab);
      for (const u of updates) { rows[u.rowIndex - 1] = u.values.slice(); log.updates++; }
      if (state.onUpdate) await state.onUpdate();
    },
    async appendRows(id, tab, newRows) {
      if (state.failWith) throw state.failWith;
      log.valueInputOptions.add('RAW');
      const rows = sheets.get(id).get(tab);
      for (const r of newRows) { rows.push(r.slice()); log.appends++; }
    },
  };
}

const created = { user: null, clinic: null };
async function cleanup() {
  console.log('\nCleaning up fake data...');
  if (created.clinic) {
    const cid = created.clinic;
    for (const t of ['visits', 'patients', 'clinic_sheets', 'clinic_counters', 'audit_logs']) await admin.from(t).delete().eq('clinic_id', cid);
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  await admin.from('access_pins').delete().like('email', '%@sheets-check.invalid');
  if (created.user) await admin.auth.admin.deleteUser(created.user);
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true }).eq('id', created.clinic || '00000000-0000-0000-0000-000000000000');
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}

async function main() {
  // pure functions first
  console.log('Row building');
  const patient = { prn: '0042', data: { title: 'Mrs.', firstName: 'Asha', middleName: '', surname: '  Patil ', phone: '9876543210', city: 'Pune', gender: 'Female', age: 41 } };
  const visit = { visit_no: 1, opd_no: 7, date: '2026-10-01', created_at: '2026-10-01T04:30:00Z', vitals: { bpSys: 120, bpDia: 80 }, case_history: { caseHistory: { chiefComplaints: 'Headache' }, symptoms: [] }, prescriptions: { items: [{ medicineName: 'Arnica', potency: '30C', dosage: '4 pills' }] }, notes: { time: '10:00 AM', feesCharged: 500 } };
  const row = buildRow({ patient, visit, clinicCode: 'TEST' });
  check('a row has exactly 35 cells (A to AI)', row.length === COLUMN_COUNT && COLUMN_COUNT === 35);
  check('name is joined without double spaces', row[3] === 'Mrs. Asha Patil', `got "${row[3]}"`);
  check('PRN keeps its leading zeros', row[2] === '0042');
  check('first visit is labelled New Client / 1 (Initial)', row[1] === 'New Client' && row[13] === '1 (Initial)');
  check('OPD token, vitals and medicine are filled in', row[14] === 'TEST-OPD-007' && row[26].includes('BP: 120/80') && row[24] === 'Arnica 30C');
  const row2 = buildRow({ patient, visit: { ...visit, visit_no: 3 }, clinicCode: 'TEST' });
  check('later visit shows its real number', row2[13] === '3' && row2[1] === 'Follow-up (Visit #3)');
  const kept = buildRow({ patient, visit: { ...visit, case_history: {} }, clinicCode: 'TEST', existing: Object.assign(Array(35).fill(''), { 15: 'typed by hand' }) });
  check('what the doctor typed in the sheet survives when the app has nothing for that cell', kept[15] === 'typed by hand');
  check('a Google Sheets link is turned into its id', parseSpreadsheetId('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0') === '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' && parseSpreadsheetId('nope') === null);
  check('tab names drop characters Sheets forbids', formatTabName('Asha: Patil/1') === 'Dr_Asha_Patil1');

  // a real clinic with a pretend sheet
  const email = `sheets-${tag}@sheets-check.invalid`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (ue) throw new Error(ue.message);
  created.user = u.user.id;
  // Let the fake person in, like a real one after entering their PIN (migration 0010).
  await admin.from('access_pins').upsert({ email: email.toLowerCase(), activated_user_id: u.user.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
  const doc = createClient(URL_, PUB, opts);
  await doc.auth.signInWithPassword({ email, password });
  const { data: clinicId, error: ce } = await doc.rpc('create_clinic', { p_code: `SHT${tag}`.toUpperCase(), p_name: 'Sheets Test' });
  if (ce) throw new Error(ce.message);
  created.clinic = clinicId;
  const SHEET_ID = `FakeSheetId_${tag}_0123456789abcdef`;
  const TAB = 'Dr_Test';
  await admin.from('clinic_sheets').insert({ clinic_id: clinicId, spreadsheet_id: SHEET_ID, tab_name: TAB });

  const mkP = (first, surname, phone, prn) => doc.from('patients').insert({ clinic_id: clinicId, prn, data: { firstName: first, surname, phone, gender: 'Male', age: 30 } }).select().single();
  const { data: pA } = await mkP('Ravi', 'Kumar', '9000000001', '0042');
  const { data: pB } = await mkP('Ravi', 'Kumar', '9000000002', '0043'); // same name, different person
  const mkV = (pid, extra = {}) => doc.from('visits').insert({ clinic_id: clinicId, patient_id: pid, ...extra }).select().single();
  const { data: vA1 } = await mkV(pA.id, { notes: { doctorNotes: 'first note', feesCharged: 500 }, status: 'Completed' });
  const { data: vA2 } = await mkV(pA.id);
  const { data: vB1 } = await mkV(pB.id);

  const fake = fakeSheets();
  // the sheet already holds rows that must not be touched: one with the same name but another PRN, and junk
  fake.sheets.set(SHEET_ID, new Map([[TAB, [
    TAB_HEADERS.slice(),
    Object.assign(Array(35).fill('-'), { 2: '0099', 3: 'Ravi Kumar', 13: '1 (Initial)' }),
    Object.assign(Array(35).fill('-'), { 2: '0500', 3: 'Someone Else', 13: '1 (Initial)' }),
  ]]]));

  console.log('\nFirst run');
  const r1 = await runSheetsSyncOnce({ client: fake });
  const rows1 = fake.sheets.get(SHEET_ID).get(TAB);
  check('all 3 visits were written as new rows', r1.claimed === 3 && r1.appended === 3 && r1.updated === 0, JSON.stringify(r1));
  check('sheet now has header + 2 old rows + 3 new rows', rows1.length === 6, `rows ${rows1.length}`);
  check('the row with the same name but a different PRN was left alone', rows1[1][2] === '0099' && rows1[1][3] === 'Ravi Kumar');
  check('writes use RAW mode (no formulas, 0042 stays text)', [...fake.log.valueInputOptions].join() === 'RAW');
  const { data: after1 } = await admin.from('visits').select('id, updated_at, sheet_synced_at, sheet_claimed_until').eq('clinic_id', clinicId);
  check('every visit is marked written, with the updated_at it had when read', after1.every(v => v.sheet_synced_at && new Date(v.sheet_synced_at).getTime() === new Date(v.updated_at).getTime() && v.sheet_claimed_until === null));

  console.log('\nNothing changed, nothing written');
  const r2 = await runSheetsSyncOnce({ client: fake });
  check('second run finds nothing to do', r2.claimed === 0);
  const { data: audit } = await admin.from('audit_logs').select('changed').eq('clinic_id', clinicId).eq('action', 'UPDATE');
  check('sheet bookkeeping does not flood the audit log', (audit || []).length === 0, `${(audit || []).length} update rows`);

  console.log('\nAn edit updates the same row');
  await doc.from('visits').update({ notes: { doctorNotes: 'changed note', feesCharged: 700 }, status: 'Completed' }).eq('id', vA1.id);
  const r3 = await runSheetsSyncOnce({ client: fake });
  const rows3 = fake.sheets.get(SHEET_ID).get(TAB);
  check('one row updated, none added', r3.claimed === 1 && r3.updated === 1 && r3.appended === 0, JSON.stringify(r3));
  check('the sheet row count is unchanged', rows3.length === 6);
  const rowA1 = rows3.find(r => r[2] === '0042' && r[13] === '1 (Initial)');
  check('the row shows the new note and fee', rowA1 && rowA1[28] === 'changed note' && rowA1[30] === '700');

  console.log('\nA hand-typed cell survives');
  rowA1[27] = 'typed by the doctor';
  await doc.from('visits').update({ status: 'Completed', vitals: { pulseBpm: 70 } }).eq('id', vA1.id);
  await runSheetsSyncOnce({ client: fake });
  check('hand-typed text stays when the app has no value for that cell', rows3.find(r => r[2] === '0042' && r[13] === '1 (Initial)')[27] === 'typed by the doctor');

  console.log('\nPatient details changed');
  await doc.from('patients').update({ data: { firstName: 'Ravi', surname: 'Kumar', phone: '9111111111', gender: 'Male', age: 31 } }).eq('id', pA.id);
  const r4 = await runSheetsSyncOnce({ client: fake });
  const rows4 = fake.sheets.get(SHEET_ID).get(TAB);
  check('both visits of that patient were rewritten with the new phone', r4.updated === 2 && rows4.filter(r => r[2] === '0042').every(r => r[6] === '9111111111'), JSON.stringify(r4));

  console.log('\nOld PRN formats and duplicates');
  rows4.push(Object.assign(Array(35).fill('-'), { 2: '43', 3: 'Ravi Kumar', 13: '1' })); // "43" is the same PRN as "0043"
  rows4.push(Object.assign(Array(35).fill('-'), { 2: '0043', 3: 'Ravi Kumar dup', 13: '1 (Initial)' })); // a second row for the same visit
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId); // full resync
  const before = rows4.length;
  const r5 = await runSheetsSyncOnce({ client: fake });
  const rows5 = fake.sheets.get(SHEET_ID).get(TAB);
  check('full resync updates in place and adds nothing', r5.claimed === 3 && r5.appended === 0 && r5.updated === 3, JSON.stringify(r5));
  check('extra rows with the same visit ("43" and "0043") were left untouched, the first match was updated', rows5[before - 2][2] === '43' && rows5[before - 2][6] === '-' && rows5.filter(r => r[2] === '0043').length === 2);
  check('no row was ever deleted (duplicates are left for a human)', rows5.length === before && rows5[before - 1][3] === 'Ravi Kumar dup');

  console.log('\nGoogle says "too many requests"');
  await doc.from('visits').update({ status: 'Completed', notes: { doctorNotes: 'again', feesCharged: 1 } }).eq('id', vA2.id);
  fake.state.failWith = new SheetsError('Quota exceeded', 429);
  const r6 = await runSheetsSyncOnce({ client: fake });
  check('the failure is reported and nothing is lost', r6.failedClinics === 1 && r6.claimed === 1, JSON.stringify(r6));
  const { data: cs } = await admin.from('clinic_sheets').select('last_error, next_try_at').eq('clinic_id', clinicId).single();
  check('the clinic waits before the next try and keeps the error text', cs.last_error?.includes('Quota') && new Date(cs.next_try_at) > new Date());
  const { data: still } = await admin.from('visits').select('sheet_synced_at, updated_at, sheet_claimed_until').eq('id', vA2.id).single();
  check('the visit is still waiting (not marked written, claim released)', new Date(still.sheet_synced_at) < new Date(still.updated_at) && still.sheet_claimed_until === null);
  const r7 = await runSheetsSyncOnce({ client: fake });
  check('during the wait the clinic is skipped', r7.claimed === 0);
  fake.state.failWith = null;
  await admin.from('clinic_sheets').update({ next_try_at: null }).eq('clinic_id', clinicId);
  const r8 = await runSheetsSyncOnce({ client: fake });
  check('after the wait the visit is written', r8.claimed === 1 && r8.updated === 1 && r8.failedClinics === 0, JSON.stringify(r8));
  const { data: cs2 } = await admin.from('clinic_sheets').select('last_error, last_sync_at').eq('clinic_id', clinicId).single();
  check('the error is cleared after a good run', cs2.last_error === null && cs2.last_sync_at !== null);

  console.log('\nAn edit made while the sheet is being written');
  await doc.from('visits').update({ status: 'Completed', notes: { doctorNotes: 'v1', feesCharged: 1 } }).eq('id', vB1.id);
  fake.state.onUpdate = async () => { // the doctor saves again right in the middle of the write
    fake.state.onUpdate = null;
    await doc.from('visits').update({ notes: { doctorNotes: 'v2 typed during sync', feesCharged: 1 } }).eq('id', vB1.id);
  };
  await runSheetsSyncOnce({ client: fake });
  const { data: mid } = await admin.from('visits').select('sheet_synced_at, updated_at').eq('id', vB1.id).single();
  check('that visit is still marked as waiting', new Date(mid.updated_at) > new Date(mid.sheet_synced_at));
  const r9 = await runSheetsSyncOnce({ client: fake });
  const rowB = fake.sheets.get(SHEET_ID).get(TAB).find(r => r[2] === '0043' && r[28] === 'v2 typed during sync');
  check('the next run writes the newer version', r9.claimed === 1 && Boolean(rowB));

  console.log('\nTwo workers at once');
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId);
  const [c1, c2] = await Promise.all([
    sbRequest('/rest/v1/rpc/claim_sheet_visits', { method: 'POST', body: { p_limit: 2 } }),
    sbRequest('/rest/v1/rpc/claim_sheet_visits', { method: 'POST', body: { p_limit: 2 } }),
  ]);
  const ids1 = (c1.json || []).map(v => v.id);
  const ids2 = (c2.json || []).map(v => v.id);
  check('two claims never share a visit', ids1.every(id => !ids2.includes(id)) && ids1.length + ids2.length === 3, `${ids1.length} + ${ids2.length}`);
  const r10 = await runSheetsSyncOnce({ client: fake });
  check('claimed visits are not handed out again within 5 minutes', r10.claimed === 0);
  await admin.from('visits').update({ sheet_claimed_until: null }).eq('clinic_id', clinicId);

  console.log('\nNo sheet linked');
  await admin.from('clinic_sheets').delete().eq('clinic_id', clinicId);
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId);
  const r11 = await runSheetsSyncOnce({ client: fake });
  check('a clinic without a linked sheet is never written anywhere', r11.claimed === 0);
}

let crashed = false;
try {
  await main();
} catch (err) {
  crashed = true;
  console.error('\nTest setup crashed:', err.message);
} finally {
  await cleanup();
}
console.log(`\n${passed} passed, ${failed} failed${crashed ? ', setup crashed' : ''}`);
process.exit(failed > 0 || crashed ? 1 : 0);
