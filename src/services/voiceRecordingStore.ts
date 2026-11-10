/**
 * Keeps the pieces of a recording on this device (IndexedDB) until the consultation has been written out,
 * so a reload, a crash or a lost connection does not lose it. Holds patient speech: everything is deleted
 * after a successful analysis, on sign-out, and after 3 days.
 * If IndexedDB is not available (some private windows), every call quietly does nothing.
 */
import type { PieceLine } from '../utils/voicePieces';

const DB_NAME = 'homeos-voice';
const DB_VERSION = 1;
const SESSIONS = 'sessions';
const PIECES = 'pieces';
const KEEP_DAYS = 3;

export interface SavedSession {
  id: string;
  visitId: string | null;
  language: string;
  startedAt: number;
  updatedAt: number;
  /** Seconds recorded, as shown on the timer. */
  seconds: number;
}

export interface SavedPiece {
  sessionId: string;
  index: number;
  wav: Blob;
  speechSeconds: number;
  status: 'waiting' | 'done' | 'failed';
  lines?: PieceLine[];
  dropped?: number;
  language?: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(PIECES)) {
          db.createObjectStore(PIECES, { keyPath: ['sessionId', 'index'] }).createIndex('bySession', 'sessionId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | null> {
  return openDb().then(db => new Promise<T | null>(resolve => {
    if (!db) { resolve(null); return; }
    try {
      const tx = db.transaction(store, mode);
      const req = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? (req.result as T) : null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

export const saveSession = (session: SavedSession) => run(SESSIONS, 'readwrite', s => s.put(session)).then(() => undefined);

export const savePiece = (piece: SavedPiece) => run(PIECES, 'readwrite', s => s.put(piece)).then(() => undefined);

export async function updatePiece(sessionId: string, index: number, change: Partial<SavedPiece>) {
  const current = await run<SavedPiece>(PIECES, 'readonly', s => s.get([sessionId, index]));
  if (current) await savePiece({ ...current, ...change, sessionId, index });
}

export async function loadPieces(sessionId: string): Promise<SavedPiece[]> {
  const all = await run<SavedPiece[]>(PIECES, 'readonly', s => s.index('bySession').getAll(sessionId));
  return (all || []).sort((a, b) => a.index - b.index);
}

/** Unfinished recordings, newest first. Ones older than 3 days are deleted on the way. */
export async function listSessions(): Promise<SavedSession[]> {
  const all = (await run<SavedSession[]>(SESSIONS, 'readonly', s => s.getAll())) || [];
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const fresh: SavedSession[] = [];
  for (const session of all) {
    if (session.updatedAt < cutoff) await deleteSession(session.id);
    else fresh.push(session);
  }
  return fresh.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteSession(id: string) {
  const pieces = await loadPieces(id);
  await run(PIECES, 'readwrite', s => { for (const p of pieces) s.delete([id, p.index]); });
  await run(SESSIONS, 'readwrite', s => s.delete(id));
}

/** Sign-out: no recording of the last patient is left on this device. */
export async function clearAllVoiceRecordings() {
  await run(PIECES, 'readwrite', s => s.clear());
  await run(SESSIONS, 'readwrite', s => s.clear());
}
