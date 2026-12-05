import type { RelationshipContext } from '../pages/relationshipHighlights';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { reviewTargetQuery } from '../pages/reviewTargetQuery';
import { reviewAction } from '../pages/reviewAction';

export function RelationshipReviewLink({ row }: { row: RelationshipContext }) {
  const { courseCode, teacherName, groupSections } = row.target;
  const action = row.review ? reviewAction(row.review) : { label: 'Leave Review', href: `/student/reviews/new?${reviewTargetQuery(row.target)}` };
  const context = [row.term, ...groupSections].join(', ');
  return <Link className="leave-review-link review-action-primary" to={action.href}
    aria-label={`${action.label} for ${courseCode} with ${teacherName}, ${context}`}>
    {action.label}
  </Link>;
}

export default function VerifiedRelationships({ relationships = [], showActions = true, title }:
  { relationships?: RelationshipContext[]; showActions?: boolean; title: string }) {
  if (!relationships.length) return null;
  return <div className="verified-relationships">
    <strong className="verified-relationship-badge">
      <span aria-hidden="true">✓</span>
      Verified with your schedule
    </strong>
    {relationships.length > 2
      ? <ReviewOptions relationships={relationships} title={title} />
      : <ul className={relationships.length === 2 ? 'relationship-pair' : undefined}>
        <RelationshipRows relationships={relationships} showActions={showActions} />
      </ul>}
  </div>;
}

function RelationshipRows({ relationships, showActions, inDialog = false }:
  { relationships: RelationshipContext[]; showActions: boolean; inDialog?: boolean }) {
  return relationships.map(row => <li key={row.key}>
    <div>
      <strong>{row.label}</strong>
      <span>{row.term}</span>
      {inDialog && row.target.groupSections.length > 0 && <span>Group / Section: {row.target.groupSections.join(', ')}</span>}
    </div>
    {showActions && <RelationshipReviewLink row={row} />}
  </li>);
}

function ReviewOptions({ relationships, title }: { relationships: RelationshipContext[]; title: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  return <>
    <button type="button" className="student-link-button review-options-trigger" aria-haspopup="dialog"
      onClick={() => setOpen(true)}>Review options ({relationships.length})</button>
    {open && <dialog ref={dialog} className="review-options-dialog" aria-labelledby={heading}
      onClose={() => setOpen(false)} onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
      <div className="review-options-content">
        <header>
          <div><h2 id={heading}>Review options</h2><p>{title}</p></div>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <ul><RelationshipRows relationships={relationships} showActions inDialog /></ul>
      </div>
    </dialog>}
  </>;
}
