import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { AccountSessionExpired } from '../api/auth';
import {
  decideScheduleEntry, matchingOfferings, matchingScheduleEntryIds, pendingScheduleEntries,
  rejectMatchingScheduleEntries,
} from '../api/adminScheduleVerifications';
import type { OfferingOption, PendingScheduleEntry } from '../api/adminScheduleVerifications';
import LoadingState from '../components/LoadingState';
import AdminPage, { AdminEmpty } from '../components/AdminPage';
import StatusBadge from '../components/StatusBadge';
import { verificationPresentation } from './verificationPresentation';

function message(failure: unknown) {
  return failure instanceof Error ? failure.message : 'Could not complete the request.';
}

function ReviewEntry({ entry, onDecided }: { entry: PendingScheduleEntry; onDecided: (result: string) => void }) {
  const { expireSession } = useAuth();
  const [options, setOptions] = useState<OfferingOption[] | null>(null);
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const selectedOffering = options?.find(option => String(option.id) === selected);

  useEffect(() => {
    const controller = new AbortController();
    setOptions(null);
    setSelected('');
    setLoadError('');
    matchingOfferings(entry.id, controller.signal)
      .then(result => { if (!controller.signal.aborted) setOptions(result); })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setLoadError(message(failure));
      });
    return () => controller.abort();
  }, [entry.id, expireSession, attempt]);

  async function decide(offeringId: number | null) {
    if (pending) return;
    if (offeringId === null && !window.confirm('Reject this schedule entry? It will remain ineligible for feedback.')) return;
    setError('');
    setPending(true);
    try {
      await decideScheduleEntry(entry.id, offeringId);
      onDecided(offeringId === null ? 'Entry rejected.' : 'Entry approved.');
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(message(failure));
    } finally { setPending(false); }
  }

  async function rejectMatching() {
    if (pending) return;
    setError('');
    setPending(true);
    try {
      const ids = await matchingScheduleEntryIds(entry.id);
      if (ids.length < 2) {
        setError('No other identical pending entries were found. You can reject this entry individually.');
        return;
      }
      if (!window.confirm(`Reject ${ids.length} pending entries with this exact course, teacher, term and group?`)) return;
      const result = await rejectMatchingScheduleEntries(entry.id, ids);
      onDecided(`${result.rejected} matching entries rejected.`);
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(message(failure));
    } finally { setPending(false); }
  }

  return <div className="admin-decision">
    {loadError ? <div role="alert"><p>{loadError}</p>
      <button className="account-button" onClick={() => setAttempt(value => value + 1)}>Retry loading offerings</button>
    </div> : options === null ? <LoadingState label="Loading matching offerings…" /> : options.length === 0
      ? <p>No matching offering in the catalog. <Link to="/admin/catalog">Open catalog management</Link></p>
      : <div className="section-search">
        <label htmlFor={`offering-${entry.id}`}>Matching catalog offering</label>
        <select id={`offering-${entry.id}`} value={selected} disabled={pending} onChange={e => setSelected(e.target.value)}>
          <option value="">Select an offering</option>
          {options.map(o => <option key={o.id} value={o.id}>
            {o.courseCode} · {o.teacherName} (#{o.teacherId}{o.department ? ` · ${o.department}` : ''}) · {o.semester}
            {o.section ? ` · Group ${o.section}` : ''} · {o.moodleCourseId ? `Moodle #${o.moodleCourseId} · ` : ''}Offering #{o.id}
          </option>)}
        </select>
      </div>}
    {selectedOffering && <p className="student-meta">
      {selectedOffering.courseCode} — {selectedOffering.courseName} · {selectedOffering.teacherName} (#{selectedOffering.teacherId})
      {selectedOffering.department && ` · ${selectedOffering.department}`} · {selectedOffering.semester}
      {selectedOffering.section && ` · Group ${selectedOffering.section}`}
      {selectedOffering.moodleCourseId && ` · Moodle #${selectedOffering.moodleCourseId}`} · Offering #{selectedOffering.id}
    </p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="admin-actions">
      <button className="account-button admin-primary" disabled={pending || !selected} onClick={() => void decide(Number(selected))}>Approve selected</button>
      <button className="account-button admin-danger" disabled={pending} onClick={() => void decide(null)}>Reject entry</button>
      <button className="account-button admin-danger" disabled={pending} onClick={() => void rejectMatching()}>Reject matching entries</button>
    </div>
  </div>;
}

export default function AdminScheduleVerificationsPage() {
  const { expireSession } = useAuth();
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [rows, setRows] = useState<PendingScheduleEntry[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setSelected(null);
    pendingScheduleEntries(page, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      if (!response.items.length && page > 0) setPage(page - 1);
      setRows(response.items);
      setHasNext(response.hasNext);
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(message(failure));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, attempt, expireSession]);

  function refresh() { setAttempt(value => value + 1); }

  return <AdminPage title="Review Pending Schedule Entries" icon="schedule"
    description="Resolve schedule entries that could not be matched automatically."
    action={<button className="account-button" disabled={loading} onClick={refresh}>Refresh queue</button>}>
    {result && <p className="admin-notice" data-tone="success" role="status">{result}</p>}
    {loading ? <LoadingState label="Loading pending entries…" /> : error
      ? <p className="admin-notice" data-tone="error" role="alert">{error}</p>
      : rows.length === 0 ? <AdminEmpty icon="schedule" title="No schedule entries are awaiting review">
        Unmatched entries appear after students open Verified Courses.
      </AdminEmpty> : <>
        <ul className="schedule-list">
          {rows.map(entry => <li className="admin-card" key={entry.id}>
            <header className="admin-card-header">
              <h2>{entry.courseCode} — {entry.courseName}</h2><StatusBadge status="PENDING" />
            </header>
            <p className="admin-muted">{entry.teacherName} · {entry.academicTerm} · Group {entry.groupSection}</p>
            <p className="admin-notice" data-tone="warning">{verificationPresentation({ verificationStatus: 'PENDING', verificationReason: entry.reason }).reason}</p>
            <div><button className="account-button" aria-expanded={selected === entry.id}
              onClick={() => setSelected(selected === entry.id ? null : entry.id)}>
              {selected === entry.id ? 'Close entry' : 'Review entry'}
            </button></div>
            {selected === entry.id && <ReviewEntry entry={entry} onDecided={value => { setResult(value); refresh(); }} />}
          </li>)}
        </ul>
        {(page > 0 || hasNext) && <div className="admin-actions">
          <button className="account-button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous page</button>
          <span>Page {page + 1}</span>
          <button className="account-button" disabled={!hasNext} onClick={() => setPage(page + 1)}>Next page</button>
        </div>}
      </>}
  </AdminPage>;
}
