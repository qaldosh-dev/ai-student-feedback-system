import LoadingState from './LoadingState';
import StatusBadge from './StatusBadge';
import { useEffect, useState } from 'react';
import AnalyticsPrivacyNotice from './AnalyticsPrivacyNotice';
import { useAuth } from '../auth/AuthContext';
import { AccountSessionExpired } from '../api/auth';
import { getTeacherSentiment } from '../api/teacherSentiment';
import type { TeacherSentiment } from '../api/teacherSentiment';

export default function SentimentAnalysis({ courseId, term, onPrivacyProtected }: { courseId: number; term: string; onPrivacyProtected?: () => void }) {
  const { expireSession } = useAuth();
  const [data, setData] = useState<TeacherSentiment | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setData(null);
    getTeacherSentiment(courseId, term, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setData(result);
        if (!result.privacyThresholdMet) onPrivacyProtected?.();
      })
      .catch(error => {
        if (!controller.signal.aborted && error instanceof AccountSessionExpired) expireSession();
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [courseId, term, attempt, expireSession, onPrivacyProtected]);
  return <SentimentContent data={data} loading={loading}
    onRetry={() => { setLoading(true); setData(null); setAttempt(value => value + 1); }} />;
}

const labels = { MOSTLY_POSITIVE: 'Mostly Positive', MOSTLY_NEUTRAL: 'Mostly Neutral', MOSTLY_NEGATIVE: 'Mostly Negative', MIXED: 'Mixed' };

export function SentimentContent({ data, loading, onRetry }: {
  data: TeacherSentiment | null; loading: boolean; onRetry: () => void;
}) {
  if (!loading && data?.privacyThresholdMet === false) return <AnalyticsPrivacyNotice />;
  return <section className="teacher-analytics-section" aria-labelledby="sentiment-heading">
    <h2 id="sentiment-heading">Sentiment Analysis</h2>
    {loading ? <LoadingState label="Analyzing published feedback…" cards={1} />
      : data?.status === 'AVAILABLE' && data.analysisAvailable && data.overallSentiment ? <>
        <div className="analytics-sentiment-meta">
          <strong>{labels[data.overallSentiment]}</strong>
          <span>Based on {data.analyzedReviewCount} published reviews</span>
        </div>
        <ul className="analytics-sentiment-bars">
          {[
            { label: 'Positive', tone: 'positive', percent: data.positivePercentage },
            { label: 'Neutral', tone: 'neutral', percent: data.neutralPercentage },
            { label: 'Negative', tone: 'negative', percent: data.negativePercentage },
          ].map(({ label, tone, percent }) => <li key={tone} data-tone={tone}>
            <div><span>{label}</span><strong>{percent}%</strong></div>
            <span className="analytics-sentiment-track" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
          </li>)}
        </ul>
      </> : <div className="analytics-section-status" role="status">
        {data?.status === 'UNAVAILABLE' && <StatusBadge status={data.status} />}
        <p>Sentiment analysis is temporarily unavailable.</p>
        <button type="button" onClick={onRetry}>Retry</button>
      </div>}
  </section>;
}

