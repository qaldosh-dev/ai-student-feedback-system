import { useEffect, useState } from 'react';
import { CatalogFilterBar, CatalogSearchField } from '../components/CatalogFilterBar';
import LoadingState from '../components/LoadingState';

type Row = { teacherId: number; teacherName: string; courseCode: string; courseName: string };
type Props = {
  courses: boolean; teacher: string; course: string;
  onTeacher: (value: string) => void; onCourse: (value: string) => void;
};

export function groupTestRows(rows: Row[], courses: boolean, teacher: string, course: string) {
  const groups = new Map<string | number, { title: string; links: string[] }>();
  const person = teacher.trim().toLowerCase();
  const subject = course.trim().toLowerCase();
  for (const row of rows) {
    const label = row.courseCode + ' — ' + row.courseName;
    if (!row.teacherName.toLowerCase().includes(person) || !label.toLowerCase().includes(subject)) continue;
    const key = courses ? row.courseCode : row.teacherId;
    const group = groups.get(key) ?? { title: courses ? label : row.teacherName, links: [] };
    group.links.push(courses ? row.teacherName : label);
    groups.set(key, group);
  }
  return [...groups].sort((a, b) => a[1].title.localeCompare(b[1].title));
}

export default function TestSemesterCatalog({ courses, teacher, course, onTeacher, onCourse }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(24);
  useEffect(() => {
    let request: AbortController | undefined;
    async function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch('/api/catalog/test-semester', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const items = await response.json();
        if (!controller.signal.aborted) { setRows(items); setFailed(false); }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    window.addEventListener('focus', load);
    return () => {
      window.removeEventListener('focus', load);
      request?.abort();
    };
  }, []);
  useEffect(() => setLimit(24), [courses, teacher, course]);
  if (failed) return <p className="state-message" role="alert">Test semester unavailable. <a href="/">Return to the current catalog</a></p>;
  if (!rows) return <LoadingState label="Loading test semester…" />;
  const groups = groupTestRows(rows, courses, teacher, course);
  return <section className="catalog-section test-catalog" id={courses ? 'courses' : 'teachers'}>
    <div className="section-heading">
      <div><h2>{courses ? 'Courses' : 'Teachers'} · Test semester</h2>
        <p>Read-only demonstration using Fall 2026 Moodle data. Select a real term to see ratings and reviews.</p>
      </div>
      <span className="count" role="status">{groups.length} {courses ? 'courses' : 'teachers'}</span>
    </div>
    <CatalogFilterBar>
      <CatalogSearchField id="test-teacher" label="Search teachers" placeholder="Teacher name" value={teacher} onChange={onTeacher} />
      <CatalogSearchField id="test-course" label="Search courses" placeholder="Course code or name" value={course} onChange={onCourse} filter />
    </CatalogFilterBar>
    {!groups.length && <p className="state-message">No matches. Try a different name or course code.</p>}
    <ul className="card-grid course-grid">
      {groups.slice(0, limit).map(([key, group]) => <li className="course-card" key={key}>
        <div className="catalog-card-main">
          <h3>{group.title}</h3>
          <details><summary>{courses ? 'Teachers' : 'Courses'} ({group.links.length})</summary>
            {group.links.map((item, index) => <p key={index}>{item}</p>)}
          </details>
        </div>
      </li>)}
    </ul>
    {limit < groups.length && <div className="catalog-progress"><button className="account-button"
      onClick={() => setLimit(limit + 24)}>Show more {courses ? 'courses' : 'teachers'}</button></div>}
  </section>;
}
