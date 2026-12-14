import { useEffect, useState } from 'react';
import { AccountSessionExpired } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import AdminPage from '../components/AdminPage';
import { catalogRequest, useCatalogStatus } from '../components/AdminCatalogStatus';
import type { Source } from '../components/AdminCatalogStatus';
import type { CatalogTerm } from '../api/catalog';
import type { FormEvent } from 'react';

const DEMO_TERM = 'Test semester';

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
  skippedReasons?: string[];
}

interface HistoryEntry {
  id: string; source: Source; status: 'RUNNING' | 'READY' | 'APPLIED' | 'SUPERSEDED' | 'FAILED' | 'SAVED';
  startedAt: string; finishedAt: string | null; summary: CatalogSummary | null; message: string | null;
  academicTerm: string;
}

interface HistoryPage { entries: HistoryEntry[]; hasNext: boolean }
interface HistoryDetail { entry: HistoryEntry; preview: Preview | null; originalPreview: Preview | null }

function Additions({ title, items }: { title: string; items: string[] }) {
  return items.length > 0
    ? <details><summary>{title} ({items.length})</summary><ul>{items.map(item => <li key={item}>{item}</li>)}</ul></details>
    : null;
}

export function CatalogResult({ preview, applied, busy = false, onApply, onSkip, allowEmptyApply = false, readOnly = false }: {
  preview: Preview; applied: boolean; busy?: boolean; onApply?: () => void; onSkip?: () => void; readOnly?: boolean;
  allowEmptyApply?: boolean;
}) {
  const { changes } = preview;
  const { teachers, courses, offerings, nameChanges, summary } = changes;
  const hasChanges = teachers.length + courses.length + offerings.length + nameChanges.length > 0;
  return <section className="admin-panel admin-catalog-results">
    <div className="admin-card-header">
      <h2>{applied ? preview.academicTerm === DEMO_TERM ? 'Test semester published' : 'Catalog updated' : readOnly ? 'Saved preview' : 'Update preview'}</h2>
      <p className="admin-muted">{preview.academicTerm && `${preview.academicTerm} · `}{preview.source === 'CACHE' ? 'Saved snapshot' : 'Live Moodle'}{preview.asOf && ' · ' + new Date(preview.asOf).toLocaleString()}</p>
    </div>
    <p className="admin-muted">{preview.pages} pages · {preview.cards} course cards · {preview.skippedCards} skipped cards · {preview.excludedRelationships} excluded teacher–course relationships</p>
    <Additions title="Skipped Moodle cards" items={preview.skippedReasons ?? []} />
    {preview.skippedCourseCodes.length > 0 && <p><strong>Courses skipped for this update</strong> · {preview.skippedCourseCodes.join(', ')}</p>}
    <h3>{applied ? 'Added' : readOnly ? 'Proposed additions' : 'To add'}</h3>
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
    {summary.conflicts.length > 0 ? <div className="admin-notice" data-tone="warning"><h3>{readOnly ? 'Conflicts in this preview' : 'Conflicts block this update'}</h3>
      <ul>{summary.conflicts.map((conflict, i) => <li key={i}>{conflict}</li>)}</ul>
      {!readOnly && changes.conflictingCourseCodes.length > 0 && <button className="account-button" disabled={busy} onClick={onSkip}>
        Skip conflicting courses and preview again
      </button>}</div>
      : !hasChanges && !allowEmptyApply ? <p role="status">The catalog already matches the eligible source records.</p>
      : !readOnly && !applied && <div><button className="account-button admin-primary" disabled={busy || (preview.academicTerm === DEMO_TERM && !offerings.length)} onClick={onApply}>
        {preview.academicTerm === DEMO_TERM ? 'Apply to test semester' : 'Apply changes'}</button></div>}
  </section>;
}

const historyLabels = {
  RUNNING: 'Checking', READY: 'Preview ready', APPLIED: 'Applied', SUPERSEDED: 'Superseded', FAILED: 'Failed', SAVED: 'Snapshot saved',
};

function CatalogHistory({ revision }: { revision: string }) {
  const { expireSession } = useAuth();
  const [page, setPage] = useState(0);
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<HistoryDetail | null>(null);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    let cancelled = false;
    catalogRequest<HistoryPage>(`history?page=${page}`).then(result => {
      if (!cancelled) { setHistory(result); setError(''); }
    }).catch((failure: unknown) => {
      if (cancelled) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError('Could not load the catalog history.');
    });
    return () => { cancelled = true; };
  }, [page, revision, expireSession]);

  useEffect(() => {
    if (!openId) return;
    let cancelled = false;
    catalogRequest<HistoryDetail>('history/' + openId).then(result => {
      if (!cancelled) { setDetail(result); setDetailError(''); }
    }).catch((failure: unknown) => {
      if (cancelled) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setDetailError('Could not load this catalog check.');
    });
    return () => { cancelled = true; };
  }, [openId, revision, expireSession]);

  function showPage(next: number) {
    setPage(next); setHistory(null); setOpenId(null); setError('');
  }

  return <section className="admin-panel admin-catalog-history">
    <h2>Catalog history</h2>
    {error ? <p role="alert">{error}</p> : history?.entries.length ? <ul>{history.entries.map(entry => <li key={entry.id}>
      <button type="button" className="account-button admin-history-entry" aria-expanded={openId === entry.id}
        onClick={() => { setOpenId(openId === entry.id ? null : entry.id); setDetail(null); setDetailError(''); }}>
        <strong>{entry.academicTerm}</strong> · {historyLabels[entry.status]} · {entry.source === 'CACHE' ? 'Saved snapshot' : 'Live Moodle'}
        {' · '}<time dateTime={entry.startedAt}>{new Date(entry.startedAt).toLocaleString()}</time>
        {entry.summary && <span className="admin-muted">{entry.status === 'APPLIED' ? 'Added' : 'Proposed'}{' '}
          {entry.summary.teachersCreated} teachers · {entry.summary.coursesCreated} courses · {entry.summary.offeringsCreated} offerings</span>}
      </button>
      {openId === entry.id && <div className="admin-history-detail">
        {detailError ? <p role="alert">{detailError}</p> : detail?.entry.id === entry.id ? <>
          {detail.entry.finishedAt && <p>Finished <time dateTime={detail.entry.finishedAt}>{new Date(detail.entry.finishedAt).toLocaleString()}</time></p>}
          {detail.entry.message && <p className="admin-notice" data-tone="error">{detail.entry.message}</p>}
          {detail.preview ? <CatalogResult preview={detail.preview} applied={detail.entry.status === 'APPLIED'} readOnly />
            : detail.entry.status === 'RUNNING' && <p>The check is still running.</p>}
          {detail.originalPreview && <details><summary>Original preview before skipping courses</summary>
            <CatalogResult preview={detail.originalPreview} applied={false} readOnly />
          </details>}
        </> : <p role="status">Loading check details…</p>}
      </div>}
    </li>)}</ul> : <p>{history ? 'No catalog checks yet.' : 'Loading history…'}</p>}
    {(page > 0 || history?.hasNext) && <div className="admin-actions">
      <button className="account-button" disabled={page === 0} onClick={() => showPage(page - 1)}>Newer checks</button>
      <span>Page {page + 1}</span>
      <button className="account-button" disabled={!history?.hasNext} onClick={() => showPage(page + 1)}>Older checks</button>
    </div>}
  </section>;
}

export default function AdminCatalogPage() {
  const { expireSession } = useAuth();
  const { state, refresh, accept } = useCatalogStatus();
  const [terms, setTerms] = useState<CatalogTerm[]>([]);
  const [selectedTerm, setSelectedTerm] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const term = terms.find(item => item.id === (selectedTerm || state?.academicTerm))
    ?? terms.find(item => item.active) ?? terms[0];
  const previewId = state?.previewId;
  const running = state?.status === 'RUNNING';
  const applied = state?.status === 'APPLIED';
  const currentPreview = preview?.id === previewId && state?.academicTerm === term?.id
    && !(applied && term?.id === DEMO_TERM && !term.imported) ? preview : null;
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

  async function resetTest() {
    if (!window.confirm('Remove the test copy and discard its pending preview? Real semesters and check history will be kept.')) return;
    setError(''); setBusy('Resetting the test semester…');
    try {
      await catalogRequest('terms/reset-test', 'POST');
      setPreview(null);
      setTerms(await catalogRequest<CatalogTerm[]>('terms'));
      await refresh();
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not reset the test semester.');
    } finally { setBusy(''); }
  }

  async function changeTerm(path: string, message: string) {
    if (term?.id === DEMO_TERM && path.startsWith('terms/activate')
      && !window.confirm('Show the test semester by default to all visitors? You can switch back or reset it at any time.')) return;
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
    for (const name of ['startYear', 'termNumber']) query.set(name, String(fields.get(name)));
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

  async function run(action: 'check' | 'skip' | 'apply', source: Source = 'LIVE') {
    if (busy || running || !term || (action !== 'check' && !currentPreview)) return;
    setError('');
    const message = {
      apply: 'Applying reviewed changes…',
      skip: 'Recalculating the preview without conflicting courses…',
      check: 'Starting the catalog check…',
    };
    setBusy(source === 'SAVE' ? 'Starting the Moodle snapshot download…' : message[action]);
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
    description="Choose an academic term and check Moodle for catalog updates.">
    <section className="admin-panel">
      <div className="admin-source">
        <div className="section-search"><label htmlFor="catalog-term">Academic term</label>
          <select id="catalog-term" value={term?.id ?? ''} disabled={!term || !!busy || running}
            onChange={event => { setSelectedTerm(event.target.value); setError(''); }}>
            {!term && <option value="">Select a term</option>}
            {terms.map(item => <option key={item.id} value={item.id}>{item.label}{item.active ? ' · Current' : ''}</option>)}
          </select>
        </div>
        {term?.id !== DEMO_TERM && terms.some(item => item.id === DEMO_TERM) &&
          <button className="account-button" disabled={!!busy || running}
            onClick={() => { setSelectedTerm(DEMO_TERM); setError(''); }}>Use test semester</button>}
        {term && !term.active && (term.id !== DEMO_TERM || term.imported) && <button type="button" className="account-button" disabled={!!busy || running}
          onClick={() => void changeTerm('terms/activate?' + new URLSearchParams({ term: term.id }), 'Switching the current term…')}>Make current term</button>}
        <button className="account-button admin-primary" disabled={!term || !!busy || running} onClick={() => void run('check')}>Check for updates</button>
      </div>
      {term?.id === DEMO_TERM && <div className="admin-notice">
        <strong>{term.active ? 'Test semester is current for all visitors' : term.imported ? 'Test semester is available to visitors' : 'Test semester · Ready to import'}</strong>
        <p>Check live Fall 2026 Moodle data, then apply to publish a read-only copy. Each import replaces the entire test copy. Real courses and reviews stay unchanged.</p>
        {term.imported && <div className="admin-actions">
          <a className="account-button" href="/?term=Test+semester#teachers" target="_blank" rel="noopener noreferrer">View test catalog ↗</a>
          <button className="account-button" disabled={!!busy || running} onClick={resetTest}>Reset test semester</button>
        </div>}
      </div>}
      <details><summary>Add academic term</summary>
        <form className="admin-source" onSubmit={addTerm}>
          <label>Academic start year <input type="number" name="startYear" min="2000" max="2099" defaultValue={schoolYear} required /></label>
          <label>Term <select name="termNumber" defaultValue="2"><option value="1">Term 1</option><option value="2">Term 2</option></select></label>
          <button className="account-button" disabled={!!busy || running}>Add term</button>
        </form>
      </details>
      {term?.id === 'Fall 2026' && <details><summary>Offline snapshot</summary>
        <p className="admin-muted">Save a copy of the Fall 2026 Moodle catalog, then check it even when Moodle is offline.</p>
        <div className="admin-actions">
          <button className="account-button" disabled={!!busy || running} onClick={() => void run('check', 'SAVE')}>Save Moodle snapshot</button>
          <button className="account-button" disabled={!!busy || running} onClick={() => void run('check', 'CACHE')}>Check saved snapshot</button>
        </div>
        {state?.status === 'SAVED' && <p role="status">
          <strong>Snapshot saved</strong>{' · '}{state.snapshotPages} pages
          {state.finishedAt && ' · ' + new Date(state.finishedAt).toLocaleString()}. Click Check saved snapshot to preview changes.
        </p>}
      </details>}
    </section>
    {busy && <p className="admin-notice" role="status">{busy}</p>}
    {running && <p className="admin-notice" role="status">
      {state.source === 'SAVE' ? 'Downloading Moodle catalog pages…' : 'The catalog check is running.'}
      {' '}You can leave this page and come back for the result.
    </p>}
    {state?.status === 'FAILED' && state.academicTerm === term?.id && <p className="admin-notice" data-tone="error" role="alert">{state.message}</p>}
    {state?.status === 'READY' && !previewId && <p className="admin-notice">Another admin started the latest check and can apply its preview.</p>}
    {state?.status === 'READY' && previewId && state.academicTerm !== term?.id && <p className="admin-notice">
      The latest preview is for <button className="account-button" onClick={() => setSelectedTerm(state.academicTerm)}>{state.academicTerm}</button>.
    </p>}
    {error && <p className="admin-notice" data-tone="error" role="alert">{error}</p>}
    {currentPreview && <CatalogResult preview={currentPreview} applied={applied} busy={!!busy}
      allowEmptyApply={!term?.imported && currentPreview.changes.summary.offeringsReused > 0}
      onApply={() => void run('apply')} onSkip={() => void run('skip')} />}
    <CatalogHistory revision={`${state?.id ?? ''}:${state?.status ?? ''}:${state?.previewId ?? ''}`} />
  </AdminPage>;
}
