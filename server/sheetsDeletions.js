import { sbRequest } from './supabaseAdmin.js';
import { indexRows, rowKey, visitLayout, DATA_START_ROW } from './sheetsMirror.js';

/**
 * Removes the Google Sheet row of a visit a doctor deleted on purpose.
 *
 * This is the one place the mirror deletes anything. `delete_visit()` (migration 0016) leaves a
 * note in `sheet_row_deletions` with the PRN and visit number. Here we take out exactly that
 * row of the clinic's visit tab, then mark the note done. Patients and Certificates tabs are
 * never touched, and a header row can never be removed.
 *
 * Until the migration is applied the table does not exist: reading it then returns nothing
 * and the normal sync carries on unchanged.
 */

const MAX_NOTES = 200;
const inList = ids => `in.(${ids.join(',')})`;

/** Pending notes for these clinics, grouped by clinic id. Empty when there are none (or no table yet). */
export async function fetchPendingDeletions(clinicIds, request = sbRequest) {
  const out = new Map();
  if (!clinicIds.length) return out;
  let res;
  try {
    res = await request(
      `/rest/v1/sheet_row_deletions?clinic_id=${inList(clinicIds)}&done_at=is.null&select=id,clinic_id,patient_id,prn,visit_no&order=created_at.asc&limit=${MAX_NOTES}`,
    );
  } catch {
    return out; // the normal copy must never stop because this lookup failed; the notes stay pending
  }
  if (!res.ok) return out;
  for (const note of res.json || []) {
    if (!out.has(note.clinic_id)) out.set(note.clinic_id, []);
    out.get(note.clinic_id).push(note);
  }
  return out;
}

/** True when a visit with this patient and number exists again (the next visit reuses the number). */
async function visitExists(note, request) {
  const res = await request(
    `/rest/v1/visits?patient_id=eq.${note.patient_id}&visit_no=eq.${Number(note.visit_no)}&select=id&limit=1`,
  );
  if (!res.ok) throw new Error(`visit lookup failed (${res.status})`);
  return (res.json || []).length > 0;
}

/**
 * Takes the noted rows out of the visit tab. Call it after the clinic's normal copy, so a visit
 * that was being written while it was deleted is removed again. Returns how many rows went.
 */
export async function applySheetDeletions({ client, sheet, notes, request = sbRequest }) {
  if (!notes?.length) return { removed: 0 };
  const id = sheet.spreadsheet_id;
  const spec = visitLayout(sheet.tab_name);
  const existing = indexRows(
    await client.readRows(id, sheet.tab_name, { startRow: DATA_START_ROW, lastColumn: spec.lastColumn }),
  );

  const rowsToRemove = new Set();
  for (const note of notes) {
    // A newer visit took the same number: its normal copy overwrites that row, so keep it.
    if (await visitExists(note, request)) continue;
    const found = existing.get(rowKey(note.prn, note.visit_no));
    if (found && found.rowIndex >= DATA_START_ROW) rowsToRemove.add(found.rowIndex);
  }

  if (rowsToRemove.size) {
    const info = await client.info(id);
    const tab = (info.sheets || []).find(s => s.title === sheet.tab_name);
    if (tab?.sheetId === undefined) throw new Error('The visit tab was not found in the sheet');
    // Bottom row first so the numbers of the rows still to go do not shift.
    const requests = [...rowsToRemove].sort((a, b) => b - a).map(row => ({
      deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } },
    }));
    await client.batchUpdate(id, requests);
  }

  const res = await request(`/rest/v1/sheet_row_deletions?id=${inList(notes.map(n => n.id))}`, {
    method: 'PATCH',
    body: { done_at: new Date().toISOString() },
    headers: { Prefer: 'return=minimal' },
  });
  if (!res.ok) throw new Error(`could not mark sheet notes done (${res.status})`);
  return { removed: rowsToRemove.size };
}
