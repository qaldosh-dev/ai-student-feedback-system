import { useToast } from './ToastProvider';
import { useEffect, useRef, useState } from 'react';
import { AccountSessionExpired } from '../api/auth';
import { correctReview, ReviewChangeCooldown } from '../api/reviews';
import { FEEDBACK_MAX_LENGTH } from '../pages/reviewDraft';
import { completeDraft, feedbackTextChanged } from '../pages/reviewSubmission';
import RatingInput from './RatingInput';
import { useReviewChangeAvailability } from './useReviewChangeAvailability';

export default function ReviewCorrectionEditor({ reviewId, initialRating, initialText, onSaved, onSessionExpired, attemptsRemaining, availableAt }: {
  reviewId: number; initialRating: number; initialText: string; onSaved: () => void; onSessionExpired?: () => void;
  attemptsRemaining?: number; availableAt?: string | null;
}) {
  const notify = useToast();
  const { seconds, deadline, updateDeadline } = useReviewChangeAvailability(availableAt);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(initialText);
  const [rating, setRating] = useState(initialRating);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const changed = feedbackTextChanged(text, initialText);
  const attempts = deadline > 0 && seconds === 0 ? 3 : attemptsRemaining;
  const limitMessage = seconds > 0
    ? `Correction limit reached. You can try again on ${new Date(deadline).toLocaleString()}.`
    : attempts === undefined ? null : `${attempts} correction ${attempts === 1 ? 'attempt' : 'attempts'} left.`;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function submit() {
    if (inFlight.current || seconds > 0 || !changed || !completeDraft({ rating, text })) return;
    inFlight.current = true; setPending(true); setError('');
    try {
      await correctReview(reviewId, rating, text);
      if (mounted.current) { notify('correctionSubmitted'); onSaved(); } // Reload server status; never guess the new moderation outcome.
    } catch (failure) {
      if (!mounted.current) return;
      notify('reviewError');
      if (failure instanceof AccountSessionExpired) onSessionExpired?.();
      else if (failure instanceof ReviewChangeCooldown) updateDeadline(failure.availableAt);
      else setError(failure instanceof Error && failure.name !== 'TypeError' && failure.name !== 'TimeoutError'
        ? failure.message : 'Correction could not be confirmed. Refresh the status before trying again.');
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return <>
    {limitMessage && <p>{limitMessage}</p>}
    {editing ? <ReviewCorrectionForm rating={rating} text={text} changed={changed} locked={seconds > 0} pending={pending}
      onRatingChange={setRating} onTextChange={setText} onSubmit={submit} />
      : <button type="button" className="account-button review-detail-primary" onClick={() => setEditing(true)}>Fix Feedback</button>}
    {error && <div role="alert"><p>{error}</p><button type="button" disabled={pending} onClick={onSaved}>Refresh status</button></div>}
  </>;
}

export function ReviewCorrectionForm({ rating, text, pending, changed, locked = false, onRatingChange, onTextChange, onSubmit }: {
  rating: number; text: string; pending: boolean; onRatingChange: (rating: number) => void;
  onTextChange: (text: string) => void; onSubmit: () => void;
  changed: boolean; locked?: boolean;
}) {
  const canSubmit = !pending && changed && !locked && completeDraft({ rating, text });
  return <form onSubmit={event => { event.preventDefault(); if (canSubmit) onSubmit(); }}>
    <fieldset disabled={pending} className="review-draft-fields">
      <RatingInput value={rating} onChange={onRatingChange} />
      <div className="feedback-input">
        <label htmlFor="corrected-feedback">Your feedback</label>
        <textarea id="corrected-feedback" rows={5} maxLength={FEEDBACK_MAX_LENGTH} value={text}
          aria-describedby="correction-count correction-hint" onChange={event => onTextChange(event.target.value)} />
        <p id="correction-count">{text.length} / {FEEDBACK_MAX_LENGTH}</p>
        <p id="correction-hint">You can change the rating and feedback. The corrected review goes through moderation again.</p>
      </div>
      {!changed && <p>Change the feedback text before submitting a correction.</p>}
      <button type="submit" className="account-button" disabled={!canSubmit}>
        {pending ? 'Submitting…' : 'Submit Corrected Feedback'}
      </button>
    </fieldset>
  </form>;
}
