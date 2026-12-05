import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { decideTeacherClaim, pendingTeacherClaims } from '../api/adminTeacherClaims';
import type { PendingTeacherClaim } from '../api/adminTeacherClaims';
import { useAuth } from '../auth/AuthContext';
import LoadingState from '../components/LoadingState';
import AdminPage, { AdminEmpty } from '../components/AdminPage';
import StatusBadge from '../components/StatusBadge';

export default function AdminTeacherClaimsPage() {
  const { expireSession } = useAuth();
  const [items, setItems] = useState<PendingTeacherClaim[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<PendingTeacherClaim | null>(null);
  const [officialEmail, setOfficialEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setItems([]);
    setSelected(null);
    setError('');
    pendingTeacherClaims(page, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.items.length === 0 && page > 0) { setPage(page - 1); return; }
        setItems(result.items);
        setHasNext(result.hasNext);
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError(failure instanceof Error ? failure.message : 'Could not load requests.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, page, expireSession]);

  function select(claim: PendingTeacherClaim) {
    setSelected(claim);
    setOfficialEmail('');
    setError('');
    setMessage('');
  }

  async function decide(email: string | null) {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      await decideTeacherClaim(selected.id, email);
      setMessage(email === null ? 'Teacher request rejected.' : 'Teacher request approved.');
      setSelected(null);
      setAttempt(value => value + 1);
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not save the decision.');
    } finally { setBusy(false); }
  }

  return <AdminPage title="Verify Teacher Accounts" icon="verified"
    description="Check each applicant’s official SDU email before linking their teacher profile."
    action={<button className="account-button" type="button" disabled={busy || loading}
      onClick={() => setAttempt(value => value + 1)}>Refresh queue</button>}>
    {message && <p className="admin-notice" data-tone="success" role="status">{message}</p>}
    {error && <p className="admin-notice" data-tone="error" role="alert">{error}</p>}
    {loading && <LoadingState label="Loading teacher requests…" />}
    {!loading && !error && items.length === 0 && <AdminEmpty icon="verified" title="No teacher requests are awaiting review" />}
    {items.map(claim => <article key={claim.id} className="admin-card">
      <header className="admin-card-header">
        <h2><Link to={`/teachers/${claim.teacherId}`}>{claim.teacherName}</Link></h2><StatusBadge status="PENDING" />
      </header>
      <p><strong>Confirmed account email</strong> · {claim.applicantEmail}</p>
      <p className="admin-muted">Requested <time dateTime={claim.requestedAt}>{new Date(claim.requestedAt).toLocaleString()}</time></p>
      {selected?.id === claim.id
        ? <form className="admin-decision" onSubmit={event => { event.preventDefault(); void decide(officialEmail); }}>
          <p className="admin-notice" data-tone="warning">Check the teacher’s official email in the SDU directory or with their department.</p>
          <div className="section-search">
            <label htmlFor="official-teacher-email">Independently verified official email</label>
            <input id="official-teacher-email" type="email" required maxLength={254} value={officialEmail}
              disabled={busy} autoComplete="off" onChange={event => setOfficialEmail(event.target.value)} />
          </div>
          <div className="admin-actions">
            <button className="account-button admin-primary" type="submit" disabled={busy}>Approve</button>
            <button className="account-button admin-danger" type="button" disabled={busy} onClick={() => {
              if (window.confirm(`Reject the request for ${claim.teacherName}?`)) void decide(null);
            }}>Reject</button>
            <button className="account-button" type="button" disabled={busy} onClick={() => { setSelected(null); setError(''); }}>Cancel</button>
          </div>
        </form>
        : <div><button className="account-button admin-primary" type="button" disabled={busy}
          onClick={() => select(claim)}>Review request</button></div>}
    </article>)}
    {(page > 0 || hasNext) && <nav className="admin-actions" aria-label="Teacher requests pages">
      <button className="account-button" disabled={busy || loading || page === 0} onClick={() => setPage(value => value - 1)}>Previous</button>
      <span>Page {page + 1}</span>
      <button className="account-button" disabled={busy || loading || !hasNext} onClick={() => setPage(value => value + 1)}>Next</button>
    </nav>}
  </AdminPage>;
}
