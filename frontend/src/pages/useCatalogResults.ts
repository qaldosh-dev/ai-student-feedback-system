import { useEffect, useRef, useState } from 'react';

const SEARCH_DELAY_MS = 300;

interface CatalogResults<T> {
  rows: T[] | null;
  pending: boolean;
  error: boolean;
}

export function useCatalogResults<T>(searchKey: string, load: (signal: AbortSignal) => Promise<T[]>) {
  const [result, setResult] = useState<CatalogResults<T>>({ rows: null, pending: true, error: false });
  const [attempt, setAttempt] = useState(0);
  const lastRequestedSearch = useRef(searchKey);

  useEffect(() => {
    const controller = new AbortController();
    setResult(previous => ({ ...previous, pending: true, error: false }));

    async function request() {
      lastRequestedSearch.current = searchKey;
      try {
        const rows = await load(controller.signal);
        if (!controller.signal.aborted) setResult({ rows, pending: false, error: false });
      } catch {
        if (!controller.signal.aborted) {
          setResult(previous => ({ ...previous, pending: false, error: true }));
        }
      }
    }

    const timer = searchKey === lastRequestedSearch.current
      ? undefined
      : window.setTimeout(request, SEARCH_DELAY_MS);
    if (timer === undefined) void request();

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchKey, load, attempt]);

  return { ...result, retry: () => setAttempt(previous => previous + 1) };
}
