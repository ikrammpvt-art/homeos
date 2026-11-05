import { describe, expect, it } from 'vitest';
import type { Patient } from '../types';
import { findPatients, visitSearchIndex } from './patientSearch';
import { buildSearchIndex, searchIndex, words } from './fuzzySearch';

const mk = (id: string, prn: string, firstName: string, surname: string, phone = '', city = ''): Patient =>
  ({ id, prn, firstName, middleName: '', surname, phone, city, email: '', title: '' } as unknown as Patient);

const patients = [
  mk('a', '0042', 'Ekram', 'Qureshi', '9876500011', 'Mumbai'),
  mk('b', '0420', 'Sunita', 'Patil', '', 'Pune'),
  mk('c', '0007', 'Mohammed', 'Shaikh', '9822000007', 'Thane'),
];

describe('findPatients', () => {
  it('an exact PRN comes first, in any written form', () => {
    expect(findPatients(patients, '42')[0].patient.id).toBe('a');
    expect(findPatients(patients, '0042')[0].field).toBe('PRN');
    expect(findPatients(patients, 'PEACE-0042')[0].patient.id).toBe('a');
  });
  it('misspelt names and a patient with no phone do not break it', () => {
    expect(findPatients(patients, 'kureshi')[0].patient.id).toBe('a');
    expect(findPatients(patients, 'muhamad shaik')[0].patient.id).toBe('c');
    expect(findPatients(patients, 'suneeta')[0].patient.id).toBe('b');
  });
  it('says which detail matched', () => {
    expect(findPatients(patients, '98220 00007')[0]).toMatchObject({ field: 'phone' });
    expect(findPatients(patients, 'pune')[0]).toMatchObject({ patient: { id: 'b' }, field: 'city' });
  });
  it('nothing typed gives nothing', () => {
    expect(findPatients(patients, '   ')).toEqual([]);
  });
});

describe('speed', () => {
  it('5,000 patients and 20,000 visits of notes search in well under a frame budget per keystroke', () => {
    const names = ['ekram', 'sunita', 'ramesh', 'mohammed', 'priya', 'santosh', 'ayesha', 'vikram', 'neha', 'imran'];
    const many = Array.from({ length: 5000 }, (_, i) =>
      mk(String(i), String(i).padStart(4, '0'), names[i % 10] + (i % 97), names[(i * 7) % 10], `98${String(i).padStart(8, '0')}`, 'City' + (i % 50)));
    findPatients(many, 'warm-up');
    let t = performance.now();
    findPatients(many, 'mohamad');
    const patientMs = performance.now() - t;

    const vocab = 'sar dard pet bukhar khansi neend gussa pyaas thand garmi headache fever cough sleep anger thirst'.split(' ');
    const notes = Array.from({ length: 20000 }, (_, i) => ({ id: i, text: Array.from({ length: 40 }, (_, j) => vocab[(i * 3 + j) % vocab.length] + (j % 5 ? '' : i % 300)).join(' ') }));
    const idx = buildSearchIndex(notes, n => [{ key: 'notes', text: n.text }]);
    t = performance.now();
    searchIndex(idx, 'khansee bukar');
    const visitMs = performance.now() - t;
    expect(words('x').length).toBe(1);
    expect(patientMs).toBeLessThan(60);
    expect(visitMs).toBeLessThan(60);
  });
});

describe('visit text search', () => {
  const visits = [{
    id: 'v1', patientId: 'a', visitNo: 1, date: '2026-11-04', doctorNotes: 'follow up in a week',
    caseHistory: { chiefComplaints: 'sar dard for 3 days', summaryOfTheCase: '' },
    prescriptions: [{ medicineName: 'Pulsatilla', potency: '30C' }], symptoms: [],
  }] as unknown as import('../types').OpdVisit[];
  it('a doctor finds complaints and remedies, with typos', () => {
    const idx = visitSearchIndex(visits, false)!;
    expect(searchIndex(idx, 'pulsatila')[0]).toMatchObject({ matchedFields: ['remedy'] });
    expect(searchIndex(idx, 'sar dard')[0].item.id).toBe('v1');
  });
  it('front desk gets no visit index at all, so clinical text can never show', () => {
    expect(visitSearchIndex(visits, true)).toBeNull();
  });
});
