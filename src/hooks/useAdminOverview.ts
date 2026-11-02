import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDirectoryOverview, type AdminOverview } from '../services/adminService';

export const OVERVIEW_REFRESH_MS = 30_000;

/**
 * Loads the admin overview once, then (only while `poll` is on and the browser tab is visible) asks again
 * every 30 seconds. Old numbers stay on screen while a refresh runs or fails, so the page never flashes empty.
 */
export function useAdminOverview(poll: boolean) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    const mine = ++generation.current;
    setPending(true);
    try {
      const next = await fetchDirectoryOverview(controller.signal);
      if (generation.current === mine && !controller.signal.aborted) { setData(next); setError(''); setUpdatedAt(Date.now()); }
    } catch (e) {
      if (generation.current === mine && !controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load the overview.');
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (generation.current === mine) setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { generation.current++; inFlight.current?.abort(); inFlight.current = null; };
  }, [load]);

  useEffect(() => {
    if (!poll) return;
    const tick = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = setInterval(tick, OVERVIEW_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && (!updatedAt || Date.now() - updatedAt >= OVERVIEW_REFRESH_MS)) void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [poll, load, updatedAt]);

  return { data, error, pending, updatedAt, refresh: load };
}
