import { beforeEach, describe, expect, it, vi } from 'vitest';

// A tiny pretend database: it has (or lacks) the hp_id column, and remembers what was asked.
const state = { hasHpId: true, asked: [] as string[] };
vi.mock('./supabaseClient', () => ({
  supabase: {
    from: () => ({
      insert: () => ({
        select: (cols: string) => ({
          single: async () => {
            state.asked.push(cols);
            if (cols.includes('hp_id') && !state.hasHpId) return { data: null, error: { code: '42703', message: 'column patients.hp_id does not exist' } };
            return { data: state.hasHpId ? { prn: '0007', hp_id: 'HP-7K4M9-QXRT2-M' } : { prn: '0007' }, error: null };
          },
        }),
      }),
    }),
  },
}));

const row = { id: '30000000-0000-4000-8000-000000000001', clinic_id: '20000000-0000-4000-8000-000000000001', prn: '0007', data: {} };

describe('saving a new patient', () => {
  beforeEach(() => { state.asked = []; vi.resetModules(); });

  it('returns the PRN and the HomeOS Patient ID from the database', async () => {
    state.hasHpId = true;
    const { insertPatient } = await import('./clinicDataService');
    expect(await insertPatient(row)).toEqual({ prn: '0007', hpId: 'HP-7K4M9-QXRT2-M' });
    expect(state.asked).toEqual(['prn, hp_id']);
  });

  it('still saves on an older database without the Patient ID column, and stops asking for it', async () => {
    state.hasHpId = false;
    const { insertPatient } = await import('./clinicDataService');
    expect(await insertPatient(row)).toEqual({ prn: '0007', hpId: '' });
    expect(state.asked).toEqual(['prn, hp_id', 'prn']);
    state.asked = [];
    await insertPatient(row);
    expect(state.asked).toEqual(['prn']);
  });
});
