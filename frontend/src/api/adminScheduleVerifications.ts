import { AccountSessionExpired, csrfHeaders } from './auth';
import type { PendingVerificationReason } from './scheduleUploads';

export interface PendingScheduleEntry {
  id: number;
  courseCode: string;
  courseName: string;
  teacherName: string;
  academicTerm: string;
  groupSection: string;
  reason: PendingVerificationReason;
  createdAt: string;
}

export interface OfferingOption {
  id: number;
  teacherId: number;
  department: string | null;
  courseCode: string;
  courseName: string;
  teacherName: string;
  semester: string;
  section: string | null;
  moodleCourseId: number | null;
}

async function request(path: string, options: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch('/api/admin/schedule-verifications' + path, {
    ...options, credentials: 'same-origin',
    signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
  });
  if (response.status === 401) throw new AccountSessionExpired();
  if (!response.ok) {
    const body = response.status < 500 ? await response.json().catch(() => null) : null;
    throw new Error(typeof body?.message === 'string' ? body.message : 'Could not complete the request. Try again.');
  }
  return response;
}

export async function pendingScheduleEntries(page: number, signal: AbortSignal):
Promise<{ items: PendingScheduleEntry[]; hasNext: boolean }> {
  return (await request('?page=' + page, { signal })).json();
}

export async function matchingOfferings(id: number, signal: AbortSignal): Promise<OfferingOption[]> {
  return (await request('/' + id + '/offerings', { signal })).json();
}

export async function decideScheduleEntry(id: number, offeringId: number | null): Promise<void> {
  await request('/' + id + (offeringId === null ? '/reject' : '/approve'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: offeringId === null ? undefined : JSON.stringify({ offeringId }),
  });
}

export async function matchingScheduleEntryIds(id: number): Promise<number[]> {
  return (await request(`/${id}/matching-entries`, {})).json();
}

export async function rejectMatchingScheduleEntries(id: number, entryIds: number[]): Promise<{ rejected: number }> {
  const response = await request(`/${id}/reject-matching`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify({ entryIds }),
  });
  return response.json();
}
