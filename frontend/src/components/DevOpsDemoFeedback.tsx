import ReviewRatingBadge from './ReviewRatingBadge';

const examples = [
  { rating: 5, text: 'The first deployment lab made it clear how a change moves from Git to a running application.' },
  { rating: 5, text: 'The Docker exercises helped connect the Dockerfile to what actually runs inside a container.' },
  { rating: 4, text: 'The pipeline demo explained each stage clearly. An extra exercise with a failed build would be useful.' },
  { rating: 5, text: 'Checking the logs after a broken deployment was a practical way to learn troubleshooting.' },
  { rating: 5, text: 'The example with separate development and deployment settings made environment variables easy to understand.' },
  { rating: 4, text: 'The Git workflow was easy to follow. I would have liked more time to practise resolving merge conflicts.' },
  { rating: 5, text: 'Building and running the same image twice showed why repeatable builds matter.' },
  { rating: 5, text: 'The health-check exercise made the difference between a started process and a ready service clear.' },
  { rating: 4, text: 'The deployment guide was straightforward. A short recap of networking before the lab would help.' },
  { rating: 5, text: 'I liked tracing a request through the frontend, backend, and database during the deployment exercise.' },
  { rating: 5, text: 'The rollback example made it easier to understand what to do when a release goes wrong.' },
  { rating: 4, text: 'The monitoring exercises were practical. More examples of useful alerts would make the topic stronger.' },
  { rating: 5, text: 'Using a test environment before publishing made the release process feel concrete.' },
  { rating: 5, text: 'The lab showed why credentials belong in deployment settings and how the app reads them at runtime.' },
  { rating: 4, text: 'I understood how to connect the application to PostgreSQL. A separate backup exercise would be helpful.' },
  { rating: 5, text: 'Setting up automated checks on a pull request made the role of CI easy to see.' },
  { rating: 5, text: 'The session on containers and volumes explained how to keep application data across a restart.' },
  { rating: 4, text: 'The example pipeline was clear. A smaller starter exercise would make the first lab easier to repeat.' },
  { rating: 5, text: 'The practical tasks linked deployment, logs, and monitoring into a workflow I could follow.' },
  { rating: 5, text: 'The final exercise gave me a checklist I could use to deploy and verify another small project.' },
];

export default function DevOpsDemoFeedback({ teacherName, courseCode }: { teacherName: string; courseCode: string }) {
  if (teacherName.trim().toLowerCase() !== 'adil akhmetov' || courseCode.trim().toUpperCase() !== 'INF 345') return null;

  return <section className="public-feedback-demo" aria-labelledby="devops-demo-heading">
    <h2 id="devops-demo-heading">Demo feedback for project defense</h2>
    <p className="student-meta">Fictional examples for the demo. Excluded from course ratings and analytics.</p>
    <details>
      <summary>View {examples.length} demo reviews</summary>
      <ul className="schedule-list">
        {examples.map(({ rating, text }) => <li key={text} className="course-card public-feedback-review">
          <ReviewRatingBadge rating={rating} />
          <p className="review-text">{text}</p>
        </li>)}
      </ul>
    </details>
  </section>;
}
