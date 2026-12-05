import LoadingState from './LoadingState';
import { useEffect, useState } from 'react';
import { getOverallRating } from '../api/overallRating';
import type { OverallRating } from '../api/overallRating';

export default function OverallRatingStats({ teacherId }: { teacherId: number }) {
  const [data, setData] = useState<OverallRating | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setData(null); setError('');
    getOverallRating(String(teacherId), controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load overall rating. Please try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [teacherId, attempt]);
  return <section className="state-message teacher-profile-rating" aria-labelledby="overall-rating-title">
    <h2 id="overall-rating-title">Overall Rating</h2>
    <OverallRatingContent data={data} loading={loading} error={error}
      onRetry={() => { setLoading(true); setData(null); setAttempt(value => value + 1); }} />
  </section>;
}

export function OverallRatingContent({ data, loading, error, onRetry }: {
  data: OverallRating | null; loading: boolean; error: string; onRetry: () => void;
}) {
  if (loading) return <LoadingState label="Loading overall rating…" />;
  if (error) return <div className="state-message error-message" role="alert"><p>{error}</p><button type="button" onClick={onRetry}>Retry</button></div>;
  if (!data) return <p className="state-message">Teacher not found.</p>;
  if (data.publishedReviewCount === 0 || data.averageRating === null)
    return <p className="profile-rating-empty">No published reviews yet</p>;
  const score = data.averageRating.toFixed(1);
  const rounded = Number(score);
  const tone = rounded >= 4.5 ? 'high' : rounded >= 3.5 ? 'mid' : 'low';
  return <div className={`profile-rating-summary is-${tone}`}>
    <div className="profile-rating-value">
      <p><strong>{score}</strong> / 5</p>
      <span className="profile-rating-stars" aria-hidden="true">
        <span>★★★★★</span>
        <span className="profile-rating-star-fill" style={{ width: `${rounded * 20}%` }}>★★★★★</span>
      </span>
    </div>
    <p>Based on {data.publishedReviewCount} published {data.publishedReviewCount === 1 ? 'review' : 'reviews'}</p>
    <p>Across all courses and academic terms.</p>
    <h3>Rating distribution</h3>
    <ul className="profile-rating-distribution">
      {[5, 4, 3, 2, 1].map(rating => {
        const count = data.ratingDistribution[String(rating)];
        return <li key={rating}>
          <span>{rating}★</span>
          <span className="profile-rating-track" aria-hidden="true">
            <span style={{ width: `${count / data.publishedReviewCount * 100}%` }} />
          </span>
          <span>{count}</span>
        </li>;
      })}
    </ul>
  </div>;
}
