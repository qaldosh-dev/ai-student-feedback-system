import { AccountSessionExpired, csrfHeaders } from './auth';

export interface PendingTeacherClaim {
  id: number;
  teacherId: number;
  teacherName: string;
  applicantEmail: string;
  requestedAt: string;
}

interface ClaimPage {
  items: PendingTeacherClaim[];
  hasNext: boolean;
}

const path = '/api/admin/teacher-claims';

async function requireSuccess(response: Response) {
  if (response.status === 401) throw new AccountSessionExpired();
  if (response.ok) return;
  const error = response.status < 500 ? await response.json().catch(() => null) : null;
  throw new Error(typeof error?.message === 'string' ? error.message : 'Could not complete the request. Please try again.');
}

export async function pendingTeacherClaims(page: number, signal: AbortSignal): Promise<ClaimPage> {
  const response = await fetch(path + '?page=' + page, {
    credentials: 'same-origin', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  await requireSuccess(response);
  return response.json();
}

export async function decideTeacherClaim(id: number, officialEmail: string | null): Promise<void> {
  const response = await fetch(`${path}/${id}/${officialEmail === null ? 'reject' : 'approve'}`, {
    method: 'POST', credentials: 'same-origin', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: officialEmail === null ? undefined : JSON.stringify({ officialEmail }),
  });
  await requireSuccess(response);
}
