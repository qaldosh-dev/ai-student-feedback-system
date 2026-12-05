import StatusBadge from './StatusBadge';
import teacherFeedbackIllustration from '../assets/teacher-feedback-empty.webp';

export default function AnalyticsPrivacyNotice() {
  return <section className="state-message empty-state illustrated-empty-state analytics-privacy-notice" aria-labelledby="analytics-privacy-heading">
    <img className="empty-state-illustration" src={teacherFeedbackIllustration} alt="" width={320} height={180} />
    <h2 id="analytics-privacy-heading">Analytics Privacy</h2>
    <p role="status">Not enough published feedback to display analytics while protecting student privacy.</p>
    <StatusBadge status="PRIVACY_PROTECTED" />
  </section>;
}
