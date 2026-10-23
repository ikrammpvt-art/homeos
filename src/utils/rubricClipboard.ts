/**
 * The repertory clipboard: the rubrics a doctor has picked for ONE patient in ONE clinic.
 * It lives in the browser so the Repertory desk and the AI voice case taking can share it, but it is
 * kept per clinic + patient (never one list for the whole browser) and wiped when anyone signs out,
 * so on a shared clinic computer one patient's rubrics can never show up on another patient.
 */

export interface ClipboardRubricMeta {
  clipboardId: number; // 1 = Mentals, 2 = Generals, 3 = Particulars, 4 = Causation
  weight: number; // 1, 2, 3
  isEliminative: boolean; // Underline: must be covered
}

export type ClipboardMeta = Record<string | number, ClipboardRubricMeta>;

export const RUBRIC_CLIPBOARD_EVENT = 'homoeo_rubrics_updated';
const KEY_PREFIX = 'homoeo_rubric_clipboard:';
/** The old single browser-wide key. It is never read again, only deleted. */
const LEGACY_KEY = 'homoeo_selected_rubrics';

/** The storage key for one patient, or null when no patient is open (then nothing is stored). */
export function rubricClipboardKey(clinicId?: string | null, patientId?: string | null): string | null {
  if (!clinicId || !patientId) return null;
  return `${KEY_PREFIX}${clinicId}:${patientId}`;
}

/** Turns stored text into a clipboard, dropping anything that is not a well-formed entry. */
export function parseClipboard(raw: string | null): ClipboardMeta {
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const clean: ClipboardMeta = {};
    for (const [id, m] of Object.entries(data as Record<string, any>)) {
      if (!m || typeof m !== 'object') continue;
      const clipboardId = Number(m.clipboardId);
      const weight = Number(m.weight);
      if (!Number.isInteger(clipboardId) || clipboardId < 1 || clipboardId > 4) continue;
      clean[id] = {
        clipboardId,
        weight: Number.isFinite(weight) && weight >= 1 && weight <= 3 ? weight : 1,
        isEliminative: Boolean(m.isEliminative),
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export function readRubricClipboard(key: string | null): ClipboardMeta {
  if (!key) return {};
  try {
    return parseClipboard(localStorage.getItem(key));
  } catch {
    return {};
  }
}

export function writeRubricClipboard(key: string | null, meta: ClipboardMeta): void {
  if (!key) return;
  try {
    if (Object.keys(meta).length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(meta));
  } catch {
    // Storage full or blocked: the clipboard still works on screen, it just is not remembered.
  }
}

/** Where a rubric goes by its chapter name. */
export function clipboardIdForChapter(chapter: string | undefined | null): number {
  const ch = String(chapter || '').toLowerCase();
  if (ch.includes('mind')) return 1;
  if (ch.includes('general')) return 2;
  if (ch.includes('cause') || ch.includes('causation') || ch.includes('ailment')) return 4;
  return 3;
}

/** Adds rubrics (for example from the AI voice analysis) to one patient's clipboard and tells the desk. */
export function addRubricsToClipboard(key: string | null, rubrics: Array<{ id: string | number; chapter?: string | null }>): void {
  if (!key || rubrics.length === 0) return;
  const meta = readRubricClipboard(key);
  for (const r of rubrics) {
    meta[r.id] = { clipboardId: clipboardIdForChapter(r.chapter), weight: 1, isEliminative: false };
  }
  writeRubricClipboard(key, meta);
  window.dispatchEvent(new Event(RUBRIC_CLIPBOARD_EVENT));
}

/** Removes every clipboard (and the old shared one) from this browser. Called on sign-out. */
export function clearAllRubricClipboards(): void {
  try {
    const doomed: string[] = [LEGACY_KEY];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(KEY_PREFIX)) doomed.push(k);
    }
    doomed.forEach(k => localStorage.removeItem(k));
  } catch {
    // Storage blocked: nothing was stored.
  }
}
