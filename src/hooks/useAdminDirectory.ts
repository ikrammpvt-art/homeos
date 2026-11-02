import { useEffect, useRef, useState } from 'react';
import { AdminDirectoryError, type AdminDirectoryPage } from '../services/adminService';

interface DirectoryState<T, C> {
  scope: string;
  rows: T[];
  nextCursor: C | null;
  hasMore: boolean;
  pending: boolean;
  error: string;
}

export function useAdminDirectory<T, C>(scope: string, enabled: boolean,
  request: (cursor: C | null, signal: AbortSignal) => Promise<AdminDirectoryPage<T, C>>,
  rowId: (row: T) => string) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<DirectoryState<T, C>>({ scope, rows: [], nextCursor: null, hasMore: false, pending: false, error: '' });
  const generation = useRef(0);
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    active.current = controller;
    setState({ scope, rows: [], nextCursor: null, hasMore: false, pending: enabled, error: '' });
    const timer = enabled ? setTimeout(async () => {
      try {
        const page = await request(null, controller.signal);
        if (generation.current === current && !controller.signal.aborted) {
          setState({ scope, rows: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore, pending: false, error: '' });
        }
      } catch (error) {
        if (generation.current === current && !controller.signal.aborted) {
          setState({ scope, rows: [], nextCursor: null, hasMore: false, pending: false, error: error instanceof Error ? error.message : 'Could not load the directory.' });
        }
      } finally {
        if (active.current === controller) active.current = null;
      }
    }, 300) : undefined;
    if (!enabled) active.current = null;
    return () => {
      clearTimeout(timer);
      controller.abort();
      active.current?.abort();
      active.current = null;
      generation.current++;
    };
  }, [scope, enabled, request, retry]);

  async function loadMore() {
    if (!enabled || active.current || state.scope !== scope || state.pending || !state.hasMore || !state.nextCursor) return;
    const current = generation.current;
    const controller = new AbortController();
    active.current = controller;
    setState(previous => ({ ...previous, pending: true, error: '' }));
    try {
      const page = await request(state.nextCursor, controller.signal);
      if (generation.current === current && !controller.signal.aborted) {
        setState(previous => ({ scope, rows: [...new Map([...previous.rows, ...page.items].map(row => [rowId(row), row])).values()],
          nextCursor: page.nextCursor, hasMore: page.hasMore, pending: false, error: '' }));
      }
    } catch (error) {
      if (generation.current === current && !controller.signal.aborted) {
        const forbidden = error instanceof AdminDirectoryError && [401, 403].includes(error.status);
        setState(previous => ({ ...previous, ...(forbidden ? { rows: [], nextCursor: null, hasMore: false } : {}), pending: false,
          error: error instanceof Error ? error.message : 'Could not load the next page.' }));
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  // Scope-tagging also hides old rows during the render before the effect has cancelled its request.
  const visible = state.scope === scope && enabled ? state : { scope, rows: [] as T[], nextCursor: null, hasMore: false, pending: enabled, error: '' };
  return { ...visible, loadMore, refresh: () => setRetry(n => n + 1) };
}
