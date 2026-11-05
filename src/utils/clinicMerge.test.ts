import { describe, expect, it } from 'vitest';
import { mergeRows, newestUpdate, stepBack } from './clinicMerge';

interface Row { id: string; status: string }
const key = (r: Row) => r.status;
const row = (id: string, status: string): Row => ({ id, status });

describe('mergeRows', () => {
  it('adds a row that is not on screen, on top', () => {
    const local = [row('a', 'Waiting')];
    const out = mergeRows(local, [row('b', 'Waiting')], key, new Map([['a', 'Waiting']]));
    expect(out.rows.map(r => r.id)).toEqual(['b', 'a']);
    expect(out.applied).toEqual([{ id: 'b', key: 'Waiting' }]);
  });

  it('puts several new rows newest first', () => {
    const out = mergeRows<Row>([], [row('old', 'W'), row('new', 'W')], key, new Map());
    expect(out.rows.map(r => r.id)).toEqual(['new', 'old']);
  });

  it('replaces a row that is unchanged here but changed elsewhere', () => {
    const local = [row('a', 'Waiting')];
    const out = mergeRows(local, [row('a', 'In Consultation')], key, new Map([['a', 'Waiting']]));
    expect(out.rows[0].status).toBe('In Consultation');
    expect(out.applied).toEqual([{ id: 'a', key: 'In Consultation' }]);
  });

  it('keeps a row with unsaved edits here', () => {
    const local = [row('a', 'Edited')];
    const out = mergeRows(local, [row('a', 'In Consultation')], key, new Map([['a', 'Waiting']]));
    expect(out.rows).toBe(local);
    expect(out.applied).toEqual([]);
  });

  it('keeps a brand-new local row that is not saved yet', () => {
    const local = [row('a', 'Waiting')];
    const out = mergeRows(local, [row('a', 'Waiting')], key, new Map());
    expect(out.rows).toBe(local);
  });

  it('does nothing when the database copy is what we already hold', () => {
    const local = [row('a', 'Waiting')];
    const out = mergeRows(local, [row('a', 'Waiting')], key, new Map([['a', 'Waiting']]));
    expect(out.rows).toBe(local);
    expect(out.applied).toEqual([]);
  });

  it('is the same when the same rows arrive twice', () => {
    const saved = new Map([['a', 'Waiting']]);
    const first = mergeRows([row('a', 'Waiting')], [row('b', 'W'), row('b', 'W')], key, saved);
    expect(first.rows.map(r => r.id)).toEqual(['b', 'a']);
    const second = mergeRows(first.rows, [row('b', 'W')], key, new Map([...saved, ['b', 'W']]));
    expect(second.rows).toBe(first.rows);
  });

  it('skips rows being deleted or already deleted here', () => {
    const out = mergeRows<Row>([], [row('gone', 'W')], key, new Map(), new Set(['gone']));
    expect(out.rows).toEqual([]);
  });
});

describe('cursor helpers', () => {
  it('finds the newest update time', () => {
    const rows = [{ updated_at: '2026-11-05T10:00:00.000Z' }, { updated_at: '2026-11-05T10:00:05.500+00:00' }, {}];
    expect(newestUpdate('', rows)).toBe('2026-11-05T10:00:05.500+00:00');
    expect(newestUpdate('2026-11-06T00:00:00.000Z', rows)).toBe('2026-11-06T00:00:00.000Z');
  });

  it('steps back by the given time, and gives nothing for no time', () => {
    expect(stepBack('2026-11-05T10:00:10.000Z', 5000)).toBe('2026-11-05T10:00:05.000Z');
    expect(stepBack('', 5000)).toBe('');
  });
});
