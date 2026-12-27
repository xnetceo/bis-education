import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth, getDefaultHomeRoute } from '../features/auth/AuthContext';
import {
  resolveProtectedRouteDecision,
  resolvePublicRouteDecision,
} from '../features/auth/authRoutingUtils';
import { ThemeProvider } from '../shared/hooks/useTheme';
import { ToastProvider } from '../shared/hooks/useToast';
import { PrivacyProvider } from '../shared/hooks/usePrivacy';
import { PlatformProvider } from '../features/platform/PlatformContext';
import ToastStack from '../shared/components/feedback/Toast';
import LandingPage from '../features/landing/LandingPage';
import ApplyPage from '../features/landing/ApplyPage';
import KioskApplyPage from '../features/landing/KioskApplyPage';
import ExploreCentersPage from '../features/explore/ExploreCentersPage';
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
import RankingScreen from '../features/ranking/RankingScreen';
import CabinetScreen from '../features/cabinet/CabinetScreen';
import SupportWorkspaceScreen from '../features/support/SupportWorkspaceScreen';
const TeacherMessagesPage = lazy(() => import('../features/messenger/TeacherMessagesPage'));

// Lazy-loaded Reception Portal
const ReceptionLayout = lazy(() => import('../features/reception/ReceptionLayout'));
const ReceptionDashboard = lazy(() => import('../features/reception/ReceptionDashboard'));
const ReceptionAttendanceCalls = lazy(() => import('../features/reception/ReceptionAttendanceCalls'));
const ReceptionStudentsPage = lazy(() => import('../features/reception/ReceptionStudentsPage'));
const ReceptionTeachersPage = lazy(() => import('../features/reception/ReceptionTeachersPage'));
const ReceptionGroupsPage = lazy(() => import('../features/reception/ReceptionGroupsPage'));
const ReceptionTicketsSupport = lazy(() => import('../features/reception/ReceptionTicketsSupport'));
const ReceptionSmsLogs = lazy(() => import('../features/reception/ReceptionSmsLogs'));
const ReceptionCabinetPage = lazy(() => import('../features/reception/ReceptionCabinetPage'));
const ReceptionMessagesPage = lazy(() => import('../features/reception/ReceptionMessagesPage'));
const ReceptionTrialsPage = lazy(() => import('../features/reception/ReceptionTrialsPage'));
const ReceptionLibraryPage = lazy(() => import('../features/reception/ReceptionLibraryPage'));
const ReceptionFinancePage = lazy(() => import('../features/reception/ReceptionFinancePage'));
const ReceptionReportsPage = lazy(() => import('../features/reception/ReceptionReportsPage'));
const ReceptionSchedulePage = lazy(() => import('../features/reception/ReceptionSchedulePage'));
const ReceptionLeadsPage = lazy(() => import('../features/reception/ReceptionLeadsPage'));
const ReceptionChannelsPage = lazy(() => import('../features/reception/ReceptionChannelsPage'));

// Lazy-loaded Student App
const StudentLayout = lazy(() => import('../features/student/StudentLayout'));
const StudentHomeScreen = lazy(() => import('../features/student/StudentHomeScreen'));
const StudentLearningPathScreen = lazy(() => import('../features/student/StudentLearningPathScreen'));
const StudentWhiteboardAiScreen = lazy(() => import('../features/student/StudentWhiteboardAiScreen'));
const StudentSpeakingStudioScreen = lazy(() => import('../features/student/StudentSpeakingStudioScreen'));
const StudentMediaLabScreen = lazy(() => import('../features/student/StudentMediaLabScreen'));
const StudentRankingScreen = lazy(() => import('../features/student/StudentRankingScreen'));
const StudentShopScreen = lazy(() => import('../features/student/StudentShopScreen'));
const StudentReferralScreen = lazy(() => import('../features/student/StudentReferralScreen'));
const StudentHomeworkScreen = lazy(() => import('../features/student/StudentHomeworkScreen'));
const StudentScheduleScreen = lazy(() => import('../features/student/StudentScheduleScreen'));
const StudentProgressScreen = lazy(() => import('../features/student/StudentProgressScreen'));
const StudentBooksScreen = lazy(() => import('../features/student/StudentBooksScreen'));
const StudentSupportScreen = lazy(() => import('../features/student/StudentSupportScreen'));
const StudentChatScreen = lazy(() => import('../features/student/StudentChatScreen'));
const StudentProfileScreen = lazy(() => import('../features/student/StudentProfileScreen'));
const StudentBattleScreen = lazy(() => import('../features/student/StudentBattleScreen'));
const StudentCertificatesScreen = lazy(() => import('../features/student/StudentCertificatesScreen'));
const StudentReadingExerciseScreen = lazy(() => import('../features/student/StudentReadingExerciseScreen'));

// Lazy-loaded Hidden Super-Admin Portal (/admin/*)
const AdminLayout = lazy(() => import('../features/admin/AdminLayout'));
const AdminDashboardPage = lazy(() => import('../features/admin/AdminDashboardPage'));
const AdminAiUsagePage = lazy(() => import('../features/admin/AdminAiUsagePage'));
const AdminAiLimitsPage = lazy(() => import('../features/admin/AdminAiLimitsPage'));
const AdminUsersPage = lazy(() => import('../features/admin/AdminUsersPage'));
const AdminApiKeysPage = lazy(() => import('../features/admin/AdminApiKeysPage'));
const AdminSettingsPage = lazy(() => import('../features/admin/AdminSettingsPage'));
const AdminSystemPage = lazy(() => import('../features/admin/AdminSystemPage'));

// Lazy-loaded Director Executive Portal (/director/*)
const DirectorLayout = lazy(() => import('../features/director/DirectorLayout'));
const DirectorDashboardPage = lazy(() => import('../features/director/DirectorDashboardPage'));
const DirectorFinanceOpsPage = lazy(() => import('../features/director/DirectorFinanceOpsPage'));
const DirectorWorldClassOpsPage = lazy(() => import('../features/director/DirectorWorldClassOpsPage'));
const CenterPlatformPage = lazy(() => import('../features/director/CenterPlatformPage'));
const ReceptionMigrationPage = lazy(() => import('../features/reception/ReceptionMigrationPage'));
const ReceptionOpsExtPage = lazy(() => import('../features/reception/ReceptionOpsExtPage'));

// Lazy-loaded Blue Parent App (/parent/*)
const ParentLayout = lazy(() => import('../features/parent/ParentLayout'));
const ParentPortalPage = lazy(() => import('../features/parent/ParentPortalPage'));

// Strict 1-Profile = 1-Portal isolation (a single profile is bound exclusively to one workspace)
const ADMIN_ONLY_ROLES = ['admin', 'super_admin', 'owner'];
const DIRECTOR_PORTAL_ROLES = ['director', 'admin', 'super_admin', 'owner'];
const PARENT_PORTAL_ROLES = ['parent', 'admin', 'super_admin', 'owner'];
const RECEPTION_ROLES = ['reception', 'admin', 'super_admin', 'owner'];
const STAFF_APP_ROLES = ['main_teacher', 'support_teacher'];
const STUDENT_PORTAL_ROLES = ['student'];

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
  const decision = resolveProtectedRouteDecision({
    isAuthenticated,
    isLoading,
    hasUser: Boolean(user),
    userDbRole: user?.dbRole || user?.role,
    allowedDbRoles,
    defaultHomeRoute: getDefaultHomeRoute(user),
  });

  if (decision.action === 'loading') {
    return <RouteSpinner />;
  }
  if (decision.action === 'redirect') {
    return <Navigate to={decision.to} replace />;
  }
  return children;
}

function PublicAuthRoute({ children }) {
  const { isAuthenticated, isLoading, user } = useAuth();
  const decision = resolvePublicRouteDecision({
    isAuthenticated,
    isLoading,
    hasUser: Boolean(user),
    defaultHomeRoute: getDefaultHomeRoute(user),
  });

  if (decision.action === 'loading') {
    return <RouteSpinner />;
  }
  if (decision.action === 'redirect') {
    return <Navigate to={decision.to} replace />;
  }
  return children;
}

function AppRoutes() {
  return (
    <Suspense fallback={<RouteSpinner />}>
      <Routes>
        {/* Public Landing & Auth Portals (auto-redirects logged-in users straight to home) */}
        <Route
          path="/"
          element={
            <PublicAuthRoute>
              <LandingPage />
            </PublicAuthRoute>
          }
        />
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
          path="/apply"
          element={<ApplyPage />}
        />
        <Route
          path="/apply/:branch"
          element={<ApplyPage />}
        />
        <Route
          path="/kiosk"
          element={<KioskApplyPage />}
        />
        <Route
          path="/explore"
          element={<ExploreCentersPage />}
        />
        <Route
          path="/login/parent"
          element={
            <PublicAuthRoute>
              <LoginPage portal="parent" />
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
          path="/login/director"
          element={
            <PublicAuthRoute>
              <LoginPage portal="director" />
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
          <Route path="messages" element={<TeacherMessagesPage />} />
          <Route path="ranking" element={<RankingScreen />} />
          <Route path="cabinet" element={<CabinetScreen />} />
        </Route>

        {/* Hidden Super-Admin Portal (/admin/*) — invisible to all non-admin roles */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedDbRoles={ADMIN_ONLY_ROLES}>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<AdminDashboardPage />} />
          <Route path="ai-usage" element={<AdminAiUsagePage />} />
          <Route path="ai-limits" element={<AdminAiLimitsPage />} />
          <Route path="api-keys" element={<AdminApiKeysPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="system" element={<AdminSystemPage />} />
        </Route>

        {/* Director Executive Portal (/director/*) — distinct from Reception daily CRM */}
        <Route
          path="/director"
          element={
            <ProtectedRoute allowedDbRoles={DIRECTOR_PORTAL_ROLES}>
              <DirectorLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<DirectorDashboardPage tab="overview" />} />
          <Route path="finance" element={<ReceptionFinancePage />} />
          <Route path="expenses" element={<DirectorFinanceOpsPage initialTab="expenses" />} />
          <Route path="payroll" element={<DirectorFinanceOpsPage initialTab="payroll" />} />
          <Route path="pnl" element={<DirectorFinanceOpsPage initialTab="pnl" />} />
          <Route path="debts" element={<DirectorFinanceOpsPage initialTab="debts" />} />
          <Route path="reports" element={<ReceptionReportsPage />} />
          <Route path="adoption" element={<DirectorDashboardPage tab="adoption" />} />
          <Route path="ops" element={<DirectorWorldClassOpsPage />} />
          <Route path="center" element={<CenterPlatformPage />} />
          <Route path="activity" element={<DirectorDashboardPage tab="activity" />} />
          <Route path="cabinet" element={<DirectorDashboardPage tab="cabinet" />} />
        </Route>

        {/* Blue Parent App (/parent/*) — replaces Parent Telegram Bot */}
        <Route
          path="/parent"
          element={
            <ProtectedRoute allowedDbRoles={PARENT_PORTAL_ROLES}>
              <ParentLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="home" replace />} />
          <Route path="home" element={<ParentPortalPage section="home" />} />
          <Route path="attendance" element={<ParentPortalPage section="attendance" />} />
          <Route path="chat" element={<ParentPortalPage section="chat" />} />
          <Route path="payments" element={<ParentPortalPage section="payments" />} />
          <Route path="progress" element={<ParentPortalPage section="progress" />} />
          <Route path="notifications" element={<ParentPortalPage section="notifications" />} />
          <Route path="profile" element={<ParentPortalPage section="profile" />} />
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
          <Route path="schedule" element={<ReceptionSchedulePage />} />
          <Route path="leads" element={<ReceptionLeadsPage />} />
          <Route path="channels" element={<ReceptionChannelsPage />} />
          <Route path="migration" element={<ReceptionMigrationPage />} />
          <Route path="ops" element={<ReceptionOpsExtPage />} />
          <Route path="messages" element={<ReceptionMessagesPage />} />
          <Route path="trials" element={<ReceptionTrialsPage />} />
          <Route path="calls" element={<ReceptionAttendanceCalls />} />
          <Route path="students" element={<ReceptionStudentsPage />} />
          <Route path="teachers" element={<ReceptionTeachersPage />} />
          <Route path="groups" element={<ReceptionGroupsPage />} />
          <Route path="library" element={<ReceptionLibraryPage />} />
          <Route path="finance" element={<ReceptionFinancePage />} />
          <Route path="reports" element={<Navigate to="/director/reports" replace />} />
          <Route path="tickets" element={<ReceptionTicketsSupport />} />
          <Route path="sms" element={<ReceptionSmsLogs />} />
          <Route path="cabinet" element={<ReceptionCabinetPage />} />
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
          <Route path="path" element={<StudentLearningPathScreen />} />
          <Route path="ai-tutor" element={<StudentWhiteboardAiScreen />} />
          <Route path="whiteboard" element={<StudentWhiteboardAiScreen />} />
          <Route path="speaking" element={<StudentSpeakingStudioScreen />} />
          <Route path="speaker" element={<StudentSpeakingStudioScreen />} />
          <Route path="library" element={<StudentMediaLabScreen />} />
          <Route path="ranking" element={<StudentRankingScreen />} />
          <Route path="shop" element={<StudentShopScreen />} />
          <Route path="referrals" element={<StudentReferralScreen />} />
          <Route path="homework" element={<StudentHomeworkScreen />} />
          <Route path="schedule" element={<StudentScheduleScreen />} />
          <Route path="progress" element={<StudentProgressScreen />} />
          <Route path="books" element={<StudentBooksScreen />} />
          <Route path="support" element={<StudentSupportScreen />} />
          <Route path="chat" element={<StudentChatScreen />} />
          <Route path="profile" element={<StudentProfileScreen />} />
          <Route path="battle" element={<StudentBattleScreen />} />
          <Route path="certificates" element={<StudentCertificatesScreen />} />
          <Route path="reading" element={<StudentReadingExerciseScreen />} />
          <Route path="reading/:id" element={<StudentReadingExerciseScreen />} />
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
