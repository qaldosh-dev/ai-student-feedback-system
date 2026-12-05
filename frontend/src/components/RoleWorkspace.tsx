import { Link, Outlet, useLocation } from 'react-router';
import type { UserRole } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { AdminCatalogStatus } from './AdminCatalogStatus';

const workspaces = {
  STUDENT: {
    title: 'Student',
    path: '/student',
    sections: [
      { path: '/student/schedules', label: 'Schedules', mark: 'schedule', nested: true },
      { path: '/student/verified-courses', label: 'Verified Courses', mark: 'verified' },
      { path: '/student/reviews/new', label: 'Write a Review', mark: 'write' },
      { path: '/student/reviews', label: 'My Reviews', mark: 'reviews', nested: true, except: '/student/reviews/new' },
    ],
  },
  TEACHER: {
    title: 'Teacher',
    path: '/teacher',
    sections: [
      { path: '/teacher/feedback', label: 'Course Feedback', mark: 'reviews' },
      { path: '/teacher/analytics', label: 'Teacher Analytics', mark: 'analytics' },
    ],
  },
  ADMIN: {
    title: 'Admin',
    path: '/admin',
    sections: [
      { path: '/admin/catalog', label: 'Catalog', mark: 'catalog' },
      { path: '/admin/schedule-verifications', label: 'Schedule Entries', mark: 'schedule' },
      { path: '/admin/flagged-reviews', label: 'Moderation Queue', mark: 'flag' },
      { path: '/admin/reviews', label: 'All Reviews', mark: 'reviews' },
      { path: '/admin/teacher-claims', label: 'Teacher Accounts', mark: 'verified' },
    ],
  },
};

type Section = { path: string; label: string; mark: string; nested?: boolean; except?: string };

function WorkspaceNavigation({ role, pathname }: { role: UserRole; pathname: string }) {
  const workspace = workspaces[role];
  const sections: Section[] = [{ path: workspace.path, label: 'Overview', mark: 'overview' }, ...workspace.sections];
  return <nav aria-label={`${workspace.title} navigation`} className="workspace-navigation">
    {sections.map(({ path, label, mark, nested, except }) => {
      const active = pathname === path || (nested && pathname.startsWith(path + '/') && pathname !== except);
      return <Link key={path} to={path} aria-current={active ? 'page' : undefined}>
        <span className={`workspace-icon icon-${mark}`} aria-hidden="true" />
        {label}
      </Link>;
    })}
  </nav>;
}

export default function RoleWorkspace({ role }: { role: UserRole }) {
  const { currentUser, checking, sessionError } = useAuth();
  const { pathname } = useLocation();
  if (checking || sessionError || !currentUser?.emailVerified || !currentUser.roles.includes(role)) return <Outlet />;

  const { title } = workspaces[role];
  return <div className="role-workspace" data-workspace={role.toLowerCase()}>
    <div className="workspace-grid">
      <aside className="workspace-sidebar">
        <h2>{title} workspace</h2>
        <WorkspaceNavigation role={role} pathname={pathname} />
      </aside>
      <details key={pathname} className="workspace-mobile-nav">
        <summary>{title} menu</summary>
        <WorkspaceNavigation role={role} pathname={pathname} />
      </details>
      <div className="workspace-content">{role === 'ADMIN'
        ? <AdminCatalogStatus key={currentUser.id}><Outlet /></AdminCatalogStatus>
        : <Outlet />}</div>
    </div>
  </div>;
}
