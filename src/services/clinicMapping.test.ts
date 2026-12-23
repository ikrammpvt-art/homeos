import { describe, expect, it } from 'vitest';
import type { OpdVisit, Patient } from '../types';
import { certToRow, formatOpdNo, isUuid, patientToRow, rowToCert, rowToPatient, rowToVisit, visitToRow } from './clinicMapping';

const CLINIC_ID = '11111111-1111-4111-8111-111111111111';
const PATIENT_ID = '22222222-2222-4222-8222-222222222222';

const patient = {
  id: PATIENT_ID,
  prn: ' 0007 ',
  clinicId: CLINIC_ID,
  clinicCode: 'PEACE',
  title: 'Mr.',
  firstName: 'Asha',
  surname: 'Rao',
  age: 31,
  ageUnit: 'Years',
  dob: '',
  phone: '9000000001',
} as unknown as Patient;

describe('isUuid / formatOpdNo', () => {
  it('recognises UUIDs only', () => {
    expect(isUuid(PATIENT_ID)).toBe(true);
    expect(isUuid('p_123')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
  it('pads the OPD number', () => {
    expect(formatOpdNo('PEACE', 4)).toBe('PEACE-OPD-004');
    expect(formatOpdNo('PEACE', 1234)).toBe('PEACE-OPD-1234');
  });
});

describe('patient rows', () => {
  it('keeps id, clinic and trimmed PRN as columns and everything else in data', () => {
    const row = patientToRow(patient, CLINIC_ID);
    expect(row).toMatchObject({ id: PATIENT_ID, clinic_id: CLINIC_ID, prn: '0007' });
    expect(row.data).toMatchObject({ firstName: 'Asha', surname: 'Rao', age: 31 });
    expect(row.data).not.toHaveProperty('id');
    expect(row.data).not.toHaveProperty('prn');
    expect(row.data).not.toHaveProperty('clinicId');
    expect(row.data).not.toHaveProperty('clinicCode');
  });
  it('round-trips, taking the clinic code from the session and not from the row', () => {
    const back = rowToPatient(patientToRow(patient, CLINIC_ID), 'OTHER');
    expect(back).toMatchObject({ id: PATIENT_ID, prn: '0007', clinicId: CLINIC_ID, clinicCode: 'OTHER', firstName: 'Asha' });
  });
});

describe('visit rows', () => {
  const visit = {
    id: '33333333-3333-4333-8333-333333333333',
    opdNo: 'PEACE-OPD-012',
    patientId: PATIENT_ID,
    prn: '0007',
    visitNo: 2,
    date: '2026-10-23',
    time: '10:30',
    status: 'Waiting',
    isNewPatient: false,
    vitals: { bp: '120/80' },
    symptoms: [{ id: 's1' }],
    caseHistory: { chiefComplaints: 'cough' },
    prescriptions: [{ medicineName: 'Arnica' }],
    prescriptionLanguage: 'Hindi',
    followUpDate: '2026-11-01',
    doctorNotes: 'rest',
    feesCharged: 300,
    clinicId: CLINIC_ID,
    clinicCode: 'PEACE',
  } as unknown as OpdVisit;

  it('writes the OPD number as a plain number and splits the sections into blocks', () => {
    const row = visitToRow(visit, CLINIC_ID);
    expect(row).toMatchObject({ patient_id: PATIENT_ID, visit_no: 2, opd_no: 12, date: '2026-10-23', status: 'Waiting' });
    expect(row.prescriptions).toEqual({ items: [{ medicineName: 'Arnica' }], language: 'Hindi' });
    expect(row.notes).toMatchObject({ time: '10:30', feesCharged: 300, followUpDate: '2026-11-01' });
  });
  it('round-trips a visit', () => {
    const back = rowToVisit(visitToRow(visit, CLINIC_ID), '0007', 'PEACE');
    expect(back).toMatchObject({
      opdNo: 'PEACE-OPD-012', visitNo: 2, time: '10:30', status: 'Waiting', prescriptionLanguage: 'Hindi',
      feesCharged: 300, doctorNotes: 'rest', followUpDate: '2026-11-01', clinicCode: 'PEACE', prn: '0007',
    });
    expect(back.prescriptions).toEqual([{ medicineName: 'Arnica' }]);
  });
  it('leaves opd_no empty for a visit without a number, and repairs a bad date', () => {
    const row = visitToRow({ ...visit, opdNo: '', date: 'yesterday' } as OpdVisit, CLINIC_ID);
    expect(row.opd_no).toBeNull();
    expect(row.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('rebuilds a row that has empty blocks without throwing', () => {
    const empty = rowToVisit({
      id: 'v', clinic_id: CLINIC_ID, patient_id: PATIENT_ID, visit_no: 1, opd_no: null, date: '2026-10-23',
      status: 'Waiting', vitals: {}, case_history: {}, prescriptions: {}, notes: {},
    }, '0001', 'PEACE');
    expect(empty).toMatchObject({ opdNo: '', prescriptions: [], prescriptionLanguage: 'English', feesCharged: null, followUpDate: '' });
  });
  it('keeps a saved zero fee separate from a missing or null fee', () => {
    const base = {
      id: 'v', clinic_id: CLINIC_ID, patient_id: PATIENT_ID, visit_no: 1, opd_no: null, date: '2026-10-23',
      status: 'Completed', vitals: {}, case_history: {}, prescriptions: {},
    };
    expect(rowToVisit({ ...base, notes: { feesCharged: 0 } }, '0001', 'PEACE').feesCharged).toBe(0);
    expect(rowToVisit({ ...base, notes: {} }, '0001', 'PEACE').feesCharged).toBeNull();
    expect(rowToVisit({ ...base, notes: { feesCharged: null } }, '0001', 'PEACE').feesCharged).toBeNull();
  });
  it('round-trips a missing fee as null instead of inventing a zero', () => {
    const row = visitToRow({ ...visit, feesCharged: null } as unknown as OpdVisit, CLINIC_ID);
    expect(row.notes).toMatchObject({ feesCharged: null });
    expect(rowToVisit(row, '0007', 'PEACE').feesCharged).toBeNull();
  });
});

describe('certificate rows', () => {
  it('stores a non-UUID patient id as null and returns an empty id on the way back', () => {
    const row = certToRow({ id: 'c1', patientId: 'legacy-9', diagnosis: 'x' } as never, CLINIC_ID);
    expect(row.patient_id).toBeNull();
    expect(rowToCert({ ...row, id: '44444444-4444-4444-8444-444444444444' }).patientId).toBe('');
  });
  it('keeps a real patient id', () => {
    const row = certToRow({ id: 'c2', patientId: PATIENT_ID } as never, CLINIC_ID);
    expect(row.patient_id).toBe(PATIENT_ID);
  });
});
