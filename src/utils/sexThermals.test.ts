import { describe, expect, it } from 'vitest';
import { legacySexThermalsFor, splitLegacySexThermals } from './sexThermals';

describe('splitLegacySexThermals', () => {
  it('keeps empty and dash-only values empty', () => {
    expect(splitLegacySexThermals('')).toEqual({ sex: '', thermals: '' });
    expect(splitLegacySexThermals(' - ')).toEqual({ sex: '', thermals: '' });
  });

  it('moves a known thermal tag to thermals', () => {
    expect(splitLegacySexThermals('Chilly (wants warmth & covers)')).toEqual({
      sex: '',
      thermals: 'Chilly (wants warmth & covers)',
    });
  });

  it('keeps sexual text in sex', () => {
    expect(splitLegacySexThermals('Excessive desire')).toEqual({ sex: 'Excessive desire', thermals: '' });
  });

  it('splits a mixed old value into two clean lists', () => {
    expect(splitLegacySexThermals('Chilly (wants warmth & covers); Decreased libido / Exhaustion')).toEqual({
      sex: 'Decreased libido / Exhaustion',
      thermals: 'Chilly (wants warmth & covers)',
    });
  });

  it('keeps several thermal tags in their written order', () => {
    expect(splitLegacySexThermals('Hot patient (cannot bear warm room/sun); Chilly (wants warmth & covers)')).toEqual({
      sex: '',
      thermals: 'Hot patient (cannot bear warm room/sun); Chilly (wants warmth & covers)',
    });
  });

  it('does not guess at the doctor\'s own thermal wording', () => {
    expect(splitLegacySexThermals('Chilly patient, worse in winter')).toEqual({
      sex: 'Chilly patient, worse in winter',
      thermals: '',
    });
  });

  it('trims spaces around each tag', () => {
    expect(splitLegacySexThermals('  Chilly (wants warmth & covers) ;  Excessive desire  ')).toEqual({
      sex: 'Excessive desire',
      thermals: 'Chilly (wants warmth & covers)',
    });
  });
});

describe('legacySexThermalsFor', () => {
  it('splits an old visit that has no thermals key', () => {
    expect(legacySexThermalsFor({ sex: 'Chilly (wants warmth & covers); Excessive desire' })).toEqual({
      sex: 'Excessive desire',
      thermals: 'Chilly (wants warmth & covers)',
    });
  });

  it('does not split a new visit just because thermals is empty', () => {
    expect(legacySexThermalsFor({ sex: 'Chilly (wants warmth & covers)', thermals: '' })).toBeNull();
  });

  it('does nothing when there is no readable sex text', () => {
    expect(legacySexThermalsFor({})).toBeNull();
    expect(legacySexThermalsFor({ sex: ' - ' })).toBeNull();
  });
});
