import { useEffect, useState } from 'react';
import { AccountSessionExpired } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import AdminPage from '../components/AdminPage';
import { catalogRequest, useCatalogStatus } from '../components/AdminCatalogStatus';
import type { Source } from '../components/AdminCatalogStatus';

interface CatalogSummary {
  teachersCreated: number; coursesCreated: number; offeringsCreated: number;
  teachersReused: number; coursesReused: number; offeringsReused: number; conflicts: string[];
}
interface Changes {
  summary: CatalogSummary;
  teachers: string[];
  courses: string[];
  offerings: string[];
  nameChanges: { kind: string; key: string; before: string; after: string }[];
  conflictingCourseCodes: string[];
}
interface Preview {
  id: string; source: Source; asOf: string | null; pages: number; cards: number;
  skippedCards: number; excludedRelationships: number; skippedCourseCodes: string[]; changes: Changes;
}

interface HistoryEntry {
  id: string; source: Source; status: 'APPLIED' | 'SUPERSEDED' | 'FAILED';
  startedAt: string; finishedAt: string; summary: CatalogSummary | null; message: string | null;
}

function Additions({ title, items }: { title: string; items: string[] }) {
  return items.length > 0
    ? <details><summary>{title} ({items.length})</summary><ul>{items.map(item => <li key={item}>{item}</li>)}</ul></details>
    : null;
}

export function CatalogResult({ preview, applied, busy, onApply, onSkip }: {
  preview: Preview; applied: boolean; busy: boolean; onApply: () => void; onSkip: () => void;
}) {
  const { changes } = preview;
  const { teachers, courses, offerings, nameChanges, summary } = changes;
  const hasChanges = teachers.length + courses.length + offerings.length + nameChanges.length > 0;
  return <section className="admin-panel admin-catalog-results">
    <div className="admin-card-header">
      <h2>{applied ? 'Catalog updated' : 'Update preview'}</h2>
      <p className="admin-muted">{preview.source === 'CACHE' ? 'Saved snapshot' : 'Live Moodle'}{preview.asOf && ' · ' + new Date(preview.asOf).toLocaleString()}</p>
    </div>
    <p className="admin-muted">{preview.pages} pages · {preview.cards} course cards · {preview.skippedCards} skipped cards · {preview.excludedRelationships} excluded teacher–course relationships</p>
    {preview.skippedCourseCodes.length > 0 && <p><strong>Courses skipped for this update</strong> · {preview.skippedCourseCodes.join(', ')}</p>}
    <h3>{applied ? 'Added' : 'To add'}</h3>
    <dl className="admin-stats">
      <div><dt>Teachers</dt><dd>{teachers.length}</dd></div>
      <div><dt>Courses</dt><dd>{courses.length}</dd></div>
      <div><dt>Offerings</dt><dd>{offerings.length}</dd></div>
    </dl>
    <p><strong>Existing matches</strong> · {summary.teachersReused} teachers · {summary.coursesReused} courses · {summary.offeringsReused} offerings</p>
    <Additions title="Teachers" items={teachers} />
    <Additions title="Courses" items={courses} />
    <Additions title="Course offerings" items={offerings} />
    {nameChanges.length > 0 && <div><h3>Display name updates ({nameChanges.length})</h3><ul>
      {nameChanges.map(change => <li key={change.kind + change.key}>{change.kind} {change.key} · {change.before} → {change.after}</li>)}
    </ul></div>}
    {summary.conflicts.length > 0 ? <div className="admin-notice" data-tone="warning" role="alert"><h3>Conflicts block this update</h3>
      <ul>{summary.conflicts.map((conflict, i) => <li key={i}>{conflict}</li>)}</ul>
      {changes.conflictingCourseCodes.length > 0 && <button className="account-button" disabled={busy} onClick={onSkip}>
        Skip conflicting courses and preview again
      </button>}</div>
      : !hasChanges ? <p role="status">The catalog already matches the eligible source records.</p>
      : !applied && <div><button className="account-button admin-primary" disabled={busy} onClick={onApply}>Apply changes</button></div>}
  </section>;
}

export default function AdminCatalogPage() {
  const { expireSession } = useAuth();
  const { state, refresh, accept } = useCatalogStatus();
  const [selectedSource, setSelectedSource] = useState<Source | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const source = selectedSource ?? state?.source ?? 'LIVE';
  const previewId = state?.previewId;
  const running = state?.status === 'RUNNING';
  const applied = state?.status === 'APPLIED';
  const currentPreview = preview?.id === previewId ? preview : null;

  useEffect(() => {
    if (!previewId) return;
    let cancelled = false;
    catalogRequest<Preview>('preview/' + previewId).then(result => {
      if (!cancelled) setPreview(result);
    }).catch((failure: unknown) => {
      if (cancelled) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not open the catalog preview.');
    });
    return () => { cancelled = true; };
  }, [previewId, expireSession]);

  useEffect(() => {
    let cancelled = false;
    catalogRequest<HistoryEntry[]>('history').then(result => {
      if (!cancelled) { setHistory(result); setHistoryError(''); }
    }).catch((failure: unknown) => {
      if (cancelled) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setHistoryError('Could not load the catalog history.');
    });
    return () => { cancelled = true; };
  }, [state?.id, state?.status, expireSession]);

  async function run(action: 'check' | 'skip' | 'apply') {
    if (busy || running || (action !== 'check' && !currentPreview)) return;
    setError('');
    const message = {
      apply: 'Applying reviewed changes…',
      skip: 'Recalculating the preview without conflicting courses…',
      check: 'Starting the catalog check…',
    };
    setBusy(message[action]);
    try {
      if (action === 'apply' && currentPreview) {
        await catalogRequest<Changes>('apply/' + currentPreview.id, 'POST');
        if (state) accept({ ...state, status: 'APPLIED' });
      } else if (action === 'skip' && currentPreview) {
        const filtered = await catalogRequest<Preview>('skip-conflicts/' + currentPreview.id, 'POST');
        setPreview(filtered);
        if (state) accept({ ...state, previewId: filtered.id });
      } else {
        accept(await catalogRequest<NonNullable<typeof state>>('preview?from=' + source, 'POST'));
      }
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not check the catalog. Please try again.');
    } finally { setBusy(''); void refresh(); }
  }

  return <AdminPage title="Manage Teacher and Course Catalog" icon="catalog"
    description="Select a Moodle source, review the changes, and apply the update to the catalog.">
    <div className="admin-panel admin-source">
      <div className="section-search"><label htmlFor="catalog-source">Fall 2026 catalog source</label>
        <select id="catalog-source" disabled={!!busy || running} value={source}
          onChange={e => { setSelectedSource(e.target.value as Source); setError(''); }}>
          <option value="LIVE">Public SDU Moodle · live</option>
          <option value="CACHE">Saved Moodle snapshot · offline</option>
        </select>
      </div>
      <button className="account-button admin-primary" disabled={!!busy || running} onClick={() => void run('check')}>Check for updates</button>
    </div>
    {busy && <p className="admin-notice" role="status">{busy}</p>}
    {running && <p className="admin-notice" role="status">The catalog check is running. You can leave this page and come back for the result.</p>}
    {state?.status === 'FAILED' && <p className="admin-notice" data-tone="error" role="alert">{state.message}</p>}
    {state?.status === 'READY' && !previewId && <p className="admin-notice">Another admin started the latest check and can apply its preview.</p>}
    {error && <p className="admin-notice" data-tone="error" role="alert">{error}</p>}
    {currentPreview && <CatalogResult preview={currentPreview} applied={applied} busy={!!busy}
      onApply={() => void run('apply')} onSkip={() => void run('skip')} />}
    <section className="admin-panel admin-catalog-history">
      <h2>Catalog history</h2>
      {historyError ? <p role="alert">{historyError}</p> : history?.length ? <ul>{history.map(entry => <li key={entry.id}>
        <strong>{entry.status === 'APPLIED' ? 'Applied' : entry.status === 'SUPERSEDED' ? 'Superseded' : 'Failed'}</strong>
        {' · '}{entry.source === 'LIVE' ? 'Live Moodle' : 'Saved snapshot'}
        {' · '}<time dateTime={entry.finishedAt}>{new Date(entry.finishedAt).toLocaleString()}</time>
        {entry.summary && <p>{entry.status === 'APPLIED' ? 'Added' : 'Proposed'} {entry.summary.teachersCreated} teachers · {entry.summary.coursesCreated} courses · {entry.summary.offeringsCreated} offerings</p>}
        {entry.message && <p>{entry.message}</p>}
      </li>)}</ul> : <p>{history ? 'No past checks yet.' : 'Loading history…'}</p>}
    </section>
  </AdminPage>;
}
