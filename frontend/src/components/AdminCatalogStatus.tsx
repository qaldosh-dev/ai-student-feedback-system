import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AccountSessionExpired, csrfHeaders } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import './AdminPage.css';

export type Source = 'LIVE' | 'CACHE' | 'SAVE';
export type CatalogState = {
  id: string;
  source: Source;
  status: 'RUNNING' | 'READY' | 'APPLIED' | 'FAILED' | 'SUPERSEDED' | 'SAVED';
  previewId: string | null;
  message: string | null;
  academicTerm: string;
  finishedAt?: string | null;
  snapshotPages?: number | null;
};

export async function catalogRequest<T>(path: string, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  const response = await fetch('/api/admin/catalog/' + path, {
    method, credentials: 'same-origin', headers: method === 'POST' ? await csrfHeaders() : {},
    signal: AbortSignal.timeout(30_000), cache: 'no-store',
  });
  if (response.status === 401) throw new AccountSessionExpired();
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || 'Could not complete the catalog request.');
  }
  return response.status === 204 ? null as T : response.json();
}

const CatalogStatus = createContext<{
  state: CatalogState | null;
  refresh: () => Promise<void>;
  accept: (state: CatalogState) => void;
}>({ state: null, refresh: async () => {}, accept: () => {} });

export const useCatalogStatus = () => useContext(CatalogStatus);

export function AdminCatalogStatus({ children }: { children: ReactNode }) {
  const { expireSession } = useAuth();
  const [state, setState] = useState<CatalogState | null>(null);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const result = await catalogRequest<CatalogState | null>('state');
      if (latest.current === request) setState(result);
    } catch (error) {
      if (error instanceof AccountSessionExpired && latest.current === request) expireSession();
    }
  }, [expireSession]);
  const accept = useCallback((result: CatalogState) => {
    latest.current++;
    setState(result);
  }, []);

  const running = state?.status === 'RUNNING';
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function poll() {
      await refresh();
      if (!stopped) timer = window.setTimeout(poll, running ? 2500 : 8000);
    }
    void poll();
    return () => { stopped = true; latest.current++; window.clearTimeout(timer); };
  }, [refresh, running]);

  const labels = {
    RUNNING: 'Checking Moodle…', READY: 'Catalog preview ready', APPLIED: 'Catalog updated',
    FAILED: 'Moodle check failed', SUPERSEDED: 'Catalog history', SAVED: 'Moodle snapshot saved',
  };
  return <CatalogStatus.Provider value={{ state, refresh, accept }}>
    <div className="admin-catalog-status" role="status">
      {state && <Link to="/admin/catalog" data-status={state.status}>
        {running && <span className="admin-catalog-spinner" aria-hidden="true" />}
        {state.source === 'SAVE' && running ? 'Saving Moodle snapshot…'
          : state.source === 'SAVE' && state.status === 'FAILED' ? 'Moodle snapshot could not be saved'
          : state.academicTerm === 'Test semester' && state.status === 'APPLIED' ? 'Test semester history'
          : labels[state.status]}
      </Link>}
    </div>
    {children}
  </CatalogStatus.Provider>;
}
