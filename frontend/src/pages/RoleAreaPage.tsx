import LoadingState from '../components/LoadingState';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { csrfHeaders, type CurrentUser, type UserRole } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import StudentDashboard from '../components/StudentDashboard';

interface AreaHome {
  area: UserRole;
  email: string;
  roles: UserRole[];
  linkedTeacher: CurrentUser['linkedTeacher'];
}

export default function RoleAreaPage({ role }: { role: UserRole }) {
  const { currentUser, expireSession } = useAuth();
  const [home, setHome] = useState<AreaHome | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setHome(null);
    setError('');
    async function load() {
      try {
        const response = await fetch(`/api/${role.toLowerCase()}/home`, {
          credentials: 'same-origin',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) { expireSession(); return; }
        if (response.status === 403) throw new Error('You do not have access to this area.');
        if (!response.ok) throw new Error('Could not load this area. Please try again.');
        const data: AreaHome = await response.json();
        if (!controller.signal.aborted) setHome(data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load this area.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [role, currentUser?.id, expireSession, attempt]);

  const title = `${role.charAt(0)}${role.slice(1).toLowerCase()} Area`;
  return (
    <main id="main" className={`container role-area${role === 'ADMIN' ? ' admin-overview' : ''}`}>
      <h1>{title}</h1>
      {loading ? <LoadingState label="Loading your area…" /> : error ? (
        <div className="state-message error-message" role="alert">
          <p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>Retry</button>
        </div>
      ) : home && (
        role === 'STUDENT' ? <StudentDashboard key={currentUser?.id} onSessionExpired={expireSession} />
        : role === 'TEACHER' ? <TeacherHome linkedTeacher={home.linkedTeacher} administrator={home.roles.includes('ADMIN')} />
        : <AdminHome />
      )}
    </main>
  );
}

function TeacherHome({ linkedTeacher, administrator }: { linkedTeacher: CurrentUser['linkedTeacher']; administrator: boolean }) {
  if (!linkedTeacher) return <div className="state-message">
    <p>Your account needs a linked teacher profile to view course feedback.</p>
    {!administrator && <Link to="/account-setup">Open Account setup</Link>}
  </div>;
  return <>
    <section className="workspace-hero workspace-hero-wide">
      <div className="workspace-hero-copy">
        <p className="workspace-hero-context">{linkedTeacher.name}</p>
        <h2>Understand your course feedback.</h2>
        <p>Explore published feedback by course and academic term.</p>
        <Link className="workspace-upload" to="/teacher/analytics">Teacher Analytics <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="workspace-hero-emblem workspace-icon icon-analytics" aria-hidden="true" />
    </section>
    <nav className="workspace-actions workspace-actions-compact" aria-label="Teacher actions">
      <WorkspaceAction to="/teacher/feedback" title="Course Feedback" description="Read published student feedback." icon="reviews" />
      {linkedTeacher.id > 0 && <MyProfileLink linkedTeacher={linkedTeacher} />}
    </nav>
  </>;
}

function DemoTeacherAccess() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [login, setLogin] = useState<{email: string; password: string} | null>(null);
  async function create(reset = false) {
    setMessage("");
    setBusy(true);
    try {
      const response = await fetch(reset ? '/api/admin/demo-teacher/reset' : '/api/admin/demo-teacher', { method: 'POST', headers: await csrfHeaders() });
      if (response.status === 409) setMessage(reset ? 'No isolated demo account found.' : 'The demo teacher already exists. Use Reset demo password if needed.');
      else if (response.ok) setLogin(await response.json());
      else setMessage('Could not create the demo account. Check your admin session.');
    } catch { setMessage('Could not connect to the server.'); }
    finally { setBusy(false); }
  }
  return <details className="admin-panel">
    <summary>Teacher demo access</summary>
    <p>Two courses and 20 sample reviews for Teacher Analytics. The password appears once.</p>
    {login ? <p role="status">{login.email} · <code>{login.password}</code></p> :
      <button className="account-button" disabled={busy} onClick={() => void create()}>Create demo teacher</button>}
    {!login && <button className="account-button" disabled={busy} onClick={() => {
      if (window.confirm('Replace the password for lyazzat@feedback.test? The previous password will stop working.')) void create(true);
    }}>Reset demo password</button>}
    {message && <p role="status">{message}</p>}
  </details>;
}

function AdminHome() {
  return <>
    <section className="workspace-hero workspace-hero-wide">
      <div className="workspace-hero-copy">
        <h2>Manage the SDU feedback workspace.</h2>
        <p>Update the Moodle catalog and handle requests that need an administrator’s decision.</p>
        <Link className="workspace-upload" to="/admin/catalog">Manage Teacher and Course Catalog <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="workspace-hero-emblem workspace-icon icon-catalog" aria-hidden="true" />
    </section>
    <nav className="workspace-actions" aria-label="Admin actions">
      <WorkspaceAction to="/admin/schedule-verifications" title="Review Pending Schedule Entries" description="Resolve unmatched student schedule entries." icon="schedule" />
      <WorkspaceAction to="/admin/flagged-reviews" title="Moderation Queue" description="Review flagged feedback and submissions still awaiting moderation." icon="flag" />
      <WorkspaceAction to="/admin/reviews" title="All Reviews" description="Find reviews and manage their publication status." icon="reviews" />
      <WorkspaceAction to="/admin/teacher-claims" title="Verify Teacher Accounts" description="Review requests to link teacher profiles." icon="verified" />
    </nav>
    <DemoTeacherAccess />
  </>;
}

function WorkspaceAction({ to, title, description, icon }: { to: string; title: string; description: string; icon: string }) {
  return <Link className="area-action-card workspace-card" to={to}>
    <span className={`workspace-icon icon-${icon}`} aria-hidden="true" />
    <span className="workspace-card-arrow" aria-hidden="true">↗</span>
    <h2>{title}</h2><p>{description}</p>
  </Link>;
}

export function MyProfileLink({ linkedTeacher }: { linkedTeacher: CurrentUser['linkedTeacher'] }) {
  // This value comes from authenticated /api/teacher/home, never a URL/query identity.
  return linkedTeacher ? <WorkspaceAction to={`/teachers/${linkedTeacher.id}`} title="My Profile"
    description="See how your profile appears in the public catalog." icon="overview" /> : null;
}
