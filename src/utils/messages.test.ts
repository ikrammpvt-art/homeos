import { describe, expect, it } from 'vitest';
import type { OpdVisit, Patient } from '../types';
import {
  MESSAGE_TEMPLATE_BODY_MAX,
  MESSAGE_TEMPLATE_NAME_MAX,
  MESSAGE_TOKENS,
  addDaysISO,
  buildNewPatientCandidates,
  buildOverdueCandidates,
  buildWhatsAppUrl,
  clinicTodayISO,
  daysBetweenISO,
  filterCandidatesBySearch,
  filterCandidatesByStatus,
  formatMessageDate,
  greetingName,
  lastActionLabel,
  newPatientDateRange,
  parsePatientDate,
  reminderForCandidate,
  reminderKey,
  renderMessageTemplate,
  templateProblem,
  toTenDigitMobile,
  whatsAppPhone,
  type MessageCandidate,
  type MessageReminderRow,
} from './messages';

const patient = (id: string, extra: Partial<Patient> = {}): Patient =>
  ({
    id,
    prn: '0001',
    title: 'Mr.',
    firstName: 'Asha',
    middleName: '',
    surname: 'Patil',
    phone: '9876543210',
    registeredDate: '2026-12-21',
    ...extra,
  }) as Patient;

const visit = (id: string, patientId: string, date: string, extra: Partial<OpdVisit> = {}): OpdVisit =>
  ({
    id,
    patientId,
    prn: '0001',
    visitNo: 1,
    date,
    status: 'Completed',
    followUpDate: '',
    ...extra,
  }) as OpdVisit;

const reminder = (extra: Partial<MessageReminderRow> = {}): MessageReminderRow =>
  ({
    id: 'rem-1',
    clinicId: 'clinic-1',
    patientId: 'p1',
    kind: 'new_patient',
    sourceVisitId: null,
    anchorDate: '2026-12-21',
    status: 'opened',
    lastOpenedAt: '2026-12-21T04:00:00.000Z',
    contactedAt: null,
    skippedAt: null,
    createdAt: '2026-12-21T04:00:00.000Z',
    updatedAt: '2026-12-21T04:00:00.000Z',
    ...extra,
  });

describe('India calendar dates', () => {
  it('clinicTodayISO uses Asia/Kolkata, including the midnight boundary', () => {
    expect(clinicTodayISO(new Date('2026-12-20T18:29:59.000Z'))).toBe('2026-12-20');
    expect(clinicTodayISO(new Date('2026-12-20T18:30:00.000Z'))).toBe('2026-12-21');
    expect(clinicTodayISO(new Date('2026-12-21T17:59:59.000Z'))).toBe('2026-12-21');
    expect(clinicTodayISO(new Date('2026-12-21T18:30:00.000Z'))).toBe('2026-12-22');
    expect(clinicTodayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('parsePatientDate reads the accepted formats and trims spaces', () => {
    expect(parsePatientDate('2026-12-21')).toBe('2026-12-21');
    expect(parsePatientDate(' 2026-12-21 ')).toBe('2026-12-21');
    expect(parsePatientDate('21-12-26')).toBe('2026-12-21');
    expect(parsePatientDate('21-12-2026')).toBe('2026-12-21');
    expect(parsePatientDate('21/12/2026')).toBe('2026-12-21');
    expect(parsePatientDate('29-02-2024')).toBe('2024-02-29');
  });

  it('parsePatientDate maps 2-digit years 00-69 to 2000-2069 and 70-99 to 1970-1999', () => {
    expect(parsePatientDate('01-01-00')).toBe('2000-01-01');
    expect(parsePatientDate('31-12-69')).toBe('2069-12-31');
    expect(parsePatientDate('01-01-70')).toBe('1970-01-01');
    expect(parsePatientDate('31-12-99')).toBe('1999-12-31');
  });

  it('parsePatientDate rejects missing, malformed and impossible dates', () => {
    expect(parsePatientDate(null)).toBeNull();
    expect(parsePatientDate(undefined)).toBeNull();
    expect(parsePatientDate('')).toBeNull();
    expect(parsePatientDate('   ')).toBeNull();
    expect(parsePatientDate('2026-02-30')).toBeNull();
    expect(parsePatientDate('29-02-2025')).toBeNull();
    expect(parsePatientDate('31-04-2026')).toBeNull();
    expect(parsePatientDate('2026-2-1')).toBeNull();
    expect(parsePatientDate('21/12/26')).toBeNull();
    expect(parsePatientDate('21.12.2026')).toBeNull();
    expect(parsePatientDate('2026-12-21T10:00:00Z')).toBeNull();
    expect(parsePatientDate('not a date')).toBeNull();
  });

  it('addDaysISO crosses months, years and leap days', () => {
    expect(addDaysISO('2026-12-21', 1)).toBe('2026-12-22');
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysISO('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysISO('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysISO('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDaysISO('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDaysISO('2026-12-21', 0)).toBe('2026-12-21');
    expect(addDaysISO('bad', 1)).toBe('');
  });

  it('daysBetweenISO counts calendar days', () => {
    expect(daysBetweenISO('2026-12-19', '2026-12-21')).toBe(2);
    expect(daysBetweenISO('2026-12-21', '2026-12-21')).toBe(0);
    expect(daysBetweenISO('2026-12-22', '2026-12-21')).toBe(-1);
    expect(daysBetweenISO('2026-02-28', '2026-03-01')).toBe(1);
    expect(daysBetweenISO('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetweenISO('bad', '2026-12-21')).toBeNaN();
  });

  it('formatMessageDate gives a long date and empty text for invalid dates', () => {
    expect(formatMessageDate('2026-12-21')).toBe('21 December 2026');
    expect(formatMessageDate('2026-01-05')).toBe('5 January 2026');
    expect(formatMessageDate('')).toBe('');
    expect(formatMessageDate('bad')).toBe('');
  });

  it('newPatientDateRange builds presets and custom ranges inclusively', () => {
    expect(newPatientDateRange('today', '2026-12-21')).toEqual({ from: '2026-12-21', to: '2026-12-21' });
    expect(newPatientDateRange('yesterday', '2026-12-21')).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(newPatientDateRange('last7', '2026-12-21')).toEqual({ from: '2026-12-15', to: '2026-12-21' });
    expect(newPatientDateRange('custom', '2026-12-21', '01-12-2026', '07-12-2026')).toEqual({
      from: '2026-12-01',
      to: '2026-12-07',
    });
    expect(newPatientDateRange('custom', '2026-12-21', '2026-12-05', '')).toEqual({
      from: '2026-12-05',
      to: '2026-12-05',
    });
    expect(newPatientDateRange('custom', '2026-12-21', '', '2026-12-05')).toEqual({
      from: '2026-12-05',
      to: '2026-12-05',
    });
    expect(newPatientDateRange('custom', '2026-12-21', '2026-12-07', '2026-12-01')).toEqual({
      from: '2026-12-01',
      to: '2026-12-07',
    });
    expect(newPatientDateRange('custom', '2026-12-21', 'bad', 'bad')).toEqual({
      from: '2026-12-21',
      to: '2026-12-21',
    });
  });
});

describe('reminderKey', () => {
  it('keys new patients by kind, patient and anchor date', () => {
    const a = reminderKey({ kind: 'new_patient', patientId: 'p1', sourceVisitId: null, anchorDate: '2026-12-21' });
    const same = reminderKey({ kind: 'new_patient', patientId: 'p1', sourceVisitId: 'v9', anchorDate: '2026-12-21' });
    const otherPatient = reminderKey({ kind: 'new_patient', patientId: 'p2', sourceVisitId: null, anchorDate: '2026-12-21' });
    const otherDate = reminderKey({ kind: 'new_patient', patientId: 'p1', sourceVisitId: null, anchorDate: '2026-12-20' });
    expect(same).toBe(a);
    expect(otherPatient).not.toBe(a);
    expect(otherDate).not.toBe(a);
  });

  it('keys overdue rows by kind, source visit and anchor date', () => {
    const a = reminderKey({ kind: 'overdue_followup', patientId: 'p1', sourceVisitId: 'v1', anchorDate: '2026-12-19' });
    const sameVisitOtherPatient = reminderKey({
      kind: 'overdue_followup',
      patientId: 'p2',
      sourceVisitId: 'v1',
      anchorDate: '2026-12-19',
    });
    const otherVisit = reminderKey({ kind: 'overdue_followup', patientId: 'p1', sourceVisitId: 'v2', anchorDate: '2026-12-19' });
    const otherDate = reminderKey({ kind: 'overdue_followup', patientId: 'p1', sourceVisitId: 'v1', anchorDate: '2026-12-18' });
    const newPatient = reminderKey({ kind: 'new_patient', patientId: 'p1', sourceVisitId: 'v1', anchorDate: '2026-12-19' });
    expect(sameVisitOtherPatient).toBe(a);
    expect(otherVisit).not.toBe(a);
    expect(otherDate).not.toBe(a);
    expect(newPatient).not.toBe(a);
  });

  it('stays distinct and matchable when an overdue source visit is null', () => {
    const a = reminderKey({ kind: 'overdue_followup', patientId: 'p1', sourceVisitId: null, anchorDate: '2026-12-19' });
    const b = reminderKey({ kind: 'overdue_followup', patientId: 'p2', sourceVisitId: null, anchorDate: '2026-12-19' });
    const c = reminderKey({ kind: 'overdue_followup', patientId: 'p1', sourceVisitId: '', anchorDate: '2026-12-19' });
    expect(a).toBe(c);
    expect(a).not.toBe(b);
  });
});

describe('new patient candidates', () => {
  it('includes patients whose anchor is inside the inclusive range', () => {
    const patients = [
      patient('p1', { registeredDate: '15-12-2026', firstName: 'Bina' }),
      patient('p2', { registeredDate: '2026-12-21', firstName: 'Asha' }),
      patient('p3', { registeredDate: '2026-12-14' }),
      patient('p4', { registeredDate: '2026-12-22' }),
    ];
    const list = buildNewPatientCandidates(patients, [], [], '2026-12-15', '2026-12-21');
    expect(list.map(c => c.patientId)).toEqual(['p2', 'p1']);
    expect(list[0]).toMatchObject({
      kind: 'new_patient',
      patientId: 'p2',
      sourceVisitId: null,
      anchorDate: '2026-12-21',
      patient: { id: 'p2' },
    });
  });

  it('falls back to the earliest valid visit date when registeredDate is missing or invalid', () => {
    const patients = [
      patient('p1', { registeredDate: '' }),
      patient('p2', { registeredDate: 'not a date' }),
      patient('p3', { registeredDate: '' }),
    ];
    const visits = [
      visit('v2', 'p1', '2026-12-20'),
      visit('v1', 'p1', '2026-12-18'),
      visit('vb', 'p1', 'bad-date'),
      visit('v3', 'p2', '2026-12-19', { status: 'Waiting' }),
      visit('v4', 'p2', '2026-12-17', { status: 'Completed' }),
    ];
    const list = buildNewPatientCandidates(patients, visits, [], '2026-12-15', '2026-12-21');
    expect(list.map(c => [c.patientId, c.anchorDate])).toEqual([
      ['p1', '2026-12-18'],
      ['p2', '2026-12-17'],
    ]);
  });

  it('excludes contacted and skipped rows for that date but keeps opened rows', () => {
    const patients = [patient('p1', { registeredDate: '2026-12-21' }), patient('p2', { registeredDate: '2026-12-21' })];
    const rows = [
      reminder({ patientId: 'p1', anchorDate: '2026-12-21', status: 'contacted' }),
      reminder({ id: 'r2', patientId: 'p2', anchorDate: '2026-12-21', status: 'opened' }),
    ];
    expect(buildNewPatientCandidates(patients, [], rows, '2026-12-21', '2026-12-21').map(c => c.patientId)).toEqual(['p2']);

    const skipped = [reminder({ patientId: 'p1', anchorDate: '2026-12-21', status: 'skipped' })];
    expect(buildNewPatientCandidates(patients, [], skipped, '2026-12-21', '2026-12-21').map(c => c.patientId)).toEqual(['p2']);
  });

  it('does not let a handled row from another date hide today', () => {
    const patients = [patient('p1', { registeredDate: '2026-12-21' })];
    const rows = [reminder({ patientId: 'p1', anchorDate: '2026-12-20', status: 'contacted' })];
    expect(buildNewPatientCandidates(patients, [], rows, '2026-12-21', '2026-12-21')).toHaveLength(1);
  });

  it('sorts newest anchor first, then formatted name, and never mutates inputs', () => {
    const patients = [
      patient('p1', { registeredDate: '2026-12-20', firstName: 'Zoya', title: 'Ms.' }),
      patient('p2', { registeredDate: '2026-12-21', firstName: 'Bina', title: 'Mrs.' }),
      patient('p3', { registeredDate: '2026-12-21', firstName: 'Asha', title: 'Mr.' }),
      patient('p4', { registeredDate: '2026-12-20', firstName: 'Asha', title: 'Dr.' }),
    ];
    const copy = JSON.stringify(patients);
    const list = buildNewPatientCandidates(patients, [], [], '2026-12-20', '2026-12-21');
    expect(list.map(c => c.patientId)).toEqual(['p3', 'p2', 'p4', 'p1']);
    expect(JSON.stringify(patients)).toBe(copy);
  });

  it('returns nothing for invalid or inverted ranges', () => {
    const patients = [patient('p1', { registeredDate: '2026-12-21' })];
    expect(buildNewPatientCandidates(patients, [], [], '2026-12-22', '2026-12-21')).toEqual([]);
    expect(buildNewPatientCandidates(patients, [], [], 'bad', '2026-12-21')).toEqual([]);
  });
});

describe('overdue follow-up candidates', () => {
  it('starts at exactly 2 calendar days overdue', () => {
    const patients = [patient('p1'), patient('p2'), patient('p3')];
    const visits = [
      visit('v1', 'p1', '2026-12-15', { followUpDate: '2026-12-19' }),
      visit('v2', 'p2', '2026-12-15', { followUpDate: '2026-12-20' }),
      visit('v3', 'p3', '2026-12-15', { followUpDate: '2026-12-21' }),
    ];
    const list = buildOverdueCandidates(patients, visits, [], '2026-12-21');
    expect(list.map(c => [c.patientId, c.sourceVisitId, c.anchorDate])).toEqual([['p1', 'v1', '2026-12-19']]);
  });

  it('requires a completed latest visit with a valid follow-up date', () => {
    const patients = [
      patient('p1'),
      patient('p2'),
      patient('p3'),
      patient('p4'),
      patient('p5'),
    ];
    const visits = [
      visit('v1', 'p1', '2026-12-10', { status: 'Waiting', followUpDate: '2026-12-15' }),
      visit('v2', 'p2', '2026-12-10', { status: 'In Consultation', followUpDate: '2026-12-15' }),
      visit('v3', 'p3', '2026-12-10', { status: 'Completed', followUpDate: 'bad' }),
      visit('v4', 'p4', '2026-12-10', { status: 'Completed', followUpDate: '' }),
      visit('v5', 'p5', '2026-12-10', { status: 'Completed', followUpDate: '2026-12-29' }),
    ];
    expect(buildOverdueCandidates(patients, visits, [], '2026-12-21')).toEqual([]);
  });

  it('removes the patient when a later return visit exists', () => {
    const patients = [patient('p1')];
    const visits = [
      visit('v1', 'p1', '2026-12-01', { visitNo: 1, followUpDate: '2026-12-10' }),
      visit('v2', 'p1', '2026-12-12', { visitNo: 2, followUpDate: '' }),
    ];
    expect(buildOverdueCandidates(patients, visits, [], '2026-12-21')).toEqual([]);

    const withNewDue = [
      visit('v1', 'p1', '2026-12-01', { visitNo: 1, followUpDate: '2026-12-10' }),
      visit('v2', 'p1', '2026-12-12', { visitNo: 2, followUpDate: '2026-12-18' }),
    ];
    expect(buildOverdueCandidates(patients, withNewDue, [], '2026-12-21')).toMatchObject([
      { kind: 'overdue_followup', patientId: 'p1', sourceVisitId: 'v2', anchorDate: '2026-12-18' },
    ]);
  });

  it('uses date then visit number, then id, to find the latest visit', () => {
    const patients = [patient('p1'), patient('p2')];
    const sameDay = [
      visit('v1', 'p1', '2026-12-12', { visitNo: 1, followUpDate: '2026-12-10' }),
      visit('v2', 'p1', '2026-12-12', { visitNo: 2, followUpDate: '2026-12-17' }),
    ];
    const sameDayReversed = [...sameDay].reverse();
    expect(buildOverdueCandidates(patients, sameDayReversed, [], '2026-12-21')[0].sourceVisitId).toBe('v2');

    const sameNumber = [
      visit('a', 'p2', '2026-12-12', { visitNo: 2, followUpDate: '2026-12-17' }),
      visit('b', 'p2', '2026-12-12', { visitNo: 2, followUpDate: '' }),
    ];
    expect(buildOverdueCandidates([patient('p2')], sameNumber, [], '2026-12-21')).toEqual([]);
  });

  it('uses the latest visit when its follow-up was rescheduled', () => {
    const patients = [patient('p1')];
    const visits = [
      visit('v1', 'p1', '2026-12-01', { visitNo: 1, followUpDate: '2026-12-18' }),
    ];
    const oldHandled = [reminder({ kind: 'overdue_followup', sourceVisitId: 'v1', anchorDate: '2026-12-10', status: 'contacted' })];
    expect(buildOverdueCandidates(patients, visits, oldHandled, '2026-12-21')).toMatchObject([
      { sourceVisitId: 'v1', anchorDate: '2026-12-18' },
    ]);
  });

  it('excludes contacted and skipped reminder rows and keeps opened rows', () => {
    const patients = [patient('p1'), patient('p2')];
    const visits = [
      visit('v1', 'p1', '2026-12-01', { followUpDate: '2026-12-17' }),
      visit('v2', 'p2', '2026-12-01', { followUpDate: '2026-12-17' }),
    ];
    const rows = [
      reminder({ id: 'r1', kind: 'overdue_followup', patientId: 'p1', sourceVisitId: 'v1', anchorDate: '2026-12-17', status: 'skipped' }),
      reminder({ id: 'r2', kind: 'overdue_followup', patientId: 'p2', sourceVisitId: 'v2', anchorDate: '2026-12-17', status: 'opened' }),
    ];
    expect(buildOverdueCandidates(patients, visits, rows, '2026-12-21').map(c => c.patientId)).toEqual(['p2']);
  });

  it('sorts newest follow-up date first, then formatted name', () => {
    const patients = [
      patient('p1', { firstName: 'Zoya', registeredDate: '2026-01-01' }),
      patient('p2', { firstName: 'Bina', registeredDate: '2026-01-01' }),
      patient('p3', { firstName: 'Asha', registeredDate: '2026-01-01' }),
      patient('p4', { firstName: 'Mina', registeredDate: '2026-01-01' }),
    ];
    const visits = [
      visit('v1', 'p1', '2026-12-01', { followUpDate: '2026-12-18' }),
      visit('v2', 'p2', '2026-12-01', { followUpDate: '2026-12-19' }),
      visit('v3', 'p3', '2026-12-01', { followUpDate: '2026-12-19' }),
      visit('v4', 'p4', '2026-12-01', { followUpDate: '2026-12-17' }),
    ];
    expect(buildOverdueCandidates(patients, visits, [], '2026-12-21').map(c => c.patientId)).toEqual([
      'p3',
      'p2',
      'p1',
      'p4',
    ]);
  });

  it('ignores invalid visit dates, invalid today and unknown patients', () => {
    const patients = [patient('p1')];
    const visits = [
      visit('v1', 'p1', '2026-12-01', { followUpDate: '2026-12-17' }),
      visit('vx', 'other', '2026-12-01', { followUpDate: '2026-12-17' }),
    ];
    expect(buildOverdueCandidates(patients, visits, [], '2026-12-21')).toHaveLength(1);
    expect(buildOverdueCandidates(patients, visits, [], 'bad')).toEqual([]);
  });
});

describe('search, status filter and reminder lookup', () => {
  const patients = [
    patient('p1', { prn: '0042', firstName: 'Ekram', surname: 'Qureshi', phone: '9876543210', city: 'Mumbai' }),
    patient('p2', { prn: '0007', firstName: 'Sunita', surname: 'Patil', phone: '9822000007', city: 'Pune' }),
    patient('p3', { prn: '0099', firstName: 'Mohammed', surname: 'Shaikh', phone: '9800000099', city: 'Thane' }),
  ];
  const candidates: MessageCandidate[] = [
    { kind: 'new_patient', patientId: 'p1', patient: patients[0], sourceVisitId: null, anchorDate: '2026-12-21' },
    { kind: 'new_patient', patientId: 'p2', patient: patients[1], sourceVisitId: null, anchorDate: '2026-12-20' },
  ];

  it('filters by name, PRN and phone through findPatients, keeping candidate order', () => {
    expect(filterCandidatesBySearch(candidates, patients, 'ekram').map(c => c.patientId)).toEqual(['p1']);
    expect(filterCandidatesBySearch(candidates, patients, '42').map(c => c.patientId)).toEqual(['p1']);
    expect(filterCandidatesBySearch(candidates, patients, '98220 00007').map(c => c.patientId)).toEqual(['p2']);
    expect(filterCandidatesBySearch(candidates, patients, 'mohammed')).toEqual([]);
  });

  it('shows all candidates for a blank query and none for no hit', () => {
    expect(filterCandidatesBySearch(candidates, patients, '')).toBe(candidates);
    expect(filterCandidatesBySearch(candidates, patients, '   ')).toBe(candidates);
    expect(filterCandidatesBySearch(candidates, patients, 'zzzzz')).toEqual([]);
  });

  it('filters by active opened reminder status', () => {
    const rows = [
      reminder({ patientId: 'p1', anchorDate: '2026-12-21', status: 'opened' }),
      reminder({ id: 'r2', patientId: 'p2', anchorDate: '2026-12-20', status: 'contacted' }),
    ];
    expect(filterCandidatesByStatus(candidates, rows, 'all')).toBe(candidates);
    expect(filterCandidatesByStatus(candidates, rows, 'opened').map(c => c.patientId)).toEqual(['p1']);
    expect(filterCandidatesByStatus(candidates, rows, 'ready').map(c => c.patientId)).toEqual(['p2']);
    expect(filterCandidatesByStatus(candidates, [], 'ready').map(c => c.patientId)).toEqual(['p1', 'p2']);
  });

  it('finds the reminder for a candidate by its key', () => {
    const open = reminder({ patientId: 'p1', anchorDate: '2026-12-21', status: 'opened' });
    const rows = [open, reminder({ id: 'r2', patientId: 'p1', anchorDate: '2026-12-20', status: 'contacted' })];
    expect(reminderForCandidate(candidates[0], rows)).toBe(open);
    expect(reminderForCandidate(candidates[1], rows)).toBeUndefined();
    expect(reminderForCandidate(candidates[0], [])).toBeUndefined();
  });
});

describe('lastActionLabel', () => {
  const candidate: MessageCandidate = {
    kind: 'new_patient',
    patientId: 'p1',
    patient: patient('p1'),
    sourceVisitId: null,
    anchorDate: '2026-12-21',
  };

  it('says Ready when there is no reminder row', () => {
    expect(lastActionLabel(candidate, [], '2026-12-21')).toBe('Ready');
  });

  it('uses the India calendar day to say Opened today or Opened', () => {
    const today = reminder({ lastOpenedAt: '2026-12-20T19:00:00.000Z' });
    const earlier = reminder({ lastOpenedAt: '2026-12-20T17:00:00.000Z' });
    const missing = reminder({ lastOpenedAt: null });
    expect(lastActionLabel(candidate, [today], '2026-12-21')).toBe('Opened today');
    expect(lastActionLabel(candidate, [earlier], '2026-12-21')).toBe('Opened');
    expect(lastActionLabel(candidate, [missing], '2026-12-21')).toBe('Opened');
  });

  it('falls back to Contacted and Skipped for handled rows', () => {
    expect(lastActionLabel(candidate, [reminder({ status: 'contacted' })], '2026-12-21')).toBe('Contacted');
    expect(lastActionLabel(candidate, [reminder({ status: 'skipped' })], '2026-12-21')).toBe('Skipped');
  });

  it('does not match another kind or date', () => {
    const other = reminder({ kind: 'overdue_followup', sourceVisitId: 'v1', anchorDate: '2026-12-21' });
    expect(lastActionLabel(candidate, [other], '2026-12-21')).toBe('Ready');
  });
});

describe('greeting name and templates', () => {
  it('greetingName prefers trimmed first name and falls back to the full name without title', () => {
    expect(greetingName(patient('p1', { firstName: '  Asha  ' }))).toBe('Asha');
    expect(greetingName(patient('p1', { firstName: '   ', middleName: '', surname: 'Patil', title: 'Mrs.' }))).toBe('Patil');
    expect(
      greetingName(patient('p1', { firstName: '', middleName: 'Kumar', surname: 'Sharma', title: 'Mr.' })),
    ).toBe('Kumar Sharma');
    expect(greetingName(patient('p1', { firstName: '', middleName: '', surname: '', title: 'Mr.' }))).toBe('');
  });

  it('MESSAGE_TOKENS exposes the three exact token labels', () => {
    expect(MESSAGE_TOKENS.map(t => t.label)).toEqual(['Patient name', 'Follow-up date', 'Clinic name']);
  });

  it('renderMessageTemplate replaces tokens case-insensitively with optional inner spaces', () => {
    const context = {
      patient: patient('p1', { firstName: 'Asha', title: 'Mrs.', surname: 'Patil' }),
      clinicName: '  HomeOS Clinic ',
      followUpDate: '2026-12-21',
    };
    expect(
      renderMessageTemplate(
        'Hello {Patient name}, { patient NAME } from {Clinic name}. See you on {Follow-up date}.',
        context,
      ),
    ).toBe('Hello Asha, Asha from HomeOS Clinic. See you on 21 December 2026.');
    expect(renderMessageTemplate('Hi { FOLLOW-UP   DATE } and {clinic   name}', { ...context, followUpDate: '' })).toBe(
      'Hi  and HomeOS Clinic',
    );
  });

  it('renderMessageTemplate leaves unknown tokens visible and treats replacement text literally', () => {
    const context = {
      patient: patient('p1', { firstName: 'Asha', title: '', surname: 'Patil' }),
      clinicName: 'Clinic $& One',
      followUpDate: '2026-12-21',
    };
    expect(renderMessageTemplate('Hi {Patient name} {unknown}', context)).toBe('Hi Asha {unknown}');
    expect(renderMessageTemplate('{Clinic name}', context)).toBe('Clinic $& One');
    expect(renderMessageTemplate('', context)).toBe('');
  });

  it('templateProblem accepts valid templates and rejects empty, overlong, unknown or wrong-kind tokens', () => {
    expect(templateProblem('new_patient', 'Thank you', 'Hello {Patient name}, welcome to {Clinic name}.')).toBeNull();
    expect(
      templateProblem('overdue_followup', 'Follow up', 'Hello {Patient name}, see you on {Follow-up date}.'),
    ).toBeNull();
    expect(templateProblem('new_patient', 'Thank you', 'Hello { PATIENT  NAME }')).toBeNull();

    expect(templateProblem('new_patient', '', 'Body')).not.toBeNull();
    expect(templateProblem('new_patient', '   ', 'Body')).not.toBeNull();
    expect(templateProblem('new_patient', 'Name', '')).not.toBeNull();
    expect(templateProblem('new_patient', 'Name', '   ')).not.toBeNull();
    expect(templateProblem('new_patient', 'x'.repeat(MESSAGE_TEMPLATE_NAME_MAX), 'Body')).toBeNull();
    expect(templateProblem('new_patient', 'x'.repeat(MESSAGE_TEMPLATE_NAME_MAX + 1), 'Body')).not.toBeNull();
    expect(templateProblem('new_patient', 'Name', 'x'.repeat(MESSAGE_TEMPLATE_BODY_MAX))).toBeNull();
    expect(templateProblem('new_patient', 'Name', 'x'.repeat(MESSAGE_TEMPLATE_BODY_MAX + 1))).not.toBeNull();

    expect(templateProblem('new_patient', 'Name', 'Hello {Unknown token}')).not.toBeNull();
    expect(templateProblem('overdue_followup', 'Name', 'Hello {Unknown token}')).not.toBeNull();
    expect(templateProblem('new_patient', 'Name', 'Hello {Patient name}')).toBeNull();
    expect(templateProblem('new_patient', 'Name', 'See you on {Follow-up date}')).not.toBeNull();
    expect(templateProblem('new_patient', 'Name', 'See you on { follow-up DATE }')).not.toBeNull();
    expect(templateProblem('overdue_followup', 'Name', 'See you on {Follow-up date}')).toBeNull();
  });
});

describe('phone and WhatsApp URL helpers', () => {
  it('whatsAppPhone accepts Indian mobile forms and returns 91 plus 10 digits', () => {
    expect(whatsAppPhone('9876543210')).toBe('919876543210');
    expect(whatsAppPhone('6123456789')).toBe('916123456789');
    expect(whatsAppPhone('+91 98765-43210')).toBe('919876543210');
    expect(whatsAppPhone('91 98765 43210')).toBe('919876543210');
    expect(whatsAppPhone('09876543210')).toBe('919876543210');
    expect(whatsAppPhone('0-98765-43210')).toBe('919876543210');
    expect(whatsAppPhone('919876543210')).toBe('919876543210');
  });

  it('whatsAppPhone rejects malformed, empty and non-mobile numbers', () => {
    expect(whatsAppPhone('')).toBeNull();
    expect(whatsAppPhone(null)).toBeNull();
    expect(whatsAppPhone(undefined)).toBeNull();
    expect(whatsAppPhone('abc')).toBeNull();
    expect(whatsAppPhone('5876543210')).toBeNull();
    expect(whatsAppPhone('987654321')).toBeNull();
    expect(whatsAppPhone('98765432109')).toBeNull();
    expect(whatsAppPhone('098765432109')).toBeNull();
    expect(whatsAppPhone('00919876543210')).toBeNull();
    expect(whatsAppPhone('+1 9876543210')).toBeNull();
  });

  it('toTenDigitMobile returns the last 10 digits only for valid numbers', () => {
    expect(toTenDigitMobile('9876543210')).toBe('9876543210');
    expect(toTenDigitMobile('+91 98765 43210')).toBe('9876543210');
    expect(toTenDigitMobile('09876543210')).toBe('9876543210');
    expect(toTenDigitMobile('123')).toBeNull();
    expect(toTenDigitMobile('')).toBeNull();
  });

  it('buildWhatsAppUrl encodes the message and allows an empty message', () => {
    expect(buildWhatsAppUrl('+91 98765 43210', 'Hello Asha & family\nSee you')).toBe(
      'https://wa.me/919876543210?text=Hello%20Asha%20%26%20family%0ASee%20you',
    );
    expect(buildWhatsAppUrl('09876543210', '')).toBe('https://wa.me/919876543210?text=');
    expect(buildWhatsAppUrl('12', 'Hello')).toBeNull();
    expect(buildWhatsAppUrl('', 'Hello')).toBeNull();
  });
});
