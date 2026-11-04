import { describe, expect, it } from 'vitest';
import type { OpdVisit } from '../types';
import { openVisitToday, todaysQueue, visitDay } from './opdQueue';

const visit = (id: string, patientId: string, date: string, status: OpdVisit['status']) => ({ id, patientId, date, status }) as OpdVisit;
const visits = [
  visit('a', 'p1', '2026-11-04', 'Waiting'),
  visit('b', 'p2', '2026-11-04', 'Completed'),
  visit('c', 'p1', '2026-11-03', 'Waiting'),
];

describe('opdQueue', () => {
  it('uses the same day format as a saved visit', () => {
    expect(visitDay(new Date('2026-11-04T10:00:00Z'))).toBe('2026-11-04');
  });

  it("lists only today's visits, finished ones included", () => {
    expect(todaysQueue(visits, '2026-11-04').map(v => v.id)).toEqual(['a', 'b']);
  });

  it("finds a patient's unfinished visit from today", () => {
    expect(openVisitToday(visits, 'p1', '2026-11-04')?.id).toBe('a');
  });

  it('ignores finished visits and other days', () => {
    expect(openVisitToday(visits, 'p2', '2026-11-04')).toBeUndefined();
    expect(openVisitToday(visits, 'p1', '2026-11-05')).toBeUndefined();
  });
});
