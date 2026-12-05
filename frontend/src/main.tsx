import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import BrowsePage from './pages/BrowsePage';
import RoleAreaPage from './pages/RoleAreaPage';
import AdminTeacherClaimsPage from './pages/AdminTeacherClaimsPage';
import AdminCatalogPage from './pages/AdminCatalogPage';
import AdminScheduleVerificationsPage from './pages/AdminScheduleVerificationsPage';
import AdminFlaggedReviewsPage from './pages/AdminFlaggedReviewsPage';
import RegisterPage from './pages/RegisterPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import AccountSetupPage from './pages/AccountSetupPage';
import ScheduleDetailsPage from './pages/ScheduleDetailsPage';
import ScheduleUploadsPage from './pages/ScheduleUploadsPage';
import VerifiedCoursesPage from './pages/VerifiedCoursesPage';
import ReviewTargetPage from './pages/ReviewTargetPage';
import ReviewStatusPage from './pages/ReviewStatusPage';
import MyReviewsPage from './pages/MyReviewsPage';
import TeacherFeedbackPage from './pages/TeacherFeedbackPage';
import TeacherAnalyticsPage from './pages/TeacherAnalyticsPage';
import TeacherProfilePage from './pages/TeacherProfilePage';
import CourseDetailsPage from './pages/CourseDetailsPage';
import PublicFeedbackPage from './pages/PublicFeedbackPage';
import PreviousRatingsPage from './pages/PreviousRatingsPage';
import ProtectedRoute from './components/ProtectedRoute';
import GuestRoute from './components/GuestRoute';
import SiteLayout from './components/SiteLayout';
import RoleWorkspace from './components/RoleWorkspace';
import { AuthProvider } from './auth/AuthContext';
import './styles.css';
import './workspace.css';
import { ThemeProvider, applyTheme, readTheme } from './components/ThemeProvider';
import { ToastProvider } from './components/ToastProvider';
import ErrorPage from './pages/ErrorPage';

applyTheme(readTheme());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider><ToastProvider>
      <AuthProvider>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route path="*" element={<ErrorPage />} />
            <Route path="/" element={<BrowsePage />} />
            <Route path="/teachers/:teacherId" element={<TeacherProfilePage />} />
            <Route path="/courses/:courseId" element={<CourseDetailsPage />} />
            <Route path="/teachers/:teacherId/courses/:courseId/feedback" element={<PublicFeedbackPage />} />
            <Route path="/teachers/:teacherId/courses/:courseId/ratings/history" element={<PreviousRatingsPage />} />
            <Route path="/register" element={<GuestRoute><RegisterPage /></GuestRoute>} />
            <Route path="/verify-email" element={<GuestRoute><VerifyEmailPage /></GuestRoute>} />
            <Route path="/account-setup" element={<ProtectedRoute><AccountSetupPage /></ProtectedRoute>} />
            <Route element={<RoleWorkspace role="STUDENT" />}>
              <Route path="/student" element={<ProtectedRoute requiredRole="STUDENT"><RoleAreaPage key="student" role="STUDENT" /></ProtectedRoute>} />
              <Route path="/student/schedules/:uploadId" element={<ProtectedRoute requiredRole="STUDENT"><ScheduleDetailsPage /></ProtectedRoute>} />
              <Route path="/student/schedules" element={<ProtectedRoute requiredRole="STUDENT"><ScheduleUploadsPage /></ProtectedRoute>} />
              <Route path="/student/verified-courses" element={<ProtectedRoute requiredRole="STUDENT"><VerifiedCoursesPage /></ProtectedRoute>} />
              <Route path="/student/reviews/new" element={<ProtectedRoute requiredRole="STUDENT"><ReviewTargetPage /></ProtectedRoute>} />
              <Route path="/student/reviews" element={<ProtectedRoute requiredRole="STUDENT"><MyReviewsPage /></ProtectedRoute>} />
              <Route path="/student/reviews/:reviewId/status" element={<ProtectedRoute requiredRole="STUDENT"><ReviewStatusPage /></ProtectedRoute>} />
            </Route>
            <Route element={<RoleWorkspace role="TEACHER" />}>
              <Route path="/teacher" element={<ProtectedRoute requiredRole="TEACHER"><RoleAreaPage key="teacher" role="TEACHER" /></ProtectedRoute>} />
              <Route path="/teacher/feedback" element={<ProtectedRoute requiredRole="TEACHER"><TeacherFeedbackPage /></ProtectedRoute>} />
              <Route path="/teacher/analytics" element={<ProtectedRoute requiredRole="TEACHER"><TeacherAnalyticsPage /></ProtectedRoute>} />
            </Route>
            <Route element={<RoleWorkspace role="ADMIN" />}>
              <Route path="/admin" element={<ProtectedRoute requiredRole="ADMIN"><RoleAreaPage key="admin" role="ADMIN" /></ProtectedRoute>} />
              <Route path="/admin/teacher-claims" element={<ProtectedRoute requiredRole="ADMIN"><AdminTeacherClaimsPage /></ProtectedRoute>} />
              <Route path="/admin/catalog" element={<ProtectedRoute requiredRole="ADMIN"><AdminCatalogPage /></ProtectedRoute>} />
              <Route path="/admin/schedule-verifications" element={<ProtectedRoute requiredRole="ADMIN"><AdminScheduleVerificationsPage /></ProtectedRoute>} />
              <Route path="/admin/flagged-reviews" element={<ProtectedRoute requiredRole="ADMIN"><AdminFlaggedReviewsPage /></ProtectedRoute>} />
              <Route path="/admin/reviews" element={<ProtectedRoute requiredRole="ADMIN"><AdminFlaggedReviewsPage all /></ProtectedRoute>} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
      </ToastProvider></ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
