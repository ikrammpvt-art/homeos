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

const {
  TAB_HEADERS, COLUMN_COUNT, TOTAL_COLUMN_COUNT, PATIENT_HEADERS, CERTIFICATE_HEADERS,
  PATIENT_TAB, CERTIFICATE_TAB, DATA_START_ROW,
  SheetsError, buildRow, buildPatientRow, buildCertificateRow,
  parseSpreadsheetId, formatTabName, formatDateOnly,
  visitLayout, patientLayout, certificateLayout, columnLetter,
} = await import('../server/sheetsMirror.js');
const { runSheetsSyncOnce: runAll } = await import('../server/sheetsWorker.js');
// This check shares the live database, so every copy run is limited to the clinics this check created.
const runSheetsSyncOnce = (o = {}) => runAll({ ...o, onlyClinics: [created.clinic, ...created.extraClinics].filter(Boolean) });
// A closed output (for example piping into `head`) must not kill the run before the clean-up.
process.stdout.on('error', () => {});
const { sbRequest } = await import('../server/supabaseAdmin.js');

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SECRET, opts);
const tag = crypto.randomBytes(3).toString('hex');
const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';
const OLD_FIRST_HEADER = 'Date & Time (IST)';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

// ---------- a pretend Google Sheet ----------
function fakeSheets() {
  const sheets = new Map(); // spreadsheetId -> Map(tab -> rows[][])
  const props = new Map(); // spreadsheetId -> Map(tab -> { sheetId, frozenRowCount, frozenColumnCount })
  const log = { updates: 0, appends: 0, valueInputOptions: new Set(), writes: 0, batch: 0 };
  const state = { failWith: null, onUpdate: null };
  let nextSheetId = 1;

  const book = id => {
    if (!sheets.has(id)) { sheets.set(id, new Map()); props.set(id, new Map()); }
    return sheets.get(id);
  };
  const propOf = (id, tab) => props.get(id)?.get(tab);
  const tabOfSheetId = (id, sheetId) => {
    for (const [tab, p] of props.get(id) || []) if (p.sheetId === sheetId) return tab;
    return null;
  };
  const colIndex = letters => {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  const parseRange = range => {
    const [rawTab, cells] = String(range).split('!');
    const quoted = /^'.*'$/.test(rawTab);
    // Like Google: a tab name with a space or other non-word character must be in single quotes.
    if (!quoted && /[^A-Za-z0-9_]/.test(rawTab)) throw new SheetsError(`Unable to parse range: ${range}`, 400);
    const tab = quoted ? rawTab.slice(1, -1).replace(/''/g, "'") : rawTab;
    const m = String(cells || 'A1').match(/^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/);
    if (!m) throw new SheetsError(`Bad range ${range}`, 400);
    const startCol = colIndex(m[1]);
    const endCol = m[3] ? colIndex(m[3]) : startCol;
    const startRow = m[2] ? Number(m[2]) : 1;
    const endRow = m[4] ? Number(m[4]) : (m[3] ? Infinity : startRow);
    return { tab, startRow, endRow, startCol, endCol };
  };

  const titles = new Map();
  return {
    sheets, props, log, state, created: [], titles,

    async createSpreadsheet(title, tab) {
      const id = `GoogleMade_${this.created.length + 1}_${crypto.randomBytes(4).toString('hex')}`;
      this.created.push({ id, title });
      titles.set(id, title);
      book(id);
      sheets.get(id).set(tab, []);
      props.get(id).set(tab, { sheetId: nextSheetId++, frozenRowCount: 0, frozenColumnCount: 0 });
      return id;
    },

    async info(id) {
      if (!sheets.has(id)) throw new SheetsError('Requested entity was not found', 404);
      const out = [...sheets.get(id).keys()].map(title => {
        const p = propOf(id, title);
        return { title, sheetId: p.sheetId, frozenRowCount: p.frozenRowCount, frozenColumnCount: p.frozenColumnCount };
      });
      return { title: titles.get(id) || 'Test', tabs: out.map(s => s.title), sheets: out };
    },

    async readValues(id, range) {
      if (state.failWith) throw state.failWith;
      const r = parseRange(range);
      if (!sheets.get(id)?.has(r.tab)) throw new SheetsError(`Unable to parse range: ${range}`, 400);
      const rows = sheets.get(id).get(r.tab);
      const out = [];
      for (let i = r.startRow - 1; i < Math.min(rows.length, r.endRow); i++) {
        const row = [];
        for (let c = r.startCol; c <= r.endCol; c++) row.push(rows[i]?.[c] ?? '');
        out.push(row);
      }
      while (out.length && out[out.length - 1].every(v => v === '')) out.pop();
      return out;
    },

    async writeValues(id, range, values) {
      if (state.failWith) throw state.failWith;
      const r = parseRange(range);
      const rows = sheets.get(id)?.get(r.tab);
      if (!rows) throw new SheetsError(`Unable to parse range: ${range}`, 400);
      // Like Google: a row wider than the range is refused, not trimmed.
      const width = r.endCol - r.startCol + 1;
      const wide = values.find(v => v.length > width);
      if (wide) throw new SheetsError(`Requested writing within range [${range}], but tried writing to column ${wide.length - 1 + r.startCol}`, 400);
      for (let i = 0; i < values.length; i++) {
        const target = r.startRow - 1 + i;
        while (rows.length <= target) rows.push([]);
        const current = rows[target].length ? rows[target].slice() : [];
        values[i].forEach((v, j) => { current[r.startCol + j] = v; });
        rows[target] = current;
      }
      log.writes++;
      return {};
    },

    async batchUpdate(id, requests) {
      if (state.failWith) throw state.failWith;
      if (!sheets.has(id)) throw new SheetsError('Requested entity was not found', 404);
      log.batch++;
      const replies = [];
      for (const req of requests || []) {
        if (req.updateSpreadsheetProperties) {
          titles.set(id, req.updateSpreadsheetProperties.properties?.title);
          replies.push({});
          continue;
        }
        if (req.addSheet) {
          const title = req.addSheet.properties?.title;
          if (!title) { replies.push({}); continue; }
          const tabs = sheets.get(id);
          if (!tabs.has(title)) {
            tabs.set(title, []);
            props.get(id).set(title, { sheetId: nextSheetId++, frozenRowCount: 0, frozenColumnCount: 0 });
          }
          const p = props.get(id).get(title);
          replies.push({ addSheet: { properties: { sheetId: p.sheetId, title } } });
        } else if (req.insertDimension) {
          const tab = tabOfSheetId(id, req.insertDimension.range?.sheetId);
          const rows = tab && sheets.get(id).get(tab);
          if (rows) {
            const start = req.insertDimension.range.startIndex ?? 0;
            const end = req.insertDimension.range.endIndex ?? start + 1;
            rows.splice(start, 0, ...Array.from({ length: Math.max(0, end - start) }, () => []));
          }
          replies.push({});
        } else if (req.updateSheetProperties) {
          const prop = req.updateSheetProperties.properties || {};
          const tab = tabOfSheetId(id, prop.sheetId);
          const p = tab && props.get(id).get(tab);
          if (p && prop.gridProperties) {
            if (prop.gridProperties.frozenRowCount !== undefined) p.frozenRowCount = prop.gridProperties.frozenRowCount;
            if (prop.gridProperties.frozenColumnCount !== undefined) p.frozenColumnCount = prop.gridProperties.frozenColumnCount;
          }
          replies.push({});
        } else if (req.deleteSheet) {
          const tab = tabOfSheetId(id, req.deleteSheet.sheetId);
          if (tab) { sheets.get(id).delete(tab); props.get(id).delete(tab); }
          replies.push({});
        } else {
          replies.push({});
        }
      }
      return { replies };
    },

    async readRows(id, tab, { startRow = DATA_START_ROW, lastColumn = 'AR' } = {}) {
      return this.readValues(id, `${tab}!A${startRow}:${lastColumn}`);
    },

    async updateRows(id, tab, updates, lastColumn = 'AR') {
      if (state.failWith) throw state.failWith;
      log.valueInputOptions.add('RAW');
      const rows = sheets.get(id)?.get(tab);
      if (!rows) throw new SheetsError(`Unable to parse range: ${tab}`, 400);
      if (updates.some(u => u.values.length > colIndex(lastColumn) + 1)) throw new SheetsError(`Row wider than ${tab}!A:${lastColumn}`, 400);
      for (const u of updates) {
        rows[u.rowIndex - 1] = u.values.slice();
        log.updates++;
      }
      if (state.onUpdate) await state.onUpdate();
    },

    async appendRows(id, tab, newRows, lastColumn = 'AR') {
      if (state.failWith) throw state.failWith;
      log.valueInputOptions.add('RAW');
      const rows = sheets.get(id)?.get(tab);
      if (!rows) throw new SheetsError(`Unable to parse range: ${tab}`, 400);
      if (newRows.some(r => r.length > colIndex(lastColumn) + 1)) throw new SheetsError(`Row wider than ${tab}!A:${lastColumn}`, 400);
      for (const row of newRows) { rows.push(row.slice()); log.appends++; }
    },
  };
}

const created = { user: null, clinic: null, extraClinics: [] };
async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const cid of [created.clinic, ...created.extraClinics].filter(Boolean)) {
    for (const t of ['visits', 'certificates', 'patients', 'clinic_sheets', 'clinic_counters', 'audit_logs', 'sheet_google_starts']) {
      await admin.from(t).delete().eq('clinic_id', cid);
    }
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  await admin.from('access_pins').delete().like('email', '%@sheets-check.invalid');
  if (created.user) await admin.auth.admin.deleteUser(created.user);
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true })
    .eq('id', created.clinic || '00000000-0000-0000-0000-000000000000');
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}

async function main() {
  // ---------- pure functions ----------
  console.log('Row building');
  const patient = {
    id: 'patient-test-id',
    prn: '0042',
    data: {
      title: 'Mrs.', firstName: 'Asha', middleName: '', surname: '  Patil ',
      phone: '9876543210', city: 'Pune', gender: 'Female', age: 41,
      dob: '1985-03-10', registeredDate: '01-09-2026', email: 'asha@example.test',
    },
  };
  const visit = {
    visit_no: 1, opd_no: 7, date: '2026-10-01', created_at: '2026-10-01T04:30:00Z', status: 'Completed',
    vitals: { bpSys: 120, bpDia: 80 },
    case_history: { caseHistory: { chiefComplaints: 'Headache' }, symptoms: [] },
    prescriptions: { items: [{ medicineName: 'Arnica', potency: '30C', dosage: '4 pills' }] },
    notes: { time: '10:00 AM', feesCharged: 700, followUpDate: '2026-10-30', referredTo: 'Dr Rao' },
  };
  const row = buildRow({ patient, visit, clinicCode: 'TEST', doctorName: 'Dr Test', enteredBy: 'Reception' });
  check('a visit row has exactly 44 cells (A to AR)', row.length === TOTAL_COLUMN_COUNT && TOTAL_COLUMN_COUNT === 44 && COLUMN_COUNT === 43);
  check('name is joined without double spaces', row[3] === 'Mrs. Asha Patil', `got "${row[3]}"`);
  check('PRN keeps its leading zeros', row[2] === '0042');
  check('first visit is labelled New Client / 1 (Initial)', row[1] === 'New Client' && row[13] === '1 (Initial)');
  check('OPD token, vitals and medicine are filled in', row[14] === 'TEST-OPD-007' && row[26].includes('BP: 120/80') && row[24] === 'Arnica 30C');
  check('age prefers date of birth and fees show the rupee sign', row[4] === '41 Y' && row[30] === '₹700', `${row[4]} / ${row[30]}`);
  check('day-first Indian dates are not flipped', formatDateOnly('01-09-2026') === '01 Sep 2026' && formatDateOnly('2026-09-01') === '01 Sep 2026');
  check('the new admin columns are filled in', row[35] === 'Dr Test' && row[36] === 'Completed' && row[37] === '10 Mar 1985'
    && row[38] === '01 Sep 2026' && row[39] === 'asha@example.test' && row[40] === '30 Oct 2026' && row[41] === 'Dr Rao' && row[42] === 'Reception');
  check('the hidden row key is last and uses the normalized PRN', row[43] === '42|1', `got "${row[43]}"`);
  const dietVisit = {
    ...visit,
    case_history: {
      ...visit.case_history,
      caseHistory: {
        ...visit.case_history.caseHistory,
        investigationDietAdvised: 'CBC normal',
        dietAdvice: 'Avoid cold drinks',
      },
    },
  };
  const dietRow = buildRow({ patient, visit: dietVisit, clinicCode: 'TEST' });
  check(
    'investigations and diet advice share the one existing sheet cell',
    dietRow[27].includes('CBC normal') && dietRow[27].includes('Avoid cold drinks'),
    dietRow[27],
  );
  const pgVisit = {
    ...visit,
    case_history: {
      ...visit.case_history,
      physicalGenerals: {
        sex: 'Excessive desire',
        thermals: 'Chilly (wants warmth & covers)',
        addictions: {
          smoking: { onset: '2018', duration: '8 years', progress: 'increasing', frequency: 'daily' },
        },
      },
    },
  };
  const pgRow = buildRow({ patient, visit: pgVisit, clinicCode: 'TEST' });
  check(
    'Sex, Thermals and Addictions stay in the one existing Physical Generals cell',
    pgRow[22].includes('Sex: Excessive desire')
      && pgRow[22].includes('Thermals: Chilly (wants warmth & covers)')
      && pgRow[22].includes('Addictions: Smoking (O - Onset: 2018; D - Duration: 8 years; P - Progress: increasing; F - Frequency: daily)'),
    pgRow[22]
  );
  const noAddictionRow = buildRow({
    patient,
    visit: {
      ...pgVisit,
      case_history: {
        ...pgVisit.case_history,
        physicalGenerals: { ...pgVisit.case_history.physicalGenerals, addictions: { noAddiction: true } },
      },
    },
    clinicCode: 'TEST',
  });
  check('No Addiction is written once in the same cell', noAddictionRow[22].includes('Addictions: No addiction'), noAddictionRow[22]);
  const legacyGeneralsRow = buildRow({
    patient,
    visit: {
      ...visit,
      case_history: {
        ...visit.case_history,
        physicalGenerals: { sex: 'Chilly (wants warmth & covers); Excessive desire' },
      },
    },
    clinicCode: 'TEST',
  });
  check(
    'an old combined Sex / Thermals value is split on the way to the sheet',
    legacyGeneralsRow[22].includes('Sex: Excessive desire')
      && legacyGeneralsRow[22].includes('Thermals: Chilly (wants warmth & covers)')
      && !legacyGeneralsRow[22].includes('Sex: Chilly'),
    legacyGeneralsRow[22]
  );
  const row2 = buildRow({ patient, visit: { ...visit, visit_no: 3 }, clinicCode: 'TEST' });
  check('later visit shows its real number', row2[13] === '3' && row2[1] === 'Follow-up (Visit #3)');
  const kept = buildRow({
    patient, visit: { ...visit, case_history: {} }, clinicCode: 'TEST',
    existing: Object.assign(Array(44).fill(''), { 15: 'typed by hand' }),
  });
  check('what the doctor typed in the sheet survives when the app has nothing for that cell', kept[15] === 'typed by hand');
  const prow = buildPatientRow({ patient, doctorName: 'Dr Test' });
  check('a patient row has 21 cells and hides the id in the key', prow.length === 21 && prow[0] === '0042' && prow[16] === '01 Sep 2026' && prow[18] === 'Dr Test' && prow[19] === patient.id && prow[20] === '42');
  const cert = {
    id: crypto.randomUUID(),
    data: {
      prn: '0042', patientName: 'Mrs. Asha Patil', type: 'Medical Certificate', date: '2026-10-02',
      diagnosis: 'Viral fever', daysOfRest: 2, fromDate: '2026-10-02', toDate: '2026-10-04',
      doctorName: 'Dr Test', issuedBy: 'Dr Test', content: 'Rest for two days.', extraNotes: 'Drink water.',
    },
  };
  const crow = buildCertificateRow({ certificate: cert, doctorName: 'Dr Test' });
  check('a certificate row has 14 cells: 12 readable + id + hidden key', crow.length === 14 && crow[0].includes('0042') && crow[11].includes('Rest for two days') && crow[13] === cert.id);
  // Google refuses a row wider than its range (the real "tried writing to column [O]" error on Certificates).
  for (const l of [visitLayout('Dr_Test'), patientLayout, certificateLayout]) {
    check(`${l.kind}: the columns end exactly at ${l.lastColumn} (headers + hidden key)`, columnLetter(l.totalColumns - 1) === l.lastColumn && l.headers.length + 1 === l.totalColumns, `${l.totalColumns} cols -> ${columnLetter(l.totalColumns - 1)}`);
  }
  check('headers cover A to AQ plus the hidden AR key', TAB_HEADERS.length === 43 && PATIENT_HEADERS.length === 20 && CERTIFICATE_HEADERS.length === 13);
  check('a Google Sheets link is turned into its id', parseSpreadsheetId('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0') === '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' && parseSpreadsheetId('nope') === null);
  check('tab names drop characters Sheets forbids', formatTabName('Asha: Patil/1') === 'Dr_Asha_Patil1');

  // ---------- a real clinic with a pretend sheet ----------
  const email = `sheets-${tag}@sheets-check.invalid`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (ue) throw new Error(ue.message);
  created.user = u.user.id;
  await admin.from('access_pins').upsert(
    { email: email.toLowerCase(), activated_user_id: u.user.id, activated_at: new Date().toISOString() },
    { onConflict: 'email' },
  );
  const doc = createClient(URL_, PUB, opts);
  await doc.auth.signInWithPassword({ email, password });
  const { data: clinicId, error: ce } = await doc.rpc('create_clinic', { p_code: `SHT${tag}`.toUpperCase(), p_name: 'Sheets Test' });
  if (ce) throw new Error(ce.message);
  created.clinic = clinicId;
  const SHEET_ID = `FakeSheetId_${tag}_0123456789abcdef`;
  const TAB = 'Dr_Test';
  await admin.from('clinic_sheets').insert({ clinic_id: clinicId, spreadsheet_id: SHEET_ID, tab_name: TAB });

  const mkP = (first, surname, phone, prn) => doc.from('patients').insert({
    clinic_id: clinicId, prn, data: { firstName: first, surname, phone, gender: 'Male', age: 30 },
  }).select().single();
  const { data: pA } = await mkP('Ravi', 'Kumar', '9000000001', '0042');
  const { data: pB } = await mkP('Ravi', 'Kumar', '9000000002', '0043');
  const mkV = (pid, extra = {}) => doc.from('visits').insert({ clinic_id: clinicId, patient_id: pid, ...extra }).select().single();
  const { data: vA1 } = await mkV(pA.id, { notes: { doctorNotes: 'first note', feesCharged: 500 }, status: 'Completed' });
  const { data: vA2 } = await mkV(pA.id);
  const { data: vB1 } = await mkV(pB.id);

  const fake = fakeSheets();
  // The sheet is the old 35-column layout; the two hand-typed rows must survive the header upgrade.
  fake.sheets.set(SHEET_ID, new Map([[TAB, [
    Object.assign(Array(35).fill(''), { 0: OLD_FIRST_HEADER }),
    Object.assign(Array(35).fill('-'), { 2: '0099', 3: 'Ravi Kumar', 13: '1 (Initial)' }),
    Object.assign(Array(35).fill('-'), { 2: '0500', 3: 'Someone Else', 13: '1 (Initial)' }),
  ]]]));
  fake.props.set(SHEET_ID, new Map([[TAB, { sheetId: 1, frozenRowCount: 1, frozenColumnCount: 0 }]]));

  console.log('\nFirst run (upgrades the old layout, writes visits and patients)');
  const r1 = await runSheetsSyncOnce({ client: fake });
  const rows1 = fake.sheets.get(SHEET_ID).get(TAB);
  check('all 3 visits were written as new rows', r1.claimed === 3 && r1.appended === 3 && r1.updated === 0, JSON.stringify(r1));
  check('both patients were added to the Patients tab', r1.patientsAppended === 2 && r1.patientsUpdated === 0, JSON.stringify(r1));
  check('the section bar and 43 headers are on rows 1 and 2', rows1[0][0] === 'PATIENT' && rows1[0][13] === 'VISIT' && rows1[1].length === 44 && rows1[1][0] === OLD_FIRST_HEADER && rows1[1][35] === 'Treating Doctor');
  check('the old data rows were pushed down, not overwritten', rows1.length === 7 && rows1[2][2] === '0099' && rows1[3][2] === '0500', `rows ${rows1.length}`);
  check('the row with the same name but a different PRN was left alone', rows1[2][3] === 'Ravi Kumar');
  const pTab1 = fake.sheets.get(SHEET_ID).get(PATIENT_TAB);
  check('the Patients tab has its own header and both patients', pTab1[0][0] === 'PATIENTS' && pTab1[1][0] === 'PRN' && pTab1[1][1] === 'Full Name' && pTab1[2][0] === '0042' && pTab1[3][0] === '0043');
  check('the Certificates tab was made even with no certificates', fake.sheets.get(SHEET_ID).has(CERTIFICATE_TAB));
  check('writes use RAW mode (no formulas, 0042 stays text)', [...fake.log.valueInputOptions].join() === 'RAW');
  const { data: after1 } = await admin.from('visits').select('id, updated_at, sheet_synced_at, sheet_claimed_until').eq('clinic_id', clinicId);
  check('every visit is marked written, with the updated_at it had when read', after1.every(v => v.sheet_synced_at
    && new Date(v.sheet_synced_at).getTime() === new Date(v.updated_at).getTime() && v.sheet_claimed_until === null));

  console.log('\nNothing changed, nothing written');
  const r2 = await runSheetsSyncOnce({ client: fake });
  check('second run finds nothing to do', r2.claimed === 0 && r2.updated === 0 && r2.appended === 0 && r2.patientsUpdated === 0, JSON.stringify(r2));
  const { data: audit } = await admin.from('audit_logs').select('changed').eq('clinic_id', clinicId).eq('action', 'UPDATE');
  check('sheet bookkeeping does not flood the audit log', (audit || []).length === 0, `${(audit || []).length} update rows`);

  console.log('\nAn edit updates the same row');
  await doc.from('visits').update({ notes: { doctorNotes: 'changed note', feesCharged: 700 }, status: 'Completed' }).eq('id', vA1.id);
  const r3 = await runSheetsSyncOnce({ client: fake });
  const rows3 = fake.sheets.get(SHEET_ID).get(TAB);
  check('one row updated, none added', r3.claimed === 1 && r3.updated === 1 && r3.appended === 0, JSON.stringify(r3));
  check('the sheet row count is unchanged', rows3.length === 7);
  const rowA1 = rows3.find(r => r[2] === '0042' && r[13] === '1 (Initial)');
  check('the row shows the new note and fee', rowA1 && rowA1[28] === 'changed note' && rowA1[30] === '₹700');

  console.log('\nA hand-typed cell survives');
  rowA1[27] = 'typed by the doctor';
  await doc.from('visits').update({ status: 'Completed', vitals: { pulseBpm: 70 } }).eq('id', vA1.id);
  await runSheetsSyncOnce({ client: fake });
  check('hand-typed text stays when the app has no value for that cell', rows3.find(r => r[2] === '0042' && r[13] === '1 (Initial)')[27] === 'typed by the doctor');

  console.log('\nPatient details changed');
  await doc.from('patients').update({ data: { firstName: 'Ravi', surname: 'Kumar', phone: '9111111111', gender: 'Male', age: 31 } }).eq('id', pA.id);
  const r4 = await runSheetsSyncOnce({ client: fake });
  const rows4 = fake.sheets.get(SHEET_ID).get(TAB);
  const pTab4 = fake.sheets.get(SHEET_ID).get(PATIENT_TAB);
  check('both visits of that patient were rewritten with the new phone', r4.updated === 2 && rows4.filter(r => r[2] === '0042').every(r => r[6] === '9111111111'), JSON.stringify(r4));
  check('the Patients tab was updated in place, not duplicated', r4.patientsUpdated === 1 && r4.patientsAppended === 0 && pTab4.filter(r => r[0] === '0042').length === 1 && pTab4.find(r => r[0] === '0042')[6] === '9111111111');

  console.log('\nA new patient and a new certificate');
  const { data: pC } = await mkP('Meena', 'Joshi', '9222222222', '0044');
  await mkV(pC.id, { notes: { doctorNotes: 'new patient visit' } });
  const certId = crypto.randomUUID();
  await doc.from('certificates').insert({
    id: certId, clinic_id: clinicId, patient_id: pC.id,
    data: { prn: '0044', patientName: 'Meena Joshi', type: 'Medical Certificate', date: '2026-10-05', content: 'Rest for one day.' },
  });
  const r5 = await runSheetsSyncOnce({ client: fake });
  const pTab5 = fake.sheets.get(SHEET_ID).get(PATIENT_TAB);
  const cTab5 = fake.sheets.get(SHEET_ID).get(CERTIFICATE_TAB);
  check('the new patient, visit and certificate were appended once each', r5.appended === 1 && r5.patientsAppended === 1 && r5.certificatesAppended === 1, JSON.stringify(r5));
  check('the new patient row is present', pTab5.filter(r => r[0] === '0044').length === 1);
  check('the certificate row holds the readable text and the hidden id', cTab5.some(r => r[13] === certId && String(r[11]).includes('Rest for one day')));
  await doc.from('certificates').update({ data: { prn: '0044', patientName: 'Meena Joshi', type: 'Medical Certificate', date: '2026-10-05', content: 'Rest for two days now.' } }).eq('id', certId);
  const r6 = await runSheetsSyncOnce({ client: fake });
  const cTab6 = fake.sheets.get(SHEET_ID).get(CERTIFICATE_TAB);
  check('a certificate edit updates the same row', r6.certificatesUpdated === 1 && r6.certificatesAppended === 0 && cTab6.filter(r => r[13] === certId).length === 1 && String(cTab6.find(r => r[13] === certId)[11]).includes('two days'));

  console.log('\nOld PRN formats and duplicates');
  const rowsDup = fake.sheets.get(SHEET_ID).get(TAB);
  rowsDup.push(Object.assign(Array(44).fill('-'), { 2: '43', 3: 'Ravi Kumar', 13: '1' }));
  rowsDup.push(Object.assign(Array(44).fill('-'), { 2: '0043', 3: 'Ravi Kumar dup', 13: '1 (Initial)' }));
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId);
  const before = rowsDup.length;
  const r7 = await runSheetsSyncOnce({ client: fake });
  const rows5 = fake.sheets.get(SHEET_ID).get(TAB);
  check('full resync updates in place and adds nothing', r7.claimed === 4 && r7.appended === 0 && r7.updated === 4, JSON.stringify(r7));
  check('extra rows with the same visit ("43" and "0043") were left untouched, the first match was updated', rows5[before - 2][2] === '43' && rows5[before - 2][6] === '-' && rows5.filter(r => r[2] === '0043').length === 2);
  check('no row was ever deleted (duplicates are left for a human)', rows5.length === before && rows5[before - 1][3] === 'Ravi Kumar dup');

  console.log('\nGoogle says "too many requests"');
  await doc.from('visits').update({ status: 'Completed', notes: { doctorNotes: 'again', feesCharged: 1 } }).eq('id', vA2.id);
  fake.state.failWith = new SheetsError('Quota exceeded', 429);
  const r8 = await runSheetsSyncOnce({ client: fake });
  check('the failure is reported and nothing is lost', r8.failedClinics === 1 && r8.claimed === 1, JSON.stringify(r8));
  const { data: cs } = await admin.from('clinic_sheets').select('last_error, next_try_at').eq('clinic_id', clinicId).single();
  check('the clinic waits before the next try and keeps the error text', cs.last_error?.includes('Quota') && new Date(cs.next_try_at) > new Date());
  const { data: still } = await admin.from('visits').select('sheet_synced_at, updated_at, sheet_claimed_until').eq('id', vA2.id).single();
  check('the visit is still waiting (not marked written, claim released)', new Date(still.sheet_synced_at) < new Date(still.updated_at) && still.sheet_claimed_until === null);
  const r9 = await runSheetsSyncOnce({ client: fake });
  check('during the wait the clinic is skipped', r9.claimed === 0);
  fake.state.failWith = null;
  await admin.from('clinic_sheets').update({ next_try_at: null }).eq('clinic_id', clinicId);
  const r10 = await runSheetsSyncOnce({ client: fake });
  check('after the wait the visit is written', r10.claimed === 1 && r10.updated === 1 && r10.failedClinics === 0, JSON.stringify(r10));
  const { data: cs2 } = await admin.from('clinic_sheets').select('last_error, last_sync_at').eq('clinic_id', clinicId).single();
  check('the error is cleared after a good run', cs2.last_error === null && cs2.last_sync_at !== null);

  console.log('\nAn edit made while the sheet is being written');
  await doc.from('visits').update({ status: 'Completed', notes: { doctorNotes: 'v1', feesCharged: 1 } }).eq('id', vB1.id);
  fake.state.onUpdate = async () => {
    fake.state.onUpdate = null;
    await doc.from('visits').update({ notes: { doctorNotes: 'v2 typed during sync', feesCharged: 1 } }).eq('id', vB1.id);
  };
  await runSheetsSyncOnce({ client: fake });
  const { data: mid } = await admin.from('visits').select('sheet_synced_at, updated_at').eq('id', vB1.id).single();
  check('that visit is still marked as waiting', new Date(mid.updated_at) > new Date(mid.sheet_synced_at));
  const r11 = await runSheetsSyncOnce({ client: fake });
  const rowB = fake.sheets.get(SHEET_ID).get(TAB).find(r => r[2] === '0043' && r[28] === 'v2 typed during sync');
  check('the next run writes the newer version', r11.claimed === 1 && Boolean(rowB));

  console.log('\nTwo workers at once');
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId);
  const [c1, c2] = await Promise.all([
    sbRequest('/rest/v1/rpc/claim_sheet_visits', { method: 'POST', body: { p_limit: 2 } }),
    sbRequest('/rest/v1/rpc/claim_sheet_visits', { method: 'POST', body: { p_limit: 2 } }),
  ]);
  const ids1 = (c1.json || []).map(v => v.id);
  const ids2 = (c2.json || []).map(v => v.id);
  check('two claims never share a visit', ids1.every(id => !ids2.includes(id)) && ids1.length + ids2.length === 4, `${ids1.length} + ${ids2.length}`);
  const r12 = await runSheetsSyncOnce({ client: fake });
  check('claimed visits are not handed out again within 5 minutes', r12.claimed === 0);
  await admin.from('visits').update({ sheet_claimed_until: null }).eq('clinic_id', clinicId);

  console.log('\nNo sheet linked');
  await admin.from('clinic_sheets').delete().eq('clinic_id', clinicId);
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId);
  const r13 = await runSheetsSyncOnce({ client: fake });
  check('a clinic without a linked sheet is never written anywhere', r13.claimed === 0);

  await googleDriveMode({ clinicId, doc, fake, ownerId: created.user, visitId: vA2.id });
}

// ---------- "Create my sheet": Google Drive mode, against a pretend Google ----------
async function googleDriveMode({ clinicId, doc, fake, ownerId, visitId }) {
  console.log('\nGoogle Drive mode: pieces');
  const gd = await import('../server/googleDrive.js');
  const { handleSheetsApi, handleGoogleCallback } = await import('../server/sheetsApi.js');
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id\n'; // a copied secret can end with a newline
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret\n';
  process.env.SHEETS_TOKEN_KEY = crypto.randomBytes(32).toString('base64');
  const cfg = gd.googleDriveConfig();
  check('Drive mode turns on only with all three settings and a 32-byte key', Boolean(cfg) && cfg.key.length === 32);
  check('a stray newline in the Google client settings is ignored', cfg.clientId === 'test-client-id' && cfg.clientSecret === 'test-client-secret');
  const blob = gd.encryptToken('rt-plain-secret', cfg.key);
  const otherKey = crypto.randomBytes(32);
  let wrongKeyFails = false; try { gd.decryptToken(blob, otherKey); } catch { wrongKeyFails = true; }
  let tamperFails = false; try {
    const parts = blob.split('.');
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('A') ? 'B' : 'A') + parts[3].slice(-1);
    gd.decryptToken(parts.join('.'), cfg.key);
  } catch { tamperFails = true; }
  check('a stored token is encrypted, opens only with the right key, and cannot be altered', !blob.includes('rt-plain-secret') && gd.decryptToken(blob, cfg.key) === 'rt-plain-secret' && wrongKeyFails && tamperFails);

  const g = { n: 0, refreshes: 0, revoked: [], refreshMode: 'ok', scope: `openid email ${gd.DRIVE_FILE_SCOPE}`, email: 'doctor@gmail.test', lastVerifier: '', lastRedirect: '' };
  const idTok = email => ['x', Buffer.from(JSON.stringify({ email, email_verified: true })).toString('base64url'), 'y'].join('.');
  gd.setGoogleFetchForTests(async (url, init) => {
    const p = new URLSearchParams(init.body);
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (url === 'https://oauth2.googleapis.com/token' && p.get('grant_type') === 'authorization_code') {
      g.n++; g.lastVerifier = p.get('code_verifier'); g.lastRedirect = p.get('redirect_uri');
      return reply(200, { access_token: `at-${g.n}`, refresh_token: `rt-secret-${g.n}`, expires_in: 3600, scope: g.scope, id_token: idTok(g.email) });
    }
    if (url === 'https://oauth2.googleapis.com/token' && p.get('grant_type') === 'refresh_token') {
      g.refreshes++;
      return g.refreshMode === 'dead' ? reply(400, { error: 'invalid_grant' }) : reply(200, { access_token: 'at-refreshed', expires_in: 3600 });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') { g.revoked.push(p.get('token')); return reply(200, {}); }
    return reply(404, {});
  });

  const owner = { userId: ownerId, clinicId, role: 'owner', name: 'Test Doctor', clinicCode: 'X' };
  const call = async (pathname, { origin = 'https://homeos.in', body = {}, auth = owner, method = 'POST' } = {}) => {
    const out = {};
    const req = { method, headers: { origin, host: 'api.test', 'x-forwarded-proto': 'https' }, auth, socket: {} };
    await handleSheetsApi(req, {}, pathname, (status, json) => { out.status = status; out.json = json; }, async () => body, fake);
    return out;
  };
  const back = async params => {
    const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(b) { this.body = b || ''; } };
    const req = { method: 'GET', headers: { host: 'api.test', 'x-forwarded-proto': 'https' }, socket: {} };
    await handleGoogleCallback(req, res, new URLSearchParams(params), fake);
    return res;
  };
  const startOnce = async () => {
    const st = await call('/api/sheets/google/start');
    const u = new URL(st.json?.url || 'https://x.invalid');
    return { st, u, state: u.searchParams.get('state') };
  };

  console.log('\nGoogle Drive mode: step 1, sending the owner to Google');
  const { st, u, state } = await startOnce();
  const scopes = (u.searchParams.get('scope') || '').split(' ');
  check('start gives a Google address with our client, PKCE (S256), offline access and a state', st.status === 200 && u.origin === 'https://accounts.google.com' && u.searchParams.get('client_id') === 'test-client-id' && u.searchParams.get('code_challenge_method') === 'S256' && u.searchParams.get('access_type') === 'offline' && (state || '').length >= 40, JSON.stringify(st.json));
  check('it asks only for drive.file (files HomeoOS makes), not the whole Drive or all sheets', scopes.includes(gd.DRIVE_FILE_SCOPE) && !scopes.some(x => /auth\/(drive|spreadsheets)$/.test(x)), scopes.join(' '));
  check('Google is told to come back to this server', u.searchParams.get('redirect_uri') === 'https://api.test/api/sheets/google/callback');
  const { data: startRows } = await admin.from('sheet_google_starts').select('state_hash, return_origin').eq('clinic_id', clinicId);
  check('only a hash of the state is saved, with our own website as the way back', startRows?.length === 1 && startRows[0].state_hash !== state && startRows[0].state_hash === gd.sha256hex(state) && startRows[0].return_origin === 'https://homeos.in');
  const evil = await call('/api/sheets/google/start', { origin: 'https://evil.example' });
  check('a start from a stranger\'s website is refused (no way to bounce the owner elsewhere)', evil.status === 400 && evil.json?.error === 'BAD_ORIGIN');
  const saveKey = process.env.SHEETS_TOKEN_KEY; delete process.env.SHEETS_TOKEN_KEY;
  const off = await call('/api/sheets/google/start');
  process.env.SHEETS_TOKEN_KEY = saveKey;
  check('without the settings the server says it is not set up', off.status === 503 && off.json?.error === 'GOOGLE_NOT_CONFIGURED');

  console.log('\nGoogle Drive mode: step 2, coming back from Google');
  const bad = await back({ state: 'made-up-state-value', code: 'c' });
  check('an unknown state is refused with a plain page, no redirect', bad.status === 400 && !bad.headers?.Location);
  await admin.from('visits').update({ sheet_synced_at: new Date().toISOString() }).eq('clinic_id', clinicId);
  const ok1 = await back({ state, code: 'good-code' });
  check('a good answer sends the owner back to our website with "connected"', ok1.status === 302 && ok1.headers.Location === 'https://homeos.in/?sheets=connected', `${ok1.status} ${ok1.headers?.Location}`);
  const challenge = Buffer.from(crypto.createHash('sha256').update(g.lastVerifier).digest()).toString('base64url');
  check('the PKCE secret sent to Google matches the challenge from step 1', challenge === u.searchParams.get('code_challenge') && g.lastRedirect === 'https://api.test/api/sheets/google/callback');
  const { data: row1 } = await admin.from('clinic_sheets').select('*').eq('clinic_id', clinicId).single();
  check('a new sheet was made in the owner\'s Drive and linked in Google mode', row1?.mode === 'google' && fake.created.length === 1 && row1.spreadsheet_id === fake.created[0].id && row1.google_email === 'doctor@gmail.test' && !row1.needs_reconnect);
  const book1 = fake.sheets.get(row1.spreadsheet_id);
  check('the callback only makes the sheet; the tabs come after (no long blank page)', book1.size === 1 && !book1.has('Read me'), [...book1.keys()].join());
  check('the refresh token is saved encrypted, never in plain text', row1.refresh_token_enc && !row1.refresh_token_enc.includes('rt-secret') && gd.decryptToken(row1.refresh_token_enc, gd.googleDriveConfig().key) === 'rt-secret-1');
  const { count: waiting } = await admin.from('visits').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).is('sheet_synced_at', null);
  check('all the clinic\'s visits are queued to be copied into the new sheet', waiting === 4, `${waiting}`);
  const exchangesBefore = g.n;
  const again = await back({ state, code: 'good-code' });
  check('opening the Google link again (reload/Back) just goes home to the Sheet window, nothing is redone', again.status === 302 && again.headers.Location === 'https://homeos.in/?sheets=check' && g.n === exchangesBefore && fake.created.length === 1, `${again.status} ${again.headers?.Location}`);
  const forged = await back({ state: `made-up.${Buffer.from('https://evil.example').toString('base64url')}`, code: 'c' });
  check('a made-up link naming a stranger\'s website is refused with a plain page (no redirect there)', forged.status === 400 && !forged.headers?.Location);
  const stat = await call('/api/sheets/status', { method: 'GET' });
  const statText = JSON.stringify(stat.json);
  check('status shows Google mode, the Google account and no token', stat.json?.mode === 'google' && stat.json.googleEmail === 'doctor@gmail.test' && !/rt-secret|refresh_token|v1\./.test(statText), statText);

  console.log('\nGoogle Drive mode: the sheet\'s name');
  const nameGet = await call('/api/sheets/name', { method: 'GET' });
  check('the owner can see the sheet\'s current name', nameGet.status === 200 && nameGet.json?.title === 'HomeOS - Sheets Test', JSON.stringify(nameGet.json));
  const renamed = await call('/api/sheets/name', { body: { title: '  Clinic   visits\n2026 ' } });
  check('renaming changes only the file name (cleaned of line breaks and extra spaces)', renamed.status === 200 && renamed.json?.title === 'Clinic visits 2026' && fake.titles.get(row1.spreadsheet_id) === 'Clinic visits 2026' && fake.sheets.get(row1.spreadsheet_id).has(row1.tab_name), JSON.stringify(renamed.json));
  const blank = await call('/api/sheets/name', { body: { title: '   ' } });
  const tooLong = await call('/api/sheets/name', { body: { title: 'x'.repeat(101) } });
  check('an empty or over-long name is refused and nothing changes', blank.status === 400 && tooLong.status === 400 && fake.titles.get(row1.spreadsheet_id) === 'Clinic visits 2026');
  const { data: rowAfterName } = await admin.from('clinic_sheets').select('spreadsheet_id, tab_name').eq('clinic_id', clinicId).single();
  check('the connection itself is unchanged by a rename', rowAfterName.spreadsheet_id === row1.spreadsheet_id && rowAfterName.tab_name === row1.tab_name);

  console.log('\nGoogle Drive mode: the copy itself');
  const tokenClient = sheet => {
    let ready = false;
    const token = async () => {
      if (ready) return;
      await gd.accessTokenForClinic(sheet.clinic_id, sheet.refresh_token_enc);
      ready = true;
    };
    return {
      ...fake,
      async info(id) { await token(); return fake.info(id); },
      async readValues(id, range) { await token(); return fake.readValues(id, range); },
      async writeValues(id, range, values) { await token(); return fake.writeValues(id, range, values); },
      async batchUpdate(id, reqs) { await token(); return fake.batchUpdate(id, reqs); },
      async readRows(...a) { await token(); return fake.readRows(...a); },
      async updateRows(...a) { await token(); return fake.updateRows(...a); },
      async appendRows(...a) { await token(); return fake.appendRows(...a); },
    };
  };
  const w1 = await runSheetsSyncOnce({ clientFor: tokenClient });
  check('the worker uses the owner\'s Google access and writes the visits', w1.claimed === 4 && w1.appended === 4 && g.refreshes === 1, JSON.stringify(w1));
  const vTab1 = book1.get(row1.tab_name);
  check('the first copy built the section bar and all 43 headers', vTab1[0][0] === 'PATIENT' && vTab1[1].length === 44 && vTab1[1][35] === 'Treating Doctor' && vTab1[1][42] === 'Entered By (who typed)');
  check('the Patients, Certificates and Read me tabs were made', book1.has(PATIENT_TAB) && book1.has(CERTIFICATE_TAB) && book1.has('Read me'));
  const chk = await call('/api/sheets/check');
  check('check reports a healthy sheet with the new layout', chk.status === 200 && chk.json?.check?.ok === true && chk.json.check.layoutVersion === 2, JSON.stringify(chk.json));

  console.log('\nGoogle Drive mode: nudge and repair');
  await doc.from('visits').update({ notes: { doctorNotes: 'nudged note', feesCharged: 2 } }).eq('id', visitId);
  const nudge = await call('/api/sheets/sync-now');
  check('sync-now copies the recent edit without waiting for the minute timer', nudge.status === 200 && nudge.json?.success === true && nudge.json.updated >= 1, JSON.stringify(nudge.json));
  const repair = await call('/api/sheets/repair');
  check('repair rebuilds the layout and copies the clinic again', repair.status === 200 && repair.json?.success === true && repair.json.repaired === true, JSON.stringify(repair.json));

  console.log('\nGoogle Drive mode: the owner removes HomeoOS from their Google account');
  g.refreshMode = 'dead';
  gd.forgetAccessToken(clinicId);
  await admin.from('visits').update({ sheet_synced_at: null }).eq('clinic_id', clinicId);
  const w2 = await runSheetsSyncOnce({ clientFor: tokenClient });
  const { data: row2 } = await admin.from('clinic_sheets').select('needs_reconnect, last_error').eq('clinic_id', clinicId).single();
  check('the clinic is marked "reconnect" and nothing is lost', w2.failedClinics === 1 && row2.needs_reconnect === true && /Reconnect/.test(row2.last_error || ''), JSON.stringify(w2));
  const w3 = await runSheetsSyncOnce({ clientFor: tokenClient });
  check('until reconnected, the worker leaves that clinic alone (no retries every minute)', w3.claimed === 0);
  const stat2 = await call('/api/sheets/status', { method: 'GET' });
  check('status tells the owner to reconnect', stat2.json?.needsReconnect === true);
  const chk2 = await call('/api/sheets/check');
  check('check also tells the owner to reconnect', chk2.status === 200 && chk2.json?.check?.needsReconnect === true);

  console.log('\nGoogle Drive mode: reconnecting');
  g.refreshMode = 'ok';
  const r1 = await startOnce();
  const ok2 = await back({ state: r1.state, code: 'code-2' });
  const { data: row3 } = await admin.from('clinic_sheets').select('*').eq('clinic_id', clinicId).single();
  check('same Google account: the same sheet is kept, the flag is cleared', ok2.headers.Location.endsWith('=connected') && row3.spreadsheet_id === row1.spreadsheet_id && fake.created.length === 1 && !row3.needs_reconnect);
  check('same Google account: the old token is NOT cancelled (that would cancel the new one too)', g.revoked.length === 0, g.revoked.join());
  const w4 = await runSheetsSyncOnce({ clientFor: tokenClient });
  check('after reconnecting, the waiting visits are written', w4.claimed === 4 && w4.failedClinics === 0, JSON.stringify(w4));
  g.email = 'other@gmail.test';
  const r2 = await startOnce();
  await back({ state: r2.state, code: 'code-3' });
  const { data: row4 } = await admin.from('clinic_sheets').select('*').eq('clinic_id', clinicId).single();
  check('a different Google account gets its own new sheet, and the old account\'s access is given back', fake.created.length === 2 && row4.spreadsheet_id === fake.created[1].id && row4.google_email === 'other@gmail.test' && g.revoked.includes('rt-secret-2'), g.revoked.join());

  console.log('\nGoogle Drive mode: Google refuses part of the setup');
  // The connection must survive a refused tab (the real bug: an unquoted "Read me" made every connect fail).
  const flaky = failOn => ({
    ...fake,
    async createSpreadsheet(...a) { if (failOn === 'create') throw new SheetsError('Google says no (create)', 500); return fake.createSpreadsheet(...a); },
    async info(id) { if (failOn === 'info-gone') throw new SheetsError('Requested entity was not found.', 404); if (failOn === 'info-down') throw new SheetsError('Backend error', 503); return fake.info(id); },
    async writeValues(id, range, values) { if (failOn === 'tabs' && /Read me/.test(range)) throw new SheetsError('Unable to parse range', 400); return fake.writeValues(id, range, values); },
  });
  const backWith = async (params, client) => {
    const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(b) { this.body = b || ''; } };
    const req = { method: 'GET', headers: { host: 'api.test', 'x-forwarded-proto': 'https' }, socket: {} };
    await handleGoogleCallback(req, res, new URLSearchParams(params), client);
    return res;
  };
  await admin.from('clinic_sheets').delete().eq('clinic_id', clinicId);
  g.email = 'flaky@gmail.test';
  const createdBefore = fake.created.length;

  const f1 = await startOnce();
  const failCreate = await backWith({ state: f1.state, code: 'code-f1' }, flaky('create'));
  const { data: afterCreateFail } = await admin.from('clinic_sheets').select('clinic_id').eq('clinic_id', clinicId);
  check('if Google will not create the sheet: owner sees the step, nothing is saved, token given back', failCreate.headers.Location === 'https://homeos.in/?sheets=failed&why=create' && (afterCreateFail || []).length === 0 && g.revoked.includes(`rt-secret-${g.n}`), failCreate.headers?.Location);

  const f2 = await startOnce();
  const tabsFail = await backWith({ state: f2.state, code: 'code-f2' }, flaky('tabs'));
  const { data: rowT } = await admin.from('clinic_sheets').select('*').eq('clinic_id', clinicId).maybeSingle();
  check('the connection is saved and reported as connected', tabsFail.headers.Location === 'https://homeos.in/?sheets=connected' && rowT?.mode === 'google' && rowT.spreadsheet_id === fake.created[fake.created.length - 1].id && !rowT.needs_reconnect && !rowT.last_sync_at, tabsFail.headers?.Location);
  check('exactly one sheet was made (no orphan)', fake.created.length === createdBefore + 1, `${fake.created.length - createdBefore}`);
  const statT = await call('/api/sheets/status', { method: 'GET' });
  check('after a refresh the status still says connected, with the link', statT.json?.connected === true && statT.json.mode === 'google' && !!statT.json.sheetUrl, JSON.stringify(statT.json));
  const flakyFor = sheet => ({ ...tokenClient(sheet), writeValues: flaky('tabs').writeValues });
  const wBad = await runSheetsSyncOnce({ clientFor: flakyFor });
  const statBad = await call('/api/sheets/status', { method: 'GET' });
  check('if Google refuses a tab, the clinic stays connected and the owner sees Google\'s reason', wBad.failedClinics === 1 && statBad.json?.connected === true && /Unable to parse range/.test(statBad.json.lastError || ''), JSON.stringify(statBad.json));
  await admin.from('clinic_sheets').update({ next_try_at: null }).eq('clinic_id', clinicId);
  const wFix = await runSheetsSyncOnce({ clientFor: tokenClient });
  const { data: rowFixed } = await admin.from('clinic_sheets').select('last_error').eq('clinic_id', clinicId).single();
  check('the next copy builds the missing tabs, writes the visits and clears the note', wFix.claimed === 4 && wFix.failedClinics === 0 && !rowFixed.last_error && fake.sheets.get(rowT.spreadsheet_id).has('Read me'), JSON.stringify(wFix));


  const f3 = await startOnce();
  const retry = await backWith({ state: f3.state, code: 'code-f3' }, fake);
  const { data: rowR } = await admin.from('clinic_sheets').select('spreadsheet_id').eq('clinic_id', clinicId).single();
  check('pressing the button again keeps the same sheet and makes no second one', retry.headers.Location.endsWith('=connected') && rowR.spreadsheet_id === rowT.spreadsheet_id && fake.created.length === createdBefore + 1);

  const f4 = await startOnce();
  const down = await backWith({ state: f4.state, code: 'code-f4' }, flaky('info-down'));
  check('a Google hiccup while checking the old sheet stops BEFORE making a new one', down.headers.Location.endsWith('why=create') && fake.created.length === createdBefore + 1);

  const f5 = await startOnce();
  const goneSheet = await backWith({ state: f5.state, code: 'code-f5' }, flaky('info-gone'));
  const { data: rowG } = await admin.from('clinic_sheets').select('spreadsheet_id').eq('clinic_id', clinicId).single();
  check('if the owner deleted the sheet in Drive, a fresh one is made and linked', goneSheet.headers.Location.endsWith('=connected') && fake.created.length === createdBefore + 2 && rowG.spreadsheet_id === fake.created[fake.created.length - 1].id && rowG.spreadsheet_id !== rowT.spreadsheet_id);
  // A brand-new clinic with no patients yet still gets a complete sheet on the first pass.
  // The owner already owns a clinic, so create this fixture with the admin key instead of the
  // self-service RPC (which now refuses a second owned clinic by design).
  const emptyId = crypto.randomUUID();
  const emptyCode = `SHE${Date.now().toString(36)}`.toUpperCase().slice(0, 32);
  const { error: emptyErr } = await admin.from('clinics').insert({ id: emptyId, code: emptyCode, name: 'Empty Test' });
  if (emptyErr) throw new Error(emptyErr.message);
  await admin.from('hosted_clinics').insert({ clinic_id: emptyId });
  await admin.from('clinic_members').insert({ clinic_id: emptyId, user_id: created.user, role: 'owner' });
  created.extraClinics.push(emptyId);
  const emptySheetId = await fake.createSpreadsheet('HomeoOS visits - Empty Test', 'Dr_Empty');
  await admin.from('clinic_sheets').insert({ clinic_id: emptyId, spreadsheet_id: emptySheetId, tab_name: 'Dr_Empty' });
  // The live server's once-a-minute worker shares this database and may hold this clinic for a moment; retry.
  for (let i = 0; i < 5 && !fake.sheets.get(emptySheetId).has('Read me'); i++) {
    if (i) await new Promise(r => setTimeout(r, 3000));
    await admin.from('clinic_sheets').update({ next_try_at: null, last_error: null }).eq('clinic_id', emptyId);
    await runSheetsSyncOnce({ client: fake });
  }
  const emptyBook = fake.sheets.get(emptySheetId);
  const { data: emptyRow } = await admin.from('clinic_sheets').select('last_sync_at').eq('clinic_id', emptyId).single();
  check('an empty clinic\'s new sheet still gets its headers and all tabs on the first pass', emptyBook.get('Dr_Empty')?.[1]?.[0] && emptyBook.has(PATIENT_TAB) && emptyBook.has(CERTIFICATE_TAB) && emptyBook.has('Read me') && !!emptyRow.last_sync_at, [...emptyBook.keys()].join());
  await admin.from('clinic_sheets').delete().eq('clinic_id', emptyId);
  await admin.from('clinic_sheets').delete().eq('clinic_id', clinicId);
  await admin.from('clinic_sheets').upsert({ clinic_id: clinicId, spreadsheet_id: row4.spreadsheet_id, tab_name: row4.tab_name, is_master: false, mode: 'google', google_email: 'other@gmail.test', refresh_token_enc: row4.refresh_token_enc, needs_reconnect: false }, { onConflict: 'clinic_id' });
  g.email = 'other@gmail.test';

  console.log('\nGoogle Drive mode: refusals');
  const r3 = await startOnce();
  const cancel = await back({ state: r3.state, error: 'access_denied' });
  check('pressing Cancel on Google\'s screen comes back as "cancelled" and changes nothing', cancel.headers.Location.endsWith('=cancelled'));
  g.scope = 'openid email';
  const r4 = await startOnce();
  const before = g.revoked.length;
  const noPerm = await back({ state: r4.state, code: 'code-4' });
  check('if the Drive box was unticked, nothing is saved and that token is given back', noPerm.headers.Location.endsWith('=no-permission') && g.revoked.length === before + 1);
  g.scope = `openid email ${gd.DRIVE_FILE_SCOPE}`;
  const st5 = gd.newState();
  await admin.from('sheet_google_starts').insert({ state_hash: st5.hash, user_id: crypto.randomUUID(), clinic_id: clinicId, code_verifier: 'v', return_origin: 'https://homeos.in', expires_at: new Date(Date.now() + 60000).toISOString() });
  const notOwner = await back({ state: st5.state, code: 'code-5' });
  check('someone who is not the clinic owner cannot finish a connection', notOwner.headers.Location.endsWith('=not-owner'));
  const st6 = gd.newState();
  await admin.from('sheet_google_starts').insert({ state_hash: st6.hash, user_id: ownerId, clinic_id: clinicId, code_verifier: 'v', return_origin: 'https://homeos.in', expires_at: new Date(Date.now() - 1000).toISOString() });
  const expired = await back({ state: st6.state, code: 'code-6' });
  check('an answer after 10 minutes is refused and the owner is told why', expired.status === 302 && expired.headers.Location === 'https://homeos.in/?sheets=expired', `${expired.status} ${expired.headers?.Location}`);
  const { data: row5 } = await admin.from('clinic_sheets').select('spreadsheet_id, google_email').eq('clinic_id', clinicId).single();
  check('none of the refused attempts changed the linked sheet', row5.spreadsheet_id === row4.spreadsheet_id && row5.google_email === 'other@gmail.test');
  const { data: browserSees, error: browserErr } = await doc.from('sheet_google_starts').select('*');
  const { data: browserSheets } = await doc.from('clinic_sheets').select('refresh_token_enc');
  check('a signed-in browser can read neither the pending starts nor the stored token', (browserErr || (browserSees || []).length === 0) && (browserSheets || []).length === 0);

  console.log('\nGoogle Drive mode: disconnect');
  const disc = await call('/api/sheets/disconnect');
  const { data: gone } = await admin.from('clinic_sheets').select('clinic_id').eq('clinic_id', clinicId);
  check('disconnect removes the link and gives the Google access back; the sheet stays in the Drive', disc.status === 200 && (gone || []).length === 0 && g.revoked.includes('rt-secret-3') && fake.sheets.has(row4.spreadsheet_id), g.revoked.join());
  gd.setGoogleFetchForTests(null);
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
