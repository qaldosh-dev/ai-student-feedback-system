import StatusBadge from '../components/StatusBadge';
import EmptyState from '../components/EmptyState';
import LoadingState from '../components/LoadingState';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { getExtractedSchedule, listVerifiedCourses } from '../api/scheduleUploads';
import type { ExtractedSchedule } from '../api/scheduleUploads';
import { useAuth } from '../auth/AuthContext';
import { summarizeVerification, verificationPresentation } from './verificationPresentation';
import StudentBackLink from '../components/StudentBackLink';

export default function ScheduleDetailsPage() {
  const { uploadId = '' } = useParams();
  const { currentUser } = useAuth();
  return <ScheduleDetails key={`${currentUser?.id}:${uploadId}`} uploadId={uploadId} />;
}

function ScheduleDetails({ uploadId }: { uploadId: string }) {
  const { expireSession } = useAuth();
  const [data, setData] = useState<ExtractedSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const verificationRequest = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [checked, setChecked] = useState(false);

  useEffect(() => () => verificationRequest.current?.abort(), []);

  async function checkCourses() {
    if (verificationRequest.current) return;
    const request = new AbortController();
    verificationRequest.current = request;
    setChecking(true);
    setCheckError('');
    try {
      await listVerifiedCourses(request.signal);
      const result = await getExtractedSchedule(uploadId, request.signal);
      if (!request.signal.aborted) {
        setData(result);
        setChecked(true);
      }
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setCheckError('Could not finish checking courses. Try again.');
    } finally {
      verificationRequest.current = null;
      if (!request.signal.aborted) setChecking(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setData(null);
    if (!/^[1-9]\d*$/.test(uploadId)) {
      setError('Schedule upload not found.'); setLoading(false);
      return () => controller.abort();
    }
    getExtractedSchedule(uploadId, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError(failure instanceof Error ? failure.message : 'Could not load schedule information.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [uploadId, attempt, expireSession]);

  const summary = summarizeVerification(data?.entries ?? []);

  return <main id="main" className="container role-area student-page">
    <StudentBackLink to="/student/schedules">Back to Schedule Uploads</StudentBackLink>
    <h1>Extracted Schedule Information</h1>
    {loading ? <LoadingState label="Loading extracted information…" /> : error ? <div className="state-message error-message" role="alert">
      <p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </div> : data && <>
      <div className="state-message area-details">
        <p><strong>{data.upload.originalFilename}</strong> · Upload #{data.upload.id}</p>
        <p>Uploaded: {new Date(data.upload.uploadedAt).toLocaleString()}</p>
        <p>PDF validation: <StatusBadge status={data.upload.status} /></p>
        {data.upload.academicTerms.map(term => <p key={term}><strong>Academic Term:</strong> {term}</p>)}
        {data.upload.validationMessage && <p>{data.upload.validationMessage}</p>}
      </div>
      {data.entries.length === 0 ? <EmptyState title="No schedule entries could be extracted."
        description={data.upload.validationMessage ?? 'Upload a Detailed Schedule PDF with readable course and teacher details.'}
        action={{ to: '/student/schedules', label: 'Back to Schedule Uploads' }} /> : <>
        <p aria-live="polite">{checked && 'Course check complete. '}{summary.extracted} extracted entries · {summary.verified} verified · {summary.pending} pending
          {summary.rejected > 0 && <> · {summary.rejected} rejected</>}
          {summary.notChecked > 0 && <> · {summary.notChecked} not checked</>}</p>
        {summary.notChecked > 0 && <div className="state-message">
          <p>Your schedule entries are ready to check against the course catalog.</p>
          <button type="button" className="account-button primary" onClick={() => void checkCourses()} disabled={checking}>
            {checking ? 'Checking courses…' : 'Check courses'}
          </button>
          {checkError && <p role="alert">{checkError}</p>}
        </div>}
        {summary.verified > 0 &&
          <Link className="student-link-button" to="/student/verified-courses">View Verified Courses</Link>}
        <ExtractedEntryCards entries={data.entries} />
      </>}
    </>}
  </main>;
}

export function ExtractedEntryCards({ entries }: { entries: ExtractedSchedule['entries'] }) {
  return <ul className="schedule-list">
          {entries.map(entry => {
            const verification = verificationPresentation(entry);
            return <li key={entry.id} className="course-card schedule-card">
            <h2>{entry.courseCode} — {entry.courseName}</h2>
            <p><strong>Teacher:</strong> {entry.teacherName}</p>
            <p><strong>Group / Section:</strong> {entry.groupSection}</p>
            <p><strong>Academic Term:</strong> {entry.academicTerm}</p>
            <p><strong>Verification:</strong> <StatusBadge status={entry.verificationStatus} /></p>
            {verification.reason && <p className="student-pending-reason"><strong>Reason:</strong> {verification.reason}</p>}
          </li>;
          })}
        </ul>;
}
