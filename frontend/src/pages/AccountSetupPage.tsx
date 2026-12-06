import LoadingState from '../components/LoadingState';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { AccountSessionExpired, claimTeacher, getTeacherClaim, selectStudentRole } from '../api/auth';
import type { TeacherClaim } from '../api/auth';
import { getTeachers } from '../api/catalog';
import type { Teacher } from '../api/catalog';
import { useAuth } from '../auth/AuthContext';
import studentIllustration from '../assets/account-setup-student.webp';
import teacherIllustration from '../assets/account-setup-teacher.webp';
import './AccountSetupPage.css';

export default function AccountSetupPage() {
  const { currentUser } = useAuth();
  if (currentUser?.roles.includes('ADMIN')) return <Navigate to="/admin" replace />;
  return <AccountRoleSetup key={currentUser?.id} />;
}

function AccountRoleSetup() {
  const { currentUser, updateCurrentUser, expireSession } = useAuth();
  const teacherSearch = useRef<HTMLInputElement>(null);
  const [choosingTeacher, setChoosingTeacher] = useState(false);
  const [query, setQuery] = useState('');
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [selected, setSelected] = useState<Teacher | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [claim, setClaim] = useState<TeacherClaim | null>(null);
  const [claimLoading, setClaimLoading] = useState(true);
  const [claimError, setClaimError] = useState('');
  const [claimAttempt, setClaimAttempt] = useState(0);
  const student = currentUser?.roles.includes('STUDENT');
  const linkedTeacher = currentUser?.linkedTeacher;
  const teacherAvailable = !claimLoading && !claimError && claim?.status !== 'PENDING' && claim?.status !== 'APPROVED';

  useEffect(() => {
    if (choosingTeacher) teacherSearch.current?.focus();
  }, [choosingTeacher]);

  useEffect(() => {
    if (!currentUser?.id || currentUser.linkedTeacher) return;
    const controller = new AbortController();
    setClaimLoading(true);
    setClaimError('');
    getTeacherClaim(controller.signal)
      .then(result => { if (!controller.signal.aborted) setClaim(result); })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setClaimError('Could not load your teacher request.');
      })
      .finally(() => { if (!controller.signal.aborted) setClaimLoading(false); });
    return () => controller.abort();
  }, [currentUser?.id, currentUser?.linkedTeacher?.id, claimAttempt, expireSession]);

  useEffect(() => {
    if (!choosingTeacher || !query.trim()) { setTeachers([]); setLoading(false); setSearchError(''); return; }
    const controller = new AbortController();
    setLoading(true);
    setSearchError('');
    getTeachers(controller.signal, query, '', 'NAME_ASC', 'all')
      .then(results => { if (!controller.signal.aborted) setTeachers(results); })
      .catch(() => { if (!controller.signal.aborted) setSearchError('Could not load teachers. Please try searching again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, choosingTeacher]);

  async function completeSetup(teacher?: Teacher) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (teacher) {
        setClaim(await claimTeacher(teacher.id));
        setSelected(null);
        setChoosingTeacher(false);
      } else {
        updateCurrentUser(await selectStudentRole());
        setMessage('Student Area is now available.');
      }
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      setError(failure instanceof Error ? failure.message : 'Could not complete account setup. Please try again.');
    } finally { setBusy(false); }
  }

  return <main id="main" className="container role-area account-setup">
    <header className="setup-intro">
      <h1>Complete your account</h1>
      <p>Choose how you use Student Feedback. You can add both roles if both apply to you.</p>
    </header>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="setup-actions">
      <RoleCard role="student" active={student} to={student ? '/student' : undefined}
        action={student ? 'Open Student Area' : 'Add Student Role'}
        onSelect={() => void completeSetup()} disabled={busy} />
      <RoleCard role="teacher" active={Boolean(linkedTeacher)} to={linkedTeacher ? '/teacher' : undefined}
        action={linkedTeacher ? 'Open Teacher Area' : choosingTeacher ? 'Choosing a profile' : 'Find my teacher profile'}
        detail={linkedTeacher?.name} unavailable={!linkedTeacher && !teacherAvailable}
        onSelect={() => setChoosingTeacher(true)} disabled={busy || choosingTeacher} />
    </div>
    {!linkedTeacher && (claimLoading || claimError || claim) && <section className="setup-panel" aria-label="Teacher request">
      {claimLoading && <LoadingState label="Checking teacher request…" />}
      {claimError && <p role="alert">{claimError}</p>}
      {!claimLoading && claim?.status === 'PENDING' &&
        <p role="status">Your request for {claim.teacherName} is awaiting administrator approval.</p>}
      {!claimLoading && claim?.status === 'APPROVED' &&
        <p role="status">Your request for {claim.teacherName} was approved. Sign out and back in to open Teacher Area.</p>}
      {!claimLoading && claim?.status === 'REJECTED' &&
        <p role="status">Your request for {claim.teacherName} was rejected. You can submit a new request.</p>}
      {(claimError || claim?.status === 'PENDING') && <button className="account-button" disabled={claimLoading || busy}
        onClick={() => setClaimAttempt(value => value + 1)}>Refresh request status</button>}
    </section>}
    {choosingTeacher && !linkedTeacher && teacherAvailable && <section className="setup-panel setup-selection" aria-label="Teacher selection">
      <h2>Find your teacher profile</h2>
      <div className="section-search">
        <label htmlFor="claim-teacher-search">Search teacher by name</label>
        <input ref={teacherSearch} id="claim-teacher-search" type="search" value={query} disabled={busy}
          placeholder="Search teacher by name..." onChange={event => { setQuery(event.target.value); setSelected(null); }} />
      </div>
      {loading ? <LoadingState label="Loading teachers…" /> : searchError ? <p role="alert">{searchError}</p>
        : !query.trim() ? <p>Enter your name to search the existing catalog.</p>
        : teachers.length === 0 ? <p>No teachers found.</p>
        : <ul className="teacher-choices">{teachers.map(teacher => <li key={teacher.id}>
          <span>{teacher.name}{teacher.department ? ` · ${teacher.department}` : ''}</span>
          <button className="account-button" disabled={busy} aria-label={`Select ${teacher.name}`}
            onClick={() => { setSelected(teacher); setError(''); }}>Select</button>
        </li>)}</ul>}
      {selected && <div className="claim-confirmation" role="region" aria-label="Confirm teacher profile">
        <p>Request access to this teacher profile: <strong>{selected.name}</strong></p>
        <p>An administrator will verify your email against the official teacher contact.</p>
        <button className="account-button" disabled={busy} onClick={() => completeSetup(selected)}>{busy ? 'Sending…' : 'Send request'}</button>
        <button className="account-button" disabled={busy} onClick={() => setSelected(null)}>Cancel</button>
      </div>}
    </section>}
  </main>;
}

const roleCards = {
  student: {
    title: 'I am a Student',
    description: 'Upload your schedule and leave feedback for the teachers who taught you.',
    image: studentIllustration,
  },
  teacher: {
    title: 'I am a Teacher',
    description: 'Request access to course feedback and analytics for your teaching profile.',
    image: teacherIllustration,
  },
};

function RoleCard({ role, action, active, to, detail, unavailable, disabled, onSelect }: {
  role: keyof typeof roleCards;
  action: string;
  active?: boolean;
  to?: string;
  detail?: string;
  unavailable?: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const { title, description, image } = roleCards[role];
  const content = <>
    <span className="setup-card-art">
      <img src={image} alt="" />
      {active && <span className="setup-card-active">✓ Role added</span>}
    </span>
    <span className="setup-card-body">
      <span className="setup-card-title">{title}</span>
      <span className="setup-card-description" id={`setup-${role}-description`}>{detail ?? description}</span>
      {!unavailable && <span className="setup-card-action">{action}<span aria-hidden="true">→</span></span>}
    </span>
  </>;
  const className = `setup-card setup-card-${role}`;
  const accessibility = { 'aria-label': `${title}. ${action}`, 'aria-describedby': `setup-${role}-description` };
  if (to) return <Link className={className} to={to} {...accessibility}>{content}</Link>;
  if (unavailable) return <div className={className}>{content}</div>;
  return <button className={className} type="button" onClick={onSelect} disabled={disabled} {...accessibility}>{content}</button>;
}
