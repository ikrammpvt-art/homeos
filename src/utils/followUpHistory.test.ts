import { describe, expect, it } from 'vitest';
import type { OpdVisit } from '../types';
import {
  adjacentHistoryVisits,
  defaultHistoryYear,
  filterHistoryVisits,
  followUpFee,
  followUpMetrics,
  followUpNotes,
  fullVisitDate,
  historyFooterText,
  historyPosition,
  historyYears,
  latestHistoryVisitId,
  shortVisitDate,
  visitLabel,
  visitMonth,
  visitYear,
  type HistoryFilters,
} from './followUpHistory';
import { NOT_RECORDED } from './visitHistory';

const visit = (
  id: string,
  visitNo: number,
  date: string,
  extra: Omit<Partial<OpdVisit>, 'caseHistory'> & { caseHistory?: Partial<OpdVisit['caseHistory']> } = {},
) => {
  const { caseHistory, ...rest } = extra;
  return {
    id,
    patientId: 'P1',
    visitNo,
    date,
    status: 'Completed',
    caseHistory: { chiefComplaints: '', associatedComplaints: '', summaryOfTheCase: '', ...(caseHistory || {}) },
    ...rest,
  } as OpdVisit;
};

const filters = (overrides: Partial<HistoryFilters> = {}): HistoryFilters => ({
  year: 2026,
  month: 'all',
  query: '',
  sort: 'newest',
  ...overrides,
});

describe('visit date formatting', () => {
  it('short date is day (zero-padded) and short month', () => {
    expect(shortVisitDate('2026-12-10')).toBe('10 Dec');
    expect(shortVisitDate('2026-01-01')).toBe('01 Jan');
  });

  it('full date is day (not zero-padded) and full month and year', () => {
    expect(fullVisitDate('2026-12-10')).toBe('10 December 2026');
    expect(fullVisitDate('2026-12-01')).toBe('1 December 2026');
  });

  it('invalid or missing dates fall back to trimmed raw text or empty string', () => {
    expect(shortVisitDate(' 10/12/2026 ')).toBe('10/12/2026');
    expect(fullVisitDate('not a date')).toBe('not a date');
    expect(shortVisitDate('2026-13-40')).toBe('2026-13-40');
    expect(fullVisitDate('')).toBe('');
    expect(shortVisitDate(undefined as any)).toBe('');
  });

  it('visit year and month come from valid ISO dates only', () => {
    expect(visitYear('2026-12-10')).toBe(2026);
    expect(visitMonth('2026-12-10')).toBe(12);
    expect(visitMonth('2026-01-01')).toBe(1);
    expect(visitYear('bad')).toBeNull();
    expect(visitMonth('2026-00-01')).toBeNull();
    expect(visitYear('')).toBeNull();
  });
});

describe('visit label', () => {
  it('pads the follow-up number to two digits', () => {
    expect(visitLabel({ visitNo: 24 })).toBe('Follow-up 24');
    expect(visitLabel({ visitNo: 1 })).toBe('Follow-up 01');
  });

  it('invalid or missing visit numbers read just "Follow-up"', () => {
    expect(visitLabel({ visitNo: 0 })).toBe('Follow-up');
    expect(visitLabel({ visitNo: -2 })).toBe('Follow-up');
    expect(visitLabel({ visitNo: Number.NaN })).toBe('Follow-up');
    expect(visitLabel({} as any)).toBe('Follow-up');
  });
});

describe('history years and default year', () => {
  const history = [
    visit('a', 1, '2024-03-02'),
    visit('b', 2, '2026-01-15'),
    visit('c', 3, '2025-11-20'),
    visit('d', 4, '2026-06-01'),
    visit('bad', 5, 'not-a-date'),
    visit('e', 6, '2026-06-01'),
  ];

  it('lists distinct valid years newest first', () => {
    expect(historyYears(history)).toEqual([2026, 2025, 2024]);
    expect(historyYears([])).toEqual([]);
  });

  it('defaults to the year of the newest chronological visit', () => {
    expect(defaultHistoryYear(history)).toBe(2026);
    expect(defaultHistoryYear([visit('old', 2, '2024-05-01'), visit('new', 1, '2025-02-01')])).toBe(2024);
  });

  it('defaults to the current year when empty or no valid dates', () => {
    const thisYear = new Date().getFullYear();
    expect(defaultHistoryYear([])).toBe(thisYear);
    expect(defaultHistoryYear([visit('x', 1, 'bad'), visit('y', 2, '')])).toBe(thisYear);
  });
});

describe('filtering history visits', () => {
  const all = [
    visit('v1', 1, '2026-01-05', {
      caseHistory: { chiefComplaints: 'Headache', associatedComplaints: 'Nausea', summaryOfTheCase: 'Mind Anxiety' },
    }),
    visit('v2', 2, '2026-12-10', {
      caseHistory: { chiefComplaints: 'Cough', associatedComplaints: 'Fever', summaryOfTheCase: 'Respiratory' },
    }),
    visit('v3', 3, '2026-12-20', {
      caseHistory: { chiefComplaints: '-', associatedComplaints: ' ', summaryOfTheCase: 'Skin rash' },
    }),
    visit('v4', 4, '2025-12-10', {
      caseHistory: { chiefComplaints: 'Headache', associatedComplaints: '', summaryOfTheCase: 'Old year' },
    }),
  ];

  it('filters by year and month', () => {
    expect(filterHistoryVisits(all, filters()).map(v => v.id)).toEqual(['v3', 'v2', 'v1']);
    expect(filterHistoryVisits(all, filters({ month: 12 })).map(v => v.id)).toEqual(['v3', 'v2']);
    expect(filterHistoryVisits(all, filters({ year: 2025 })).map(v => v.id)).toEqual(['v4']);
  });

  it('searches dates, complaint fields and case synthesis case-insensitively', () => {
    expect(filterHistoryVisits(all, filters({ query: '10 dec' })).map(v => v.id)).toEqual(['v2']);
    expect(filterHistoryVisits(all, filters({ query: 'DECEMBER 2026' })).map(v => v.id)).toEqual(['v3', 'v2']);
    expect(filterHistoryVisits(all, filters({ query: 'nausea' })).map(v => v.id)).toEqual(['v1']);
    expect(filterHistoryVisits(all, filters({ query: 'anxiety' })).map(v => v.id)).toEqual(['v1']);
    expect(filterHistoryVisits(all, filters({ query: 'follow-up 03' })).map(v => v.id)).toEqual(['v3']);
    expect(filterHistoryVisits(all, filters({ query: 'rash' })).map(v => v.id)).toEqual(['v3']);
  });

  it('requires every query term and treats blank or dash-only fields as empty', () => {
    expect(filterHistoryVisits(all, filters({ query: '  headache   nausea ' })).map(v => v.id)).toEqual(['v1']);
    expect(filterHistoryVisits(all, filters({ query: 'headache fever' }))).toEqual([]);
    expect(filterHistoryVisits(all, filters({ query: 'fever rash' }))).toEqual([]);
    expect(filterHistoryVisits(all, filters({ query: '  ' })).map(v => v.id)).toEqual(['v3', 'v2', 'v1']);
  });

  it('sorts newest first and oldest first by visit number, then date, then id', () => {
    const mixed = [
      visit('b', 2, '2026-02-01'),
      visit('a', 1, '2026-03-01'),
      visit('d', 3, '2026-04-01'),
      visit('c', 2, '2026-05-01'),
    ];
    expect(filterHistoryVisits(mixed, filters({ sort: 'newest' })).map(v => v.id)).toEqual(['d', 'c', 'b', 'a']);
    expect(filterHistoryVisits(mixed, filters({ sort: 'oldest' })).map(v => v.id)).toEqual(['a', 'b', 'c', 'd']);

    const noNumbers = [visit('z', 0, '2026-01-01'), visit('y', 0, '2026-05-01'), visit('x', 0, '2026-05-01')];
    expect(filterHistoryVisits(noNumbers, filters({ sort: 'oldest' })).map(v => v.id)).toEqual(['z', 'x', 'y']);
  });

  it('never changes the history it is given', () => {
    const copy = JSON.stringify(all);
    filterHistoryVisits(all, filters({ sort: 'oldest', query: 'headache' }));
    expect(JSON.stringify(all)).toBe(copy);
  });
});

describe('follow-up metrics', () => {
  it('lists all eight metrics in order with labels, units and values', () => {
    const rows = followUpMetrics({
      weightKg: 63.5,
      heightCm: 170,
      bmi: 22,
      pulseBpm: 99,
      bpSys: 118,
      bpDia: 76,
      rrBpm: 16,
      spo2Pct: 98,
      bslR: 100,
    });
    expect(rows.map(r => r.key)).toEqual([
      'weight',
      'height',
      'bmi',
      'pulse',
      'bp',
      'respiratoryRate',
      'spo2',
      'rbs',
    ]);
    expect(rows.map(r => r.label)).toEqual([
      'Weight',
      'Height',
      'BMI',
      'Pulse',
      'BP',
      'Respiratory rate',
      'SpO₂',
      'Random blood sugar',
    ]);
    expect(rows.map(r => r.unit)).toEqual(['kg', 'cm', '', 'bpm', 'mmHg', '/min', '%', 'mg/dL']);
    expect(rows.map(r => r.value)).toEqual(['63.5', '170', '22', '99', '118/76', '16', '98', '100']);
    expect(rows.every(r => r.recorded)).toBe(true);
  });

  it('marks missing, blank, dash and non-finite values as not recorded with units kept', () => {
    const rows = followUpMetrics({
      weightKg: '' as any,
      heightCm: '-' as any,
      bmi: undefined as any,
      pulseBpm: Number.NaN,
      rrBpm: Infinity,
      spo2Pct: '' as any,
      bslR: '-' as any,
    });
    expect(rows.map(r => r.value)).toEqual(Array(8).fill(NOT_RECORDED));
    expect(rows.every(r => !r.recorded)).toBe(true);
    expect(rows.map(r => r.unit)).toEqual(['kg', 'cm', '', 'bpm', 'mmHg', '/min', '%', 'mg/dL']);
  });

  it('handles empty or missing vitals without calculating BMI', () => {
    const rows = followUpMetrics(null);
    expect(rows).toHaveLength(8);
    expect(rows.find(r => r.key === 'bmi')).toMatchObject({ value: NOT_RECORDED, recorded: false });
    expect(followUpMetrics(undefined).every(r => r.value === NOT_RECORDED && !r.recorded)).toBe(true);
  });

  it('shows half a blood pressure without filling in the missing side', () => {
    const sysOnly = followUpMetrics({ bpSys: 120 }).find(r => r.key === 'bp')!;
    expect(sysOnly).toMatchObject({ value: '120/?', recorded: true, unit: 'mmHg' });

    const diaOnly = followUpMetrics({ bpDia: 76 }).find(r => r.key === 'bp')!;
    expect(diaOnly).toMatchObject({ value: '?/76', recorded: true, unit: 'mmHg' });

    const none = followUpMetrics({ bpSys: '-', bpDia: '' } as any).find(r => r.key === 'bp')!;
    expect(none).toMatchObject({ value: NOT_RECORDED, recorded: false, unit: 'mmHg' });
  });
});

describe('fees charged', () => {
  it('formats a saved fee in rupees', () => {
    expect(followUpFee(500)).toEqual({ value: '₹500', recorded: true });
    expect(followUpFee(1250)).toEqual({ value: '₹1,250', recorded: true });
  });

  it('shows a saved zero as ₹0', () => {
    expect(followUpFee(0)).toEqual({ value: '₹0', recorded: true });
  });

  it('shows missing, null or invalid fees as Not recorded', () => {
    expect(followUpFee(null)).toEqual({ value: NOT_RECORDED, recorded: false });
    expect(followUpFee(undefined)).toEqual({ value: NOT_RECORDED, recorded: false });
    expect(followUpFee('')).toEqual({ value: NOT_RECORDED, recorded: false });
    expect(followUpFee(Number.NaN)).toEqual({ value: NOT_RECORDED, recorded: false });
    expect(followUpFee(-1)).toEqual({ value: NOT_RECORDED, recorded: false });
  });
});

describe('follow-up notes', () => {
  it('reads the three note sections and keeps inner line breaks', () => {
    const notes = followUpNotes({
      caseHistory: {
        chiefComplaints: '  Headache\nworse morning  ',
        associatedComplaints: 'Nausea',
        summaryOfTheCase: 'Line one\n\nLine two',
      } as any,
    });
    expect(notes).toEqual({
      chief: 'Headache\nworse morning',
      associated: 'Nausea',
      synthesis: 'Line one\n\nLine two',
    });
  });

  it('falls back to Not recorded for empty, dash or missing notes', () => {
    expect(
      followUpNotes({
        caseHistory: { chiefComplaints: '-', associatedComplaints: '  ', summaryOfTheCase: '' } as any,
      }),
    ).toEqual({ chief: NOT_RECORDED, associated: NOT_RECORDED, synthesis: NOT_RECORDED });
    expect(followUpNotes({} as any)).toEqual({
      chief: NOT_RECORDED,
      associated: NOT_RECORDED,
      synthesis: NOT_RECORDED,
    });
  });
});

describe('latest history visit', () => {
  it('returns the newest visit id by chronology regardless of array order', () => {
    const history = [
      visit('a', 1, '2026-01-01'),
      visit('c', 3, '2026-03-01'),
      visit('b', 2, '2026-02-01'),
      visit('d', 4, '2026-04-01'),
    ];
    expect(latestHistoryVisitId(history)).toBe('d');
    expect(latestHistoryVisitId([])).toBeNull();
  });
});

describe('history position', () => {
  const history = [
    visit('a', 1, '2026-01-01'),
    visit('c', 3, '2026-03-01'),
    visit('b', 2, '2026-02-01'),
  ];

  it('ranks the selected visit chronologically in the full history', () => {
    expect(historyPosition(history, 'a')).toEqual({ position: 1, total: 3 });
    expect(historyPosition(history, 'b')).toEqual({ position: 2, total: 3 });
    expect(historyPosition(history, 'c')).toEqual({ position: 3, total: 3 });
  });

  it('returns position 0 when nothing is selected or found', () => {
    expect(historyPosition(history, null)).toEqual({ position: 0, total: 3 });
    expect(historyPosition(history, 'missing')).toEqual({ position: 0, total: 3 });
    expect(historyPosition([], 'a')).toEqual({ position: 0, total: 0 });
  });
});

describe('adjacent visible history visits', () => {
  const visible = [
    visit('v4', 4, '2026-04-01'),
    visit('v2', 2, '2026-02-01'),
    visit('v1', 1, '2026-01-01'),
    visit('v3', 3, '2026-03-01'),
  ];

  it('finds nearest older and newer visits regardless of visible order', () => {
    expect(adjacentHistoryVisits(visible, 'v2')).toEqual({ olderId: 'v1', newerId: 'v3' });
    expect(adjacentHistoryVisits(visible, 'v1')).toEqual({ olderId: null, newerId: 'v2' });
    expect(adjacentHistoryVisits(visible, 'v4')).toEqual({ olderId: 'v3', newerId: null });
  });

  it('works on a filtered subset and returns nulls for a missing selection', () => {
    const filtered = [visit('v3', 3, '2026-03-01'), visit('v1', 1, '2026-01-01'), visit('v4', 4, '2026-04-01')];
    expect(adjacentHistoryVisits(filtered, 'v3')).toEqual({ olderId: 'v1', newerId: 'v4' });
    expect(adjacentHistoryVisits(visible, null)).toEqual({ olderId: null, newerId: null });
    expect(adjacentHistoryVisits(visible, 'nope')).toEqual({ olderId: null, newerId: null });
    expect(adjacentHistoryVisits([], 'v1')).toEqual({ olderId: null, newerId: null });
  });
});

describe('history footer text', () => {
  it('unfiltered shows the visible count with singular or plural and optional scroll hint', () => {
    expect(historyFooterText(1, 1, false, false)).toBe('1 visit');
    expect(historyFooterText(15, 24, false, false)).toBe('15 visits');
    expect(historyFooterText(15, 24, false, true)).toBe('15 visits · Scroll to view earlier visits');
    expect(historyFooterText(1, 1, false, true)).toBe('1 visit · Scroll to view earlier visits');
  });

  it('filtered empty shows No matching visits without a scroll hint', () => {
    expect(historyFooterText(0, 24, true, false)).toBe('No matching visits');
    expect(historyFooterText(0, 24, true, true)).toBe('No matching visits');
  });

  it('filtered non-empty shows shown-of-total with singular based on total and optional scroll hint', () => {
    expect(historyFooterText(1, 1, true, false)).toBe('1 of 1 visit shown');
    expect(historyFooterText(1, 24, true, false)).toBe('1 of 24 visits shown');
    expect(historyFooterText(15, 24, true, true)).toBe('15 of 24 visits shown · Scroll to view earlier visits');
    expect(historyFooterText(2, 5, true, false)).not.toContain('—');
  });
});
