import type { ReviewStatusResponse } from '../api/reviews';

type ModerationStatusProps = Pick<ReviewStatusResponse, 'status' | 'moderationReasons'>;

export function ReviewModerationMessage({ status, moderationReasons }: ModerationStatusProps) {
  const selfReview = moderationReasons.find(reason => reason.category === 'SELF_REVIEW');
  if (status === 'REJECTED' && selfReview) {
    return <p><strong>Conflict of interest.</strong> {selfReview.message} This feedback is excluded from public ratings and teacher analytics.</p>;
  }
  return <>
    {status === 'SUBMITTED' && <p>Your feedback was saved and is awaiting moderation.</p>}
    {status === 'PUBLISHED' && <p>Your feedback passed moderation and is now published.</p>}
    {status === 'REJECTED' && <>
      <p>An administrator rejected this feedback.</p>
      <ul>{moderationReasons.map(reason => <li key={reason.category}>{reason.message}</li>)}</ul>
    </>}
    {status === 'NEEDS_CORRECTION' && <>
      <p>Your feedback needs correction before publication.</p>
      <ul>{moderationReasons.map(reason => <li key={reason.category}>{reason.message}</li>)}</ul>
    </>}
    <ManualReviewNotice status={status} />
  </>;
}

export function ManualReviewNotice({ status }: Pick<ModerationStatusProps, 'status'>) {
  if (status !== 'SUBMITTED' && status !== 'NEEDS_CORRECTION') return null;
  return <p className="manual-review-notice">An administrator can also review your feedback manually.</p>;
}
