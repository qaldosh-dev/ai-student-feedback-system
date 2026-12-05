import { Link } from 'react-router';
import welcomeIllustration from '../assets/catalog-welcome.webp';
import './CatalogWelcome.css';

const steps = [
  { title: 'Confirm your SDU email', description: 'Create an account and verify it using the code sent to your inbox.' },
  { title: 'Upload your schedule', description: 'Use the Detailed / Full PDF to match your courses and teachers with the catalog.' },
  { title: 'Share your feedback', description: 'Rate a matched course and tell other students what helped you learn.' },
];

export default function CatalogWelcome({ catalogSearch }: { catalogSearch: string }) {
  return (
    <div className="catalog-welcome">
      <section className="catalog-welcome-hero" aria-labelledby="catalog-title">
        <div className="catalog-welcome-copy">
          <h1 id="catalog-title">Explore SDU courses.<br /><span>Share your experience.</span></h1>
          <p>Find out who teaches your courses, read published student reviews, and share feedback from your own classes.</p>
          <div className="catalog-welcome-actions">
            <Link to="/register" className="catalog-welcome-register">Create an account <span aria-hidden="true">↗</span></Link>
            <Link to={{ search: catalogSearch, hash: '#teachers' }}>Browse as a guest <span aria-hidden="true">↓</span></Link>
          </div>
        </div>
        <div className="catalog-welcome-art" aria-hidden="true">
          <img src={welcomeIllustration} alt="" />
        </div>
      </section>
      <section className="catalog-welcome-guide" aria-labelledby="catalog-guide-title">
        <h2 id="catalog-guide-title">How to leave a review</h2>
        <ol>
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="catalog-welcome-step" aria-hidden="true">{index + 1}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
