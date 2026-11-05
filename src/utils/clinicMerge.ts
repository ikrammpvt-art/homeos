/**
 * Merges rows that another device changed (found by the live check) into the rows on screen.
 * Pure: no network, no React. `saved` maps a row id to what the database last confirmed, as the same
 * string `key` produces, so "on screen but different from saved" means somebody here edited it.
 */

export interface MergeResult<T> {
  rows: T[];
  /** Rows added or replaced, with the key to remember as "the database holds this". */
  applied: Array<{ id: string; key: string }>;
}

export function mergeRows<T extends { id: string }>(
  local: T[],
  remote: T[],
  key: (row: T) => string,
  saved: ReadonlyMap<string, string>,
  skip: ReadonlySet<string> = new Set(),
): MergeResult<T> {
  const byId = new Map(local.map(r => [r.id, r]));
  const applied: Array<{ id: string; key: string }> = [];
  const replacements = new Map<string, T>();
  const added: T[] = [];
  const seen = new Set<string>();

  for (const r of remote) {
    if (skip.has(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    const remoteKey = key(r);
    const mine = byId.get(r.id);
    if (!mine) {
      added.push(r);
      applied.push({ id: r.id, key: remoteKey });
      continue;
    }
    // Unsaved typing here always wins; the save will overwrite the older database copy.
    if (saved.get(r.id) !== key(mine)) continue;
    if (remoteKey === saved.get(r.id)) continue; // nothing new
    replacements.set(r.id, r);
    applied.push({ id: r.id, key: remoteKey });
  }

  if (!added.length && !replacements.size) return { rows: local, applied };
  // Lists are newest first, and the live check returns oldest change first, so new rows go on top reversed.
  const rows = [...added.reverse(), ...local.map(r => replacements.get(r.id) ?? r)];
  return { rows, applied };
}

/** The newest `updated_at` among rows (ISO strings compare correctly as text only in one format, so parse). */
export function newestUpdate(current: string, rows: Array<{ updated_at?: string }>): string {
  let best = current ? Date.parse(current) : -Infinity;
  let bestText = current;
  for (const r of rows) {
    const t = r.updated_at ? Date.parse(r.updated_at) : NaN;
    if (!Number.isNaN(t) && t > best) {
      best = t;
      bestText = r.updated_at as string;
    }
  }
  return bestText;
}

/** Steps a timestamp back so rows committed a moment late are still found; fetching a row twice is harmless. */
export function stepBack(iso: string, ms: number): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t - ms).toISOString();
}
