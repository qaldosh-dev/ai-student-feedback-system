import { Link } from 'react-router';

export default function EmptyState({ title, description, action, illustration }: {
  title: string; description: string; action?: { to: string; label: string };
  illustration?: { src: string; note?: string };
}) {
  return <div className={`state-message empty-state${illustration ? ' illustrated-empty-state' : ''}`}>
    {illustration && <img className="empty-state-illustration" src={illustration.src} alt="" width={320} height={180} />}
    <h2>{title}</h2><p>{description}</p>
    {action && <Link className="student-link-button" to={action.to}>
      {action.label}{illustration && <span aria-hidden="true">→</span>}
    </Link>}
    {illustration?.note && <p className="empty-state-note">{illustration.note}</p>}
  </div>;
}
