import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import LoadingState from './LoadingState';

export default function GuestRoute({ children }: { children: ReactNode }) {
  const { currentUser, checking, sessionError, retry } = useAuth();
  if (checking) return <main id="main" className="container role-area"><LoadingState label="Checking session…" /></main>;
  if (sessionError) return <main id="main" className="container role-area">
    <h1>Could not check your session.</h1>
    <button className="account-button" onClick={retry}>Retry</button>
  </main>;
  if (currentUser) return <Navigate to={currentUser.roles.length ? '/' : '/account-setup'} replace />;
  return children;
}
