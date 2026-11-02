import { describe, expect, it } from 'vitest';
import type { AdminOverviewClinic } from '../services/adminService';
import { doctorsFromClinics, filterClinics, filterDoctors, lastVisitText, plural, timeAgo } from './adminOverview';

const doc = (userId: string, name: string, role: 'owner' | 'doctor' = 'owner') => ({ userId, name, email: `${name.toLowerCase()}@example.invalid`, role });
const clinic = (id: string, code: string, patients: number, doctors: ReturnType<typeof doc>[], lastVisitAt: string | null = null): AdminOverviewClinic =>
  ({ id, code, name: `${code} clinic`, createdAt: '2026-01-01T00:00:00Z', patients, visits: patients * 2, lastVisitAt, desk: 0, doctors });

const clinics = [
  clinic('c1', 'AAA', 10, [doc('u1', 'Asha'), doc('u2', 'Ravi', 'doctor')], '2026-11-01T10:00:00Z'),
  clinic('c2', 'BBB', 4, [doc('u1', 'Asha')], '2026-11-02T10:00:00Z'),
  clinic('c3', 'CCC', 0, []),
];

describe('admin overview helpers', () => {
  it('adds up one doctor across clinics and lists shared clinics for each doctor', () => {
    const rows = doctorsFromClinics(clinics);
    expect(rows.map(r => r.name)).toEqual(['Asha', 'Ravi']);
    expect(rows[0]).toMatchObject({ patients: 14, visits: 28, lastVisitAt: '2026-11-02T10:00:00Z' });
    expect(rows[0].clinics.map(c => c.code)).toEqual(['AAA', 'BBB']);
    expect(rows[1]).toMatchObject({ patients: 10, clinics: [{ code: 'AAA' }] });
  });
  it('does not count a clinic with no doctors as anyone’s patients', () => {
    expect(doctorsFromClinics([clinics[2]])).toEqual([]);
  });
  it('filters clinics by code, name, doctor name or email', () => {
    expect(filterClinics(clinics, 'bbb').map(c => c.id)).toEqual(['c2']);
    expect(filterClinics(clinics, 'ravi@example').map(c => c.id)).toEqual(['c1']);
    expect(filterClinics(clinics, '  ')).toHaveLength(3);
    expect(filterClinics(clinics, 'nobody')).toEqual([]);
  });
  it('filters doctors by name, email or clinic', () => {
    const rows = doctorsFromClinics(clinics);
    expect(filterDoctors(rows, 'bbb').map(d => d.name)).toEqual(['Asha']);
    expect(filterDoctors(rows, 'RAVI').map(d => d.name)).toEqual(['Ravi']);
  });
  it('describes time in plain words', () => {
    const now = Date.parse('2026-11-03T12:00:00Z');
    expect(timeAgo(null, now)).toBe('No visits yet');
    expect(timeAgo('2026-11-03T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-11-03T11:15:00Z', now)).toBe('45 min ago');
    expect(timeAgo('2026-11-03T06:00:00Z', now)).toBe('6 h ago');
    expect(timeAgo('2026-10-30T12:00:00Z', now)).toBe('4 days ago');
    expect(timeAgo('garbage', now)).toBe('Unknown');
  });
  it('uses singular and plural correctly', () => {
    expect(plural(1, 'patient')).toBe('1 patient');
    expect(plural(0, 'patient')).toBe('0 patients');
    expect(plural(1234, 'visit')).toBe('1,234 visits');
    expect(lastVisitText(null)).toBe('No visits yet');
    expect(lastVisitText('2026-11-03T06:00:00Z', Date.parse('2026-11-03T12:00:00Z'))).toBe('Last visit 6 h ago');
  });
});
