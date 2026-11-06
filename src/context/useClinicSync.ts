import { useCallback, useEffect, useRef, useState, Dispatch, SetStateAction } from 'react';
import { Patient, OpdVisit, CertificateRecord } from '../types';
import {
  loadClinicData,
  loadClinicChanges,
  patientToRow,
  visitToRow,
  certToRow,
  insertPatient,
  updatePatientRow,
  insertVisit,
  updateVisitRow,
  deleteVisitRow,
  insertCertificate,
  updateCertificateRow,
  formatOpdNo,
  rowToVisit,
} from '../services/clinicDataService';
import { mergeRows, newestUpdate, stepBack } from '../utils/clinicMerge';
import { afterCheck, initialSchedule, nextPollDelay, resetToFast, type CheckOutcome, type ScheduleState } from '../utils/pollSchedule';
import { nudgeSheetSync } from '../services/googleSheetsSyncService';

export type SyncStatus = 'idle' | 'loading' | 'saved' | 'saving' | 'error';

interface Args {
  clinicId: string;
  clinicCode: string;
  patients: Patient[];
  visits: OpdVisit[];
  certificates: CertificateRecord[];
  setPatients: Dispatch<SetStateAction<Patient[]>>;
  setVisits: Dispatch<SetStateAction<OpdVisit[]>>;
  setCertificates: Dispatch<SetStateAction<CertificateRecord[]>>;
}

const SAVE_DELAY_MS = 1200;
const RETRY_DELAY_MS = 8000;
// How far back each live check looks (rows committed a moment late are still found; getting a row twice does
// nothing). How OFTEN a visible tab asks is decided by utils/pollSchedule.ts: fast after activity, slower when
// quiet, slower again when the database answers slowly or fails.
const POLL_OVERLAP_MS = 5000;

/**
 * Loads the clinic's rows from Supabase and saves changed rows back, one row at a time.
 * Screens keep calling setPatients / setVisits as before; this hook notices what differs from
 * what the database last confirmed and writes only that. Patients are written before visits.
 */
export function useClinicSync(a: Args) {
  const { clinicId, clinicCode, patients, visits, certificates, setPatients, setVisits, setCertificates } = a;
  const [status, setStatus] = useState<SyncStatus>('idle');
  const [error, setError] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);
  // Goes up each time a save round finishes, so a screen can wait for "my change is in the database".
  const [savedTick, setSavedTick] = useState(0);

  // Always the newest state, readable from inside async saves.
  const latest = useRef({ patients, visits, certificates });
  latest.current = { patients, visits, certificates };

  // id -> what the database holds for that row, as a string we can compare.
  const saved = useRef(new Map<string, string>());
  const loadedFor = useRef('');
  const flushing = useRef(false);
  // Visits being deleted right now: a save must not write them again while the delete is under way.
  const deleting = useRef(new Set<string>());
  // Visits deleted here this session: a live check that started before the delete must not bring them back.
  const removed = useRef(new Set<string>());
  // Newest database change seen so far; the live check asks only for what is newer.
  const cursor = useRef('');
  const polling = useRef(false);
  const loadSeq = useRef(0);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const patientKey = (p: Patient) => JSON.stringify(patientToRow(p, clinicId));
  // Numbers the database assigns (visit_no, opd_no) are not part of "did the doctor change this".
  const visitKey = (v: OpdVisit) => {
    const { visit_no, opd_no, ...rest } = visitToRow(v, clinicId);
    void visit_no;
    void opd_no;
    return JSON.stringify(rest);
  };
  const certKey = (c: CertificateRecord) => JSON.stringify(certToRow(c, clinicId));

  const flush = useCallback(async () => {
    if (!clinicId || loadedFor.current !== clinicId) return;
    if (flushing.current) {
      again.current = true;
      return;
    }
    flushing.current = true;
    const myClinic = clinicId;
    let wrote = false;
    try {
      do {
        again.current = false;
        if (loadedFor.current !== myClinic) return;
        setStatus('saving');

        for (const p of latest.current.patients) {
          const key = patientKey(p);
          if (saved.current.get(p.id) === key) continue;
          const row = patientToRow(p, myClinic);
          if (!saved.current.has(p.id)) {
            const { prn, hpId } = await insertPatient(row);
            // Take what the database gave: the PRN (another device may have taken ours) and the HomeOS Patient ID.
            latest.current = {
              ...latest.current,
              patients: latest.current.patients.map(x => (x.id === p.id ? { ...x, prn, hpId: hpId || x.hpId } : x)),
            };
            setPatients(prev => prev.map(x => (x.id === p.id ? { ...x, prn, hpId: hpId || x.hpId } : x)));
            if (prn !== p.prn) setVisits(prev => prev.map(v => (v.patientId === p.id ? { ...v, prn } : v)));
            saved.current.set(p.id, JSON.stringify({ ...row, prn }));
          } else {
            await updatePatientRow(row);
            saved.current.set(p.id, key);
          }
          wrote = true;
        }

        for (const v of latest.current.visits) {
          if (deleting.current.has(v.id)) continue;
          const key = visitKey(v);
          if (saved.current.get(v.id) === key) continue;
          const row = visitToRow(v, myClinic);
          if (!saved.current.has(v.id)) {
            const { visit_no, opd_no } = await insertVisit(row);
            const opdNo = formatOpdNo(clinicCode, opd_no);
            if (visit_no !== v.visitNo || opdNo !== v.opdNo) {
              latest.current = {
                ...latest.current,
                visits: latest.current.visits.map(x => (x.id === v.id ? { ...x, visitNo: visit_no, opdNo } : x)),
              };
              setVisits(prev => prev.map(x => (x.id === v.id ? { ...x, visitNo: visit_no, opdNo } : x)));
            }
          } else {
            await updateVisitRow(row);
          }
          saved.current.set(v.id, key);
          wrote = true;
        }

        for (const c of latest.current.certificates) {
          const key = certKey(c);
          if (saved.current.get(c.id) === key) continue;
          const row = certToRow(c, myClinic);
          if (!saved.current.has(c.id)) await insertCertificate(row);
          else await updateCertificateRow(row);
          saved.current.set(c.id, key);
          wrote = true;
        }
      } while (again.current);
      if (wrote) nudgeSheetSync();
      setStatus('saved');
      setError('');
      setSavedTick(t => t + 1);
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Could not save');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), RETRY_DELAY_MS);
    } finally {
      flushing.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId, clinicCode]);

  /**
   * Permanently deletes a visit. Waits for a save that is already running, so it cannot put the
   * visit back afterwards. If the database refuses, the visit stays on screen and the error is thrown.
   */
  const removeVisit = useCallback(async (id: string) => {
    deleting.current.add(id);
    try {
      for (let i = 0; i < 300 && flushing.current; i++) await new Promise(resolve => setTimeout(resolve, 100));
      if (flushing.current) throw new Error('Saving is still busy. Try again in a moment.');
      if (saved.current.has(id)) await deleteVisitRow(id); // a visit never saved has nothing in the database
      saved.current.delete(id);
      removed.current.add(id);
      latest.current = { ...latest.current, visits: latest.current.visits.filter(v => v.id !== id) };
      setVisits(prev => prev.filter(v => v.id !== id));
      nudgeSheetSync();
    } finally {
      deleting.current.delete(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    saved.current = new Map();
    removed.current = new Set();
    cursor.current = '';
    loadSeq.current += 1;
    loadedFor.current = '';
    setIsLoaded(false);
    if (timer.current) clearTimeout(timer.current);
    setPatients([]);
    setVisits([]);
    setCertificates([]);
    if (!clinicId) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    setError('');
    try {
      const data = await loadClinicData(clinicId, clinicCode);
      for (const p of data.patients) saved.current.set(p.id, patientKey(p));
      for (const v of data.visits) saved.current.set(v.id, visitKey(v));
      for (const c of data.certificates) saved.current.set(c.id, certKey(c));
      latest.current = data;
      cursor.current = data.cursor;
      setPatients(data.patients);
      setVisits(data.visits);
      setCertificates(data.certificates);
      loadedFor.current = clinicId;
      setIsLoaded(true);
      setStatus('saved');
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Could not load');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId, clinicCode]);

  /**
   * Live check: fetches patients and visits that another device added or changed, and merges them in.
   * Rows with unsaved edits here are left alone. Failures are silent; the schedule simply backs off and
   * tries again. Returns what happened and how long the database requests took, for the schedule.
   */
  const poll = useCallback(async (): Promise<{ outcome: CheckOutcome; ms: number }> => {
    const myClinic = clinicId;
    if (!myClinic || loadedFor.current !== myClinic || polling.current || flushing.current) return { outcome: 'skipped', ms: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { outcome: 'skipped', ms: 0 };
    polling.current = true;
    const seq = loadSeq.current;
    const startedAt = performance.now();
    try {
      const known = new Set(latest.current.patients.map(p => p.id));
      const res = await loadClinicChanges(myClinic, clinicCode, stepBack(cursor.current, POLL_OVERLAP_MS), known);
      const ms = performance.now() - startedAt;
      if (loadedFor.current !== myClinic || loadSeq.current !== seq) return { outcome: 'skipped', ms };

      const prnById = new Map(latest.current.patients.map(p => [p.id, p.prn]));
      for (const [id, prn] of res.prnById) prnById.set(id, prn);
      const remoteVisits = res.visitRows.map(r => rowToVisit(r, prnById.get(r.patient_id) || '', clinicCode));

      // The merge only reads this copy and the rows it is given, so running it again gives the same answer.
      const snapshot = new Map(saved.current);
      const skip = new Set([...deleting.current, ...removed.current]);
      // "Changed" = a returned row differs from what the database last showed us. Rows that only came back
      // because of the look-back window are equal, so they count as quiet.
      const changed =
        res.patients.some(p => snapshot.get(p.id) !== patientKey(p)) ||
        remoteVisits.some(v => !skip.has(v.id) && snapshot.get(v.id) !== visitKey(v));
      setPatients(prev => {
        const out = mergeRows(prev, res.patients, patientKey, snapshot);
        for (const a of out.applied) saved.current.set(a.id, a.key);
        return out.rows;
      });
      setVisits(prev => {
        const out = mergeRows(prev, remoteVisits, visitKey, snapshot, skip);
        for (const a of out.applied) saved.current.set(a.id, a.key);
        return out.rows;
      });
      cursor.current = newestUpdate(cursor.current, [{ updated_at: res.cursor }]);
      return { outcome: changed ? 'changed' : 'quiet', ms };
    } catch {
      // Silent on purpose: this is a background refresh, not a save.
      return { outcome: 'failed', ms: performance.now() - startedAt };
    } finally {
      polling.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId, clinicCode]);

  // The schedule: a visible tab checks again after a wait chosen from what the last checks found and how fast
  // the database answered (see utils/pollSchedule.ts). Each wait starts after the previous check finished, so
  // checks never pile up. A hidden tab sends nothing and checks at once when it comes back.
  const schedule = useRef<ScheduleState>(initialSchedule());
  const boostRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!clinicId || !isLoaded) return;
    let stopped = false;
    let waiting: ReturnType<typeof setTimeout> | null = null;
    schedule.current = initialSchedule();
    const visible = () => document.visibilityState === 'visible';
    const clear = () => {
      if (waiting) clearTimeout(waiting);
      waiting = null;
    };
    const planNext = () => {
      clear();
      if (stopped || !visible()) return;
      waiting = setTimeout(() => void run(), nextPollDelay(schedule.current));
    };
    const run = async () => {
      waiting = null;
      if (stopped || !visible()) return;
      const { outcome, ms } = await poll();
      if (stopped) return;
      schedule.current = afterCheck(schedule.current, outcome, ms);
      planNext();
    };
    // Back to the fastest pace; with `now`, also check straight away (tab shown, network back).
    const wake = (now: boolean) => {
      schedule.current = resetToFast(schedule.current);
      if (!visible()) return clear();
      if (now) {
        clear();
        void run();
      } else if (!polling.current) planNext();
    };
    boostRef.current = () => wake(false);
    const onVisibility = () => (visible() ? wake(true) : clear());
    const onFocus = () => wake(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    planNext();
    return () => {
      stopped = true;
      clear();
      boostRef.current = () => undefined;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
    };
  }, [clinicId, isLoaded, poll]);

  // A save finished here: this clinic is busy right now, so go back to the fastest pace.
  useEffect(() => {
    if (savedTick > 0) boostRef.current();
  }, [savedTick]);

  /** True once this visit (and its patient) are in the database exactly as shown on screen. */
  const isVisitSaved = useCallback((visitId: string) => {
    const v = latest.current.visits.find(x => x.id === visitId);
    if (!v) return false;
    const p = latest.current.patients.find(x => x.id === v.patientId);
    if (p && saved.current.get(p.id) !== patientKey(p)) return false;
    return saved.current.get(v.id) === visitKey(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId]);

  // Load when the clinic changes (also clears the old clinic's rows from memory).
  useEffect(() => {
    void load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      loadedFor.current = '';
    };
  }, [load]);

  // Save a moment after the last change.
  useEffect(() => {
    if (loadedFor.current !== clinicId || !clinicId) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [patients, visits, certificates, clinicId, flush]);

  // Warn before closing the tab while changes are not saved yet.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (status === 'saving' || status === 'error') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  return { status, error, isLoaded, removeVisit, savedTick, isVisitSaved, retry: () => void (isLoaded ? flush() : load()) };
}
