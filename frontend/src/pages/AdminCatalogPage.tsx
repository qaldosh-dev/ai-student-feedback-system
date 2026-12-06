import { useEffect, useState } from 'react';
import { AccountSessionExpired } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import AdminPage from '../components/AdminPage';
import { catalogRequest, useCatalogStatus } from '../components/AdminCatalogStatus';
import type { Source } from '../components/AdminCatalogStatus';
import type { CatalogTerm } from '../api/catalog';
import type { FormEvent } from 'react';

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
  academicTerm?: string;
}

interface HistoryEntry {
  id: string; source: Source; status: 'APPLIED' | 'SUPERSEDED' | 'FAILED';
  startedAt: string; finishedAt: string; summary: CatalogSummary | null; message: string | null;
  academicTerm: string;
}

function Additions({ title, items }: { title: string; items: string[] }) {
  return items.length > 0
    ? <details><summary>{title} ({items.length})</summary><ul>{items.map(item => <li key={item}>{item}</li>)}</ul></details>
    : null;
}

export function CatalogResult({ preview, applied, busy, onApply, onSkip, allowEmptyApply = false }: {
  preview: Preview; applied: boolean; busy: boolean; onApply: () => void; onSkip: () => void;
  allowEmptyApply?: boolean;
}) {
  const { changes } = preview;
  const { teachers, courses, offerings, nameChanges, summary } = changes;
  const hasChanges = teachers.length + courses.length + offerings.length + nameChanges.length > 0;
  return <section className="admin-panel admin-catalog-results">
    <div className="admin-card-header">
      <h2>{applied ? 'Catalog updated' : 'Update preview'}</h2>
      <p className="admin-muted">{preview.academicTerm && `${preview.academicTerm} · `}{preview.source === 'CACHE' ? 'Saved snapshot' : 'Live Moodle'}{preview.asOf && ' · ' + new Date(preview.asOf).toLocaleString()}</p>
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
      : !hasChanges && !allowEmptyApply ? <p role="status">The catalog already matches the eligible source records.</p>
      : !applied && <div><button className="account-button admin-primary" disabled={busy} onClick={onApply}>Apply changes</button></div>}
  </section>;
}

export default function AdminCatalogPage() {
  const { expireSession } = useAuth();
  const { state, refresh, accept } = useCatalogStatus();
  const [terms, setTerms] = useState<CatalogTerm[]>([]);
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedSource, setSelectedSource] = useState<Source | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const term = terms.find(item => item.id === (selectedTerm || state?.academicTerm))
    ?? terms.find(item => item.active) ?? terms[0];
  const source = term?.id === 'Fall 2026' ? selectedSource ?? state?.source ?? 'LIVE' : 'LIVE';
  const previewId = state?.previewId;
  const running = state?.status === 'RUNNING';
  const applied = state?.status === 'APPLIED';
  const currentPreview = preview?.id === previewId && state?.academicTerm === term?.id ? preview : null;
  const now = new Date();
  const schoolYear = now.getFullYear() - (now.getMonth() < 8 ? 1 : 0);

  useEffect(() => {
    let cancelled = false;
    catalogRequest<CatalogTerm[]>('terms').then(items => { if (!cancelled) setTerms(items); })
      .catch((failure: unknown) => {
        if (cancelled) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError('Could not load academic terms.');
      });
    return () => { cancelled = true; };
  }, [applied, expireSession]);

  async function changeTerm(path: string, message: string) {
    setError(''); setBusy(message);
    try {
      const item = await catalogRequest<CatalogTerm>(path, 'POST');
      setTerms(previous => [item, ...previous.filter(other => other.id !== item.id)
        .map(other => item.active ? { ...other, active: false } : other)]);
      setSelectedTerm(item.id);
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not save the term.');
    } finally { setBusy(''); }
  }

  function addTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const query = new URLSearchParams();
    for (const name of ['startYear', 'termNumber', 'categoryId']) query.set(name, String(fields.get(name)));
    void changeTerm('terms?' + query, 'Adding the academic term…');
  }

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
    if (busy || running || !term || (action !== 'check' && !currentPreview)) return;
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
        accept(await catalogRequest<NonNullable<typeof state>>('preview?' + new URLSearchParams({ from: source, term: term.id }), 'POST'));
      }
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not check the catalog. Please try again.');
    } finally { setBusy(''); void refresh(); }
  }

  return <AdminPage title="Manage Teacher and Course Catalog" icon="catalog"
    description="Select a Moodle source, review the changes, and apply the update to the catalog.">
    <section className="admin-panel">
      <div className="admin-source">
        <div className="section-search"><label htmlFor="catalog-term">Academic term</label>
          <select id="catalog-term" value={term?.id ?? ''} disabled={!term || !!busy || running}
            onChange={event => { setSelectedTerm(event.target.value); setSelectedSource(null); setError(''); }}>
            {!term && <option value="">Select a term</option>}
            {terms.map(item => <option key={item.id} value={item.id}>{item.label}{item.active ? ' · Current' : ''}</option>)}
          </select>
        </div>
        {term?.imported && !term.active && <button type="button" className="account-button" disabled={!!busy || running}
          onClick={() => void changeTerm('terms/activate?' + new URLSearchParams({ term: term.id }), 'Switching the current term…')}>Make current term</button>}
      </div>
      {term && <details key={term.id}>
        <summary>Moodle source · {term.moodleHeading}</summary>
        <form className="admin-source" onSubmit={event => {
          event.preventDefault();
          const categoryId = String(new FormData(event.currentTarget).get('categoryId'));
          void changeTerm('terms/source?' + new URLSearchParams({ term: term.id, categoryId }), 'Saving the Moodle source…');
        }}>
          <label>Moodle category ID <input type="number" name="categoryId" min="1" max="2147483647" key={term.categoryId} defaultValue={term.categoryId} required /></label>
          <button className="account-button" disabled={!!busy || running}>Save source</button>
        </form>
      </details>}
      <details><summary>Add academic term</summary>
        <form className="admin-source" onSubmit={addTerm}>
          <label>Academic start year <input type="number" name="startYear" min="2000" max="2099" defaultValue={schoolYear} required /></label>
          <label>Term <select name="termNumber" defaultValue="2"><option value="1">Term 1</option><option value="2">Term 2</option></select></label>
          <label>Moodle category ID <input type="number" name="categoryId" min="1" max="2147483647" required /></label>
          <button className="account-button" disabled={!!busy || running}>Add term</button>
        </form>
        <p className="admin-muted">Copy the number after categoryid= from the public Moodle term page.</p>
      </details>
    </section>
    <div className="admin-panel admin-source">
      <div className="section-search"><label htmlFor="catalog-source">Catalog source</label>
        <select id="catalog-source" disabled={!!busy || running} value={source}
          onChange={e => { setSelectedSource(e.target.value as Source); setError(''); }}>
          <option value="LIVE">Public SDU Moodle · live</option>
          {term?.id === 'Fall 2026' && <option value="CACHE">Saved Moodle snapshot · offline</option>}
        </select>
      </div>
      <button className="account-button admin-primary" disabled={!term || !!busy || running} onClick={() => void run('check')}>Check for updates</button>
    </div>
    {busy && <p className="admin-notice" role="status">{busy}</p>}
    {running && <p className="admin-notice" role="status">The catalog check is running. You can leave this page and come back for the result.</p>}
    {state?.status === 'FAILED' && <p className="admin-notice" data-tone="error" role="alert">{state.message}</p>}
    {state?.status === 'READY' && !previewId && <p className="admin-notice">Another admin started the latest check and can apply its preview.</p>}
    {state?.status === 'READY' && previewId && state.academicTerm !== term?.id && <p className="admin-notice">
      The latest preview is for <button className="account-button" onClick={() => setSelectedTerm(state.academicTerm)}>{state.academicTerm}</button>.
    </p>}
    {error && <p className="admin-notice" data-tone="error" role="alert">{error}</p>}
    {currentPreview && <CatalogResult preview={currentPreview} applied={applied} busy={!!busy}
      allowEmptyApply={!term?.imported && currentPreview.changes.summary.offeringsReused > 0}
      onApply={() => void run('apply')} onSkip={() => void run('skip')} />}
    <section className="admin-panel admin-catalog-history">
      <h2>Catalog history</h2>
      {historyError ? <p role="alert">{historyError}</p> : history?.length ? <ul>{history.map(entry => <li key={entry.id}>
        <strong>{entry.status === 'APPLIED' ? 'Applied' : entry.status === 'SUPERSEDED' ? 'Superseded' : 'Failed'}</strong>
        {' · '}{entry.source === 'LIVE' ? 'Live Moodle' : 'Saved snapshot'}
        {' · '}{entry.academicTerm}
        {' · '}<time dateTime={entry.finishedAt}>{new Date(entry.finishedAt).toLocaleString()}</time>
        {entry.summary && <p>{entry.status === 'APPLIED' ? 'Added' : 'Proposed'} {entry.summary.teachersCreated} teachers · {entry.summary.coursesCreated} courses · {entry.summary.offeringsCreated} offerings</p>}
        {entry.message && <p>{entry.message}</p>}
      </li>)}</ul> : <p>{history ? 'No past checks yet.' : 'Loading history…'}</p>}
    </section>
  </AdminPage>;
}
