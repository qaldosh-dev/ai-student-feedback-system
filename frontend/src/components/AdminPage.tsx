import type { ReactNode } from 'react';
import { Link } from 'react-router';
import './AdminPage.css';

export default function AdminPage({ title, description, icon, action, children }: {
  title: string;
  description: string;
  icon: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return <main id="main" className="container role-area admin-page">
    <Link className="student-link-button" to="/admin"><span aria-hidden="true">←</span> Back to Admin Area</Link>
    <header className="admin-page-heading">
      <span className={`workspace-icon icon-${icon} admin-page-icon`} aria-hidden="true" />
      <div className="admin-page-title"><h1>{title}</h1><p>{description}</p></div>
      {action}
    </header>
    {children}
  </main>;
}

export function AdminEmpty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return <div className="admin-panel admin-empty">
    <span className={`workspace-icon icon-${icon} admin-page-icon`} aria-hidden="true" />
    <h2>{title}</h2>
    {children && <p>{children}</p>}
  </div>;
}
