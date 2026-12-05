import { AccountSessionExpired } from './auth';
import type { ReviewStatusResponse } from './reviews';

type Reason = ReviewStatusResponse['moderationReasons'][number];
export type ReviewStatus = ReviewStatusResponse['status'];
export type ReviewDecision = Exclude<ReviewStatus, 'SUBMITTED'>;
export type ReviewFilters = { status: ReviewStatus | ''; course: string; teacher: string };

export interface FlaggedReview {
  id: number;
  revision: string;
  courseCode: string;
  courseName: string;
  teacherName: string;
  academicTerm: string;
  rating: number;
  text: string;
  submittedAt: string;
  flags: Reason[];
  status: ReviewStatus;
}

export interface FlaggedReviewPage {
  items: FlaggedReview[];
  hasNext: boolean;
  rejectionReasons: Reason[];
}

const path = '/api/admin/reviews';

async function requireSuccess(response: Response) {
  if (response.status === 401) throw new AccountSessionExpired();
  if (response.ok) return;
  const error = response.status < 500 ? await response.json().catch(() => null) : null;
  throw new Error(typeof error?.message === 'string' ? error.message : 'Could not complete the request. Refresh the list and try again.');
}

export async function adminReviews(page: number, filters: ReviewFilters | null, signal: AbortSignal): Promise<FlaggedReviewPage> {
  const params = new URLSearchParams({ page: String(page) });
  if (filters) {
    for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
  }
  const response = await fetch(`${filters ? path : '/api/admin/flagged-reviews'}?${params}`, {
    credentials: 'same-origin', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  await requireSuccess(response);
  return response.json();
}

export async function decideAdminReview(review: Pick<FlaggedReview, 'id' | 'revision'>, outcome: ReviewDecision,
  category: string | null, sessionHeaders: Record<string, string> | undefined): Promise<void> {
  if (!sessionHeaders?.['X-CSRF-TOKEN']) throw new AccountSessionExpired();
  const response = await fetch(`${path}/${review.id}/decision`, {
    method: 'POST', credentials: 'same-origin', signal: AbortSignal.timeout(15_000),
    headers: { 'Content-Type': 'application/json', ...sessionHeaders },
    body: JSON.stringify({ revision: review.revision, outcome, category }),
  });
  await requireSuccess(response);
}
