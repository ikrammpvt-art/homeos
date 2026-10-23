import { beforeEach, describe, expect, it } from 'vitest';
import {
  addRubricsToClipboard,
  clearAllRubricClipboards,
  clipboardIdForChapter,
  parseClipboard,
  readRubricClipboard,
  rubricClipboardKey,
  writeRubricClipboard,
} from './rubricClipboard';

// A tiny in-memory stand-in for the browser's localStorage and window.
class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}

beforeEach(() => {
  (globalThis as any).localStorage = new MemoryStorage();
  (globalThis as any).window = { dispatchEvent: () => true };
});

const A = rubricClipboardKey('clinic-1', 'patient-A');
const B = rubricClipboardKey('clinic-1', 'patient-B');
const OTHER_CLINIC = rubricClipboardKey('clinic-2', 'patient-A');

describe('rubricClipboardKey', () => {
  it('is different for each patient and each clinic', () => {
    expect(new Set([A, B, OTHER_CLINIC]).size).toBe(3);
  });
  it('is null when no patient or clinic is open', () => {
    expect(rubricClipboardKey('clinic-1', undefined)).toBeNull();
    expect(rubricClipboardKey(undefined, 'patient-A')).toBeNull();
    expect(rubricClipboardKey('', '')).toBeNull();
  });
});

describe('one patient never sees another patient\'s rubrics', () => {
  it('keeps clipboards apart', () => {
    writeRubricClipboard(A, { 1: { clipboardId: 1, weight: 2, isEliminative: true } });
    expect(readRubricClipboard(A)).toEqual({ 1: { clipboardId: 1, weight: 2, isEliminative: true } });
    expect(readRubricClipboard(B)).toEqual({});
    expect(readRubricClipboard(OTHER_CLINIC)).toEqual({});
  });
  it('does not store anything without a patient', () => {
    writeRubricClipboard(null, { 1: { clipboardId: 1, weight: 1, isEliminative: false } });
    expect(localStorage.length).toBe(0);
    expect(readRubricClipboard(null)).toEqual({});
  });
  it('removes the entry when the clipboard is emptied', () => {
    writeRubricClipboard(A, { 1: { clipboardId: 1, weight: 1, isEliminative: false } });
    writeRubricClipboard(A, {});
    expect(localStorage.length).toBe(0);
  });
});

describe('clearAllRubricClipboards', () => {
  it('wipes every patient\'s clipboard and the old shared key, but nothing else', () => {
    writeRubricClipboard(A, { 1: { clipboardId: 1, weight: 1, isEliminative: false } });
    writeRubricClipboard(B, { 2: { clipboardId: 2, weight: 1, isEliminative: false } });
    localStorage.setItem('homoeo_selected_rubrics', '{"46109":{"clipboardId":1,"weight":2,"isEliminative":false}}');
    localStorage.setItem('unrelated', 'keep');
    clearAllRubricClipboards();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem('unrelated')).toBe('keep');
  });
});

describe('addRubricsToClipboard', () => {
  it('files rubrics by chapter into the right clipboard and keeps what was there', () => {
    writeRubricClipboard(A, { 5: { clipboardId: 2, weight: 3, isEliminative: true } });
    addRubricsToClipboard(A, [{ id: 10, chapter: 'Mind' }, { id: 11, chapter: 'Generalities' }, { id: 12, chapter: 'Head' }, { id: 13, chapter: 'Ailments from' }]);
    const meta = readRubricClipboard(A);
    expect(meta[5]).toEqual({ clipboardId: 2, weight: 3, isEliminative: true });
    expect([meta[10].clipboardId, meta[11].clipboardId, meta[12].clipboardId, meta[13].clipboardId]).toEqual([1, 2, 3, 4]);
  });
  it('does nothing without a patient', () => {
    addRubricsToClipboard(null, [{ id: 1, chapter: 'Mind' }]);
    expect(localStorage.length).toBe(0);
  });
});

describe('parseClipboard', () => {
  it('survives broken or hostile stored text', () => {
    expect(parseClipboard(null)).toEqual({});
    expect(parseClipboard('not json')).toEqual({});
    expect(parseClipboard('[1,2]')).toEqual({});
    expect(parseClipboard('{"1":null,"2":{"clipboardId":9},"3":{"clipboardId":2,"weight":99}}')).toEqual({
      3: { clipboardId: 2, weight: 1, isEliminative: false },
    });
  });
});

describe('clipboardIdForChapter', () => {
  it('maps chapters', () => {
    expect(clipboardIdForChapter('Mind')).toBe(1);
    expect(clipboardIdForChapter('GENERALITIES')).toBe(2);
    expect(clipboardIdForChapter('Causation')).toBe(4);
    expect(clipboardIdForChapter(undefined)).toBe(3);
  });
});
