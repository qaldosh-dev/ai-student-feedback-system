import type { CourseSort, TeacherSort } from '../api/catalog';

export type CatalogTab = '#teachers' | '#courses';

export interface BrowseReturn {
  search: string;
  hash: CatalogTab;
  cardId?: number;
  visibleCount?: number;
}

const browseHistory = new Map<string, BrowseReturn>();

export function rememberBrowseReturn(key: string, target: BrowseReturn) {
  browseHistory.delete(key);
  browseHistory.set(key, target);
  if (browseHistory.size > 20) {
    const oldest = browseHistory.keys().next().value;
    if (oldest !== undefined) browseHistory.delete(oldest);
  }
}

export function readBrowseHistory(key: string) {
  return browseHistory.get(key);
}

export function readBrowseReturn(value: unknown): BrowseReturn | undefined {
  if (!value || typeof value !== 'object' || !('hash' in value) || !('search' in value)) return;
  const { hash, search } = value;
  if ((hash === '#teachers' || hash === '#courses') && typeof search === 'string'
      && (search === '' || search.startsWith('?'))) {
    const cardId = 'cardId' in value ? readVisibleCount(value.cardId) : undefined;
    const visibleCount = 'visibleCount' in value ? readVisibleCount(value.visibleCount) : undefined;
    return cardId && visibleCount ? { hash, search, cardId, visibleCount } : { hash, search };
  }
}

export function browseDestination(browseReturn: BrowseReturn | undefined, fallback: CatalogTab = '#teachers') {
  return { pathname: '/', search: browseReturn?.search ?? '', hash: browseReturn?.hash ?? fallback };
}

export function catalogCardId(tab: CatalogTab, id: number) {
  return `catalog-${tab.slice(1)}-${id}`;
}

export function readVisibleCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

const teacherSorts: readonly TeacherSort[] = [
  'NAME_ASC', 'NAME_DESC', 'RATING_DESC', 'RATING_ASC', 'REVIEW_COUNT_DESC', 'HAS_FEEDBACK_FIRST',
];

export function readTeacherSort(value: string | null): TeacherSort {
  return teacherSorts.find(sort => sort === value) ?? 'NAME_ASC';
}

export function readCourseSort(value: string | null): CourseSort {
  return value === 'REVIEW_COUNT_DESC' || value === 'RECENTLY_REVIEWED' ? value : 'DEFAULT';
}
