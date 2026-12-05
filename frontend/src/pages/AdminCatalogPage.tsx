import { useState } from 'react';
import { AccountSessionExpired, csrfHeaders } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import AdminPage from '../components/AdminPage';

type Source = 'LIVE' | 'CACHE';
interface Changes {
  summary: { teachersReused: number; coursesReused: number; offeringsReused: number; conflicts: string[] };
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

async function post<T>(path: string): Promise<T> {
  const response = await fetch('/api/admin/catalog/' + path, {
    method: 'POST', credentials: 'same-origin', headers: await csrfHeaders(), signal: AbortSignal.timeout(10 * 60_000),
  });
  if (response.status === 401) throw new AccountSessionExpired();
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(response.status < 500 || response.status === 503
      ? error?.message || 'Could not complete this request. Check for updates again.'
      : 'Could not complete this request. Check for updates again.');
  }
  return response.json();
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
  const [source, setSource] = useState<Source>('LIVE');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState('');
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');

  async function run(action: 'check' | 'skip' | 'apply') {
    if (busy || (action !== 'check' && !preview)) return;
    setError('');
    const message = {
      apply: 'Applying reviewed changes…',
      skip: 'Recalculating the preview without conflicting courses…',
      check: source === 'LIVE' ? 'Reading the public Moodle pages. This can take several minutes…' : 'Reading saved catalog…',
    };
    setBusy(message[action]);
    try {
      if (action === 'apply' && preview) {
        const changes = await post<Changes>('apply/' + preview.id);
        setPreview({ ...preview, changes });
        setApplied(true);
      } else if (action === 'skip' && preview) {
        setPreview(await post<Preview>('skip-conflicts/' + preview.id));
      } else {
        setApplied(false);
        setPreview(null);
        setPreview(await post<Preview>('preview?from=' + source));
      }
    } catch (failure) {
      setPreview(null);
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not check the catalog. Please try again.');
    } finally { setBusy(''); }
  }

  return <AdminPage title="Manage Teacher and Course Catalog" icon="catalog"
    description="Select a Moodle source, review the changes, and apply the update to the catalog.">
    <div className="admin-panel admin-source">
      <div className="section-search"><label htmlFor="catalog-source">Fall 2026 catalog source</label>
        <select id="catalog-source" disabled={!!busy} value={source}
          onChange={e => { setSource(e.target.value as Source); setPreview(null); setError(''); }}>
          <option value="LIVE">Public SDU Moodle · live</option>
          <option value="CACHE">Saved Moodle snapshot · offline</option>
        </select>
      </div>
      <button className="account-button admin-primary" disabled={!!busy} onClick={() => void run('check')}>Check for updates</button>
    </div>
    {busy && <p className="admin-notice" role="status">{busy}</p>}
    {error && <p className="admin-notice" data-tone="error" role="alert">{error}</p>}
    {preview && <CatalogResult preview={preview} applied={applied} busy={!!busy}
      onApply={() => void run('apply')} onSkip={() => void run('skip')} />}
  </AdminPage>;
}
