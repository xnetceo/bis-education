import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth, getDefaultHomeRoute } from '../features/auth/AuthContext';
import { ThemeProvider } from '../shared/hooks/useTheme';
import { ToastProvider } from '../shared/hooks/useToast';
import { PrivacyProvider } from '../shared/hooks/usePrivacy';
import { PlatformProvider } from '../features/platform/PlatformContext';
import ToastStack from '../shared/components/feedback/Toast';
import LandingPage from '../features/landing/LandingPage';
import PortalSelectPage from '../features/auth/PortalSelectPage';
import LoginPage from '../features/auth/LoginPage';
import ProfileSelectPage from '../features/auth/ProfileSelectPage';
import AppLayout from './layout/AppLayout';
import HomeScreen from '../features/home/HomeScreen';
import JournalScreen from '../features/journal/JournalScreen';
import FinanceScreen from '../features/finance/FinanceScreen';
import MyLessonsScreen from '../features/lessons/MyLessonsScreen';
import LessonsScreen from '../features/lessons/LessonsScreen';
import BookDetailPage from '../features/lessons/BookDetailPage';
import HomeworkScreen from '../features/homework/HomeworkScreen';
import TimetableScreen from '../features/timetable/TimetableScreen';
import MessengerScreen from '../features/messenger/MessengerScreen';
import RankingScreen from '../features/ranking/RankingScreen';
import CabinetScreen from '../features/cabinet/CabinetScreen';
import SupportWorkspaceScreen from '../features/support/SupportWorkspaceScreen';

// Lazy-loaded Reception Portal
const ReceptionLayout = lazy(() => import('../features/reception/ReceptionLayout'));
const ReceptionDashboard = lazy(() => import('../features/reception/ReceptionDashboard'));
const ReceptionAttendanceCalls = lazy(() => import('../features/reception/ReceptionAttendanceCalls'));
const ReceptionStudentsPage = lazy(() => import('../features/reception/ReceptionStudentsPage'));
const ReceptionTeachersPage = lazy(() => import('../features/reception/ReceptionTeachersPage'));
const ReceptionGroupsPage = lazy(() => import('../features/reception/ReceptionGroupsPage'));
const ReceptionTicketsSupport = lazy(() => import('../features/reception/ReceptionTicketsSupport'));
const ReceptionSmsLogs = lazy(() => import('../features/reception/ReceptionSmsLogs'));
const ReceptionMessagesPage = lazy(() => import('../features/reception/ReceptionMessagesPage'));
const ReceptionTrialsPage = lazy(() => import('../features/reception/ReceptionTrialsPage'));
const ReceptionLibraryPage = lazy(() => import('../features/reception/ReceptionLibraryPage'));
const ReceptionFinancePage = lazy(() => import('../features/reception/ReceptionFinancePage'));

// Lazy-loaded Student App
const StudentLayout = lazy(() => import('../features/student/StudentLayout'));
const StudentHomeScreen = lazy(() => import('../features/student/StudentHomeScreen'));
const StudentHomeworkScreen = lazy(() => import('../features/student/StudentHomeworkScreen'));
const StudentScheduleScreen = lazy(() => import('../features/student/StudentScheduleScreen'));
const StudentProgressScreen = lazy(() => import('../features/student/StudentProgressScreen'));
const StudentBooksScreen = lazy(() => import('../features/student/StudentBooksScreen'));
const StudentSupportScreen = lazy(() => import('../features/student/StudentSupportScreen'));
const StudentChatScreen = lazy(() => import('../features/student/StudentChatScreen'));
const StudentProfileScreen = lazy(() => import('../features/student/StudentProfileScreen'));

const RECEPTION_ROLES = ['reception', 'admin', 'director', 'super_admin', 'owner'];
const STAFF_APP_ROLES = ['main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'];
const STUDENT_PORTAL_ROLES = ['student', 'admin', 'director', 'super_admin', 'owner'];

function RouteSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#060A14]">
      <div className="animate-spin rounded-full h-9 w-9 border-2 border-[#2563EB] border-t-transparent" />
    </div>
  );
}

function LibraryBookRedirect() {
  const { bookId } = useParams();
  return <Navigate to={`/app/library/${encodeURIComponent(bookId || '')}`} replace />;
}

function ProtectedRoute({ children, allowedDbRoles }) {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return <RouteSpinner />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  const dbRole = String(user.dbRole || user.role || '').trim().toLowerCase();
  if (Array.isArray(allowedDbRoles) && allowedDbRoles.length > 0 && !allowedDbRoles.includes(dbRole)) {
    return <Navigate to={getDefaultHomeRoute(user)} replace />;
  }

  return children;
}

function PublicAuthRoute({ children }) {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return <RouteSpinner />;
  }

  if (isAuthenticated && user) {
    return <Navigate to={getDefaultHomeRoute(user)} replace />;
  }

  return children;
}

function AppRoutes() {
  return (
    <Suspense fallback={<RouteSpinner />}>
      <Routes>
        {/* Public Landing & Auth Portals */}
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/login"
          element={
            <PublicAuthRoute>
              <PortalSelectPage />
            </PublicAuthRoute>
          }
        />
        <Route
          path="/login/student"
          element={
            <PublicAuthRoute>
              <LoginPage portal="student" />
            </PublicAuthRoute>
          }
        />
        <Route
          path="/login/staff"
          element={
            <PublicAuthRoute>
              <LoginPage portal="staff" />
            </PublicAuthRoute>
          }
        />
        <Route
          path="/profile-select"
          element={
            <PublicAuthRoute>
              <ProfileSelectPage />
            </PublicAuthRoute>
          }
        />
        <Route
          path="/library/:bookId"
          element={
            <ProtectedRoute allowedDbRoles={STAFF_APP_ROLES}>
              <LibraryBookRedirect />
            </ProtectedRoute>
          }
        />

        {/* Teacher & Support Teacher Workspace (/app/*) */}
        <Route
          path="/app"
          element={
            <ProtectedRoute allowedDbRoles={STAFF_APP_ROLES}>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="home" replace />} />
          <Route path="home" element={<HomeScreen />} />
          <Route path="journal" element={<JournalScreen />} />
          <Route path="marks" element={<Navigate to="/app/journal" replace />} />
          <Route path="finance" element={<Navigate to="/app/finance/salary" replace />} />
          <Route path="finance/:sectionKey" element={<FinanceScreen />} />
          <Route path="students" element={<Navigate to="/app/students/list" replace />} />
          <Route path="students/:sectionKey" element={<FinanceScreen />} />
          <Route path="my-lessons" element={<MyLessonsScreen />} />
          <Route path="lessons" element={<LessonsScreen />} />
          <Route path="library/:bookId" element={<BookDetailPage />} />
          <Route path="homework" element={<HomeworkScreen />} />
          <Route path="support" element={<SupportWorkspaceScreen />} />
          <Route path="timetable" element={<TimetableScreen />} />
          <Route path="messages" element={<MessengerScreen />} />
          <Route path="ranking" element={<RankingScreen />} />
          <Route path="cabinet" element={<CabinetScreen />} />
        </Route>

        {/* Reception Portal (/reception/*) */}
        <Route
          path="/reception"
          element={
            <ProtectedRoute allowedDbRoles={RECEPTION_ROLES}>
              <ReceptionLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<ReceptionDashboard />} />
          <Route path="messages" element={<ReceptionMessagesPage />} />
          <Route path="trials" element={<ReceptionTrialsPage />} />
          <Route path="calls" element={<ReceptionAttendanceCalls />} />
          <Route path="students" element={<ReceptionStudentsPage />} />
          <Route path="teachers" element={<ReceptionTeachersPage />} />
          <Route path="groups" element={<ReceptionGroupsPage />} />
          <Route path="library" element={<ReceptionLibraryPage />} />
          <Route path="finance" element={<ReceptionFinancePage />} />
          <Route path="tickets" element={<ReceptionTicketsSupport />} />
          <Route path="sms" element={<ReceptionSmsLogs />} />
        </Route>

        {/* Student Portal & Mobile App (/student/*) */}
        <Route
          path="/student"
          element={
            <ProtectedRoute allowedDbRoles={STUDENT_PORTAL_ROLES}>
              <StudentLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="home" replace />} />
          <Route path="home" element={<StudentHomeScreen />} />
          <Route path="homework" element={<StudentHomeworkScreen />} />
          <Route path="schedule" element={<StudentScheduleScreen />} />
          <Route path="progress" element={<StudentProgressScreen />} />
          <Route path="books" element={<StudentBooksScreen />} />
          <Route path="support" element={<StudentSupportScreen />} />
          <Route path="chat" element={<StudentChatScreen />} />
          <Route path="profile" element={<StudentProfileScreen />} />
        </Route>

        {/* Fallback to Landing */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function AppRouter() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider>
        <ToastProvider>
          <PrivacyProvider>
            <AuthProvider>
              <PlatformProvider>
                <AppRoutes />
                <ToastStack />
              </PlatformProvider>
            </AuthProvider>
          </PrivacyProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
