import { describe, expect, it } from 'vitest';
import {
  buildSearchIndex, editDistance, fuzzyFilter, phoneDigits, queryWords, searchIndex, soundKey, wordMatchesQuery,
  type SearchField,
} from './fuzzySearch';

interface P { id: string; name: string; phone: string; city: string; }
const people: P[] = [
  { id: '1', name: 'Mohammed Ekram Qureshi', phone: '+91 98765 00011', city: 'Mumbai' },
  { id: '2', name: 'Sunita Patil', phone: '9822012345', city: 'Pune' },
  { id: '3', name: 'Santosh Kulkarni', phone: '', city: 'Nashik' },
  { id: '4', name: 'Ram Shinde', phone: '9000000004', city: 'Thane' },
  { id: '5', name: 'Ramesh Iyer', phone: '9000000005', city: 'Mumbai' },
];
const fields = (p: P): SearchField[] => [
  { key: 'name', text: p.name },
  { key: 'phone', text: p.phone, phone: true, weight: 0.9 },
  { key: 'city', text: p.city, weight: 0.5 },
];
const index = buildSearchIndex(people, fields);
const ids = (q: string) => searchIndex(index, q).map(h => h.item.id);

describe('building blocks', () => {
  it('sound keys join common Indian spelling variants', () => {
    expect(soundKey('mohammad')).toBe(soundKey('muhammed'));
    expect(soundKey('mohamed')).toBe(soundKey('mohammed'));
    expect(soundKey('suneeta')).toBe(soundKey('sunita'));
    expect(soundKey('kureshi')).toBe(soundKey('qureshi'));
    expect(soundKey('ikram')).toBe(soundKey('ekram'));
  });
  it('edit distance counts a swap of two letters as one mistake', () => {
    expect(editDistance('ekarm', 'ekram')).toBe(1);
    expect(editDistance('sunita', 'sunita')).toBe(0);
    expect(editDistance('abcdef', 'uvwxyz', 2)).toBe(3);
  });
  it('phone numbers ignore +91, spaces and a leading 0', () => {
    expect(phoneDigits('+91 98765 00011')).toBe('9876500011');
    expect(phoneDigits('09876500011')).toBe('9876500011');
    expect(queryWords('+91 98765-00011')).toEqual(['9876500011']);
  });
});

describe('finding people despite mistakes', () => {
  it('exact, any order, and partial words', () => {
    expect(ids('ekram qureshi')[0]).toBe('1');
    expect(ids('qureshi mohammed')[0]).toBe('1');
    expect(ids('sun')[0]).toBe('2');
  });
  it('spelling variants and typos', () => {
    expect(ids('muhammad')).toContain('1');
    expect(ids('mohamad')).toContain('1');
    expect(ids('kureshi')).toContain('1');
    expect(ids('ekarm')).toContain('1');
    expect(ids('suneeta')).toContain('2');
    expect(ids('sunitha')).toContain('2');
    expect(ids('kulkrni')).toContain('3');
    expect(ids('mohm')).toContain('1');
  });
  it('phone in any format, and part of a number', () => {
    expect(ids('9876500011')).toEqual(['1']);
    expect(ids('+91 98765 00011')).toEqual(['1']);
    expect(ids('98220')).toEqual(['2']);
  });
  it('short words must be exact or a word start, so they do not pull in everyone', () => {
    expect(ids('ram')).toEqual(['4', '5']);
    expect(ids('rak')).toEqual([]);
  });
  it('every typed word has to match', () => {
    expect(ids('sunita mumbai')).toEqual([]);
    expect(ids('ramesh mumbai')).toEqual(['5']);
  });
  it('ranks exact above word start above typo, and a name above a city', () => {
    const hits = searchIndex(index, 'ram');
    expect(hits[0].item.id).toBe('4');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
    const mumbai = searchIndex(index, 'mumbai');
    expect(mumbai[0].matchedFields).toEqual(['city']);
  });
  it('says nothing for an empty or unmatched query', () => {
    expect(ids('')).toEqual([]);
    expect(ids('zzzzzz')).toEqual([]);
  });
});

describe('helpers for the screens', () => {
  it('fuzzyFilter keeps everything for an empty query and sorts the rest', () => {
    expect(fuzzyFilter(people, '  ', fields)).toHaveLength(5);
    expect(fuzzyFilter(people, 'patl', fields).map(p => p.id)).toEqual(['2']);
  });
  it('highlight check accepts close words only', () => {
    expect(wordMatchesQuery('Qureshi,', 'kureshi')).toBe(true);
    expect(wordMatchesQuery('Patil', 'kureshi')).toBe(false);
  });
});
