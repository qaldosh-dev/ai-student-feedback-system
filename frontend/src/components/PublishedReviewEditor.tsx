import { useToast } from './ToastProvider';
import { useEffect, useRef, useState } from 'react';
import { AccountSessionExpired } from '../api/auth';
import { ReviewChangeCooldown, updatePublishedReview } from '../api/reviews';
import { FEEDBACK_MAX_LENGTH } from '../pages/reviewDraft';
import type { ReviewDraft } from '../pages/reviewDraft';
import { completeDraft, feedbackTextChanged } from '../pages/reviewSubmission';
import RatingInput from './RatingInput';
import { useReviewChangeAvailability } from './useReviewChangeAvailability';

export default function PublishedReviewEditor({ reviewId, initialRating, initialText, onSaved, onCancel, onSessionExpired, focusFeedback, availableAt, submitted = false }: {
  reviewId: number; initialRating: number; initialText: string; onSaved: () => void; onCancel: () => void; onSessionExpired: () => void;
  focusFeedback?: boolean;
  availableAt?: string | null;
  submitted?: boolean;
}) {
  const notify = useToast();
  const { seconds, updateDeadline } = useReviewChangeAvailability(availableAt);
  const [draft, setDraft] = useState<ReviewDraft>({ rating: initialRating, text: initialText });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const changed = draft.rating !== initialRating || feedbackTextChanged(draft.text, initialText);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function save() {
    if (inFlight.current || seconds > 0 || !changed || !completeDraft(draft) || draft.rating === null) return;
    inFlight.current = true; setPending(true); setError('');
    try {
      if (submitted) await updatePublishedReview(reviewId, draft.rating, draft.text, true);
      else await updatePublishedReview(reviewId, draft.rating, draft.text);
      if (mounted.current) { notify('reviewUpdated'); onSaved(); }
    } catch (failure) {
      if (!mounted.current) return;
      notify('reviewError');
      if (failure instanceof AccountSessionExpired) onSessionExpired();
      else if (failure instanceof ReviewChangeCooldown) updateDeadline(failure.availableAt);
      else setError(failure instanceof Error && failure.name !== 'TypeError' && failure.name !== 'TimeoutError'
        ? failure.message : 'Update could not be confirmed. Refresh your reviews before trying again.');
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return <>
    <PublishedReviewForm reviewId={reviewId} draft={draft} pending={pending} changed={changed} waitSeconds={seconds} onChange={setDraft}
      onSubmit={save} onCancel={onCancel} focusFeedback={focusFeedback} submitted={submitted} />
    {error && <p role="alert">{error}</p>}
  </>;
}

export function PublishedReviewForm({ reviewId, draft, pending, changed, waitSeconds = 0, onChange, onSubmit, onCancel, focusFeedback, submitted = false }: {
  reviewId: number; draft: ReviewDraft; pending: boolean; onChange: (draft: ReviewDraft) => void; onSubmit: () => void; onCancel: () => void;
  focusFeedback?: boolean; changed: boolean; waitSeconds?: number; submitted?: boolean;
}) {
  const inputId = `published-feedback-${reviewId}`;
  const canSave = !pending && changed && waitSeconds === 0 && completeDraft(draft);
  return <form onSubmit={event => { event.preventDefault(); if (canSave) onSubmit(); }}>
    <fieldset disabled={pending} className="review-draft-fields">
      <RatingInput value={draft.rating} onChange={rating => onChange({ ...draft, rating })} />
      <div className="feedback-input">
        <label htmlFor={inputId}>Your feedback</label>
        <textarea id={inputId} rows={5} maxLength={FEEDBACK_MAX_LENGTH} value={draft.text} autoFocus={focusFeedback}
          aria-describedby={`${inputId}-count`} onChange={event => onChange({ ...draft, text: event.target.value })} />
        <p id={`${inputId}-count`}>{draft.text.length} / {FEEDBACK_MAX_LENGTH}</p>
        <p>{submitted ? 'Save changes before moderation finishes. Use Retry Moderation to check the updated feedback.'
          : 'Your course, teacher and term stay the same. Updated feedback goes through moderation again.'}</p>
      </div>
      {waitSeconds > 0 ? <p>Try saving again in {waitSeconds} {waitSeconds === 1 ? 'second' : 'seconds'}.</p>
        : !changed && <p>Change the rating or feedback text to save.</p>}
      <div className="student-card-actions">
        <button type="submit" className="account-button" disabled={!canSave}>{pending ? 'Saving…' : 'Save Changes'}</button>
        <button type="button" disabled={pending} onClick={onCancel}>Cancel</button>
      </div>
    </fieldset>
  </form>;
}
