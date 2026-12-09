import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import { ThemeProvider } from '../shared/hooks/useTheme';
import { ToastProvider } from '../shared/hooks/useToast';
import { PrivacyProvider } from '../shared/hooks/usePrivacy';
import { PlatformProvider } from '../features/platform/PlatformContext';
import ToastStack from '../shared/components/feedback/Toast';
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

function LibraryBookRedirect() {
  const { bookId } = useParams();
  return <Navigate to={`/app/library/${encodeURIComponent(bookId || '')}`} replace />;
}

function ProtectedRoute({ children, allowedRoles }) {
  const { isAuthenticated, isLoading, role } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-accent-primary border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && role && !allowedRoles.includes(role)) {
    return <Navigate to="/app/home" replace />;
  }

  return children;
}

function PublicRoute({ children }) {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-accent-primary border-t-transparent" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/app/home" replace />;
  }

  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
      <Route path="/profile-select" element={<PublicRoute><ProfileSelectPage /></PublicRoute>} />
      <Route path="/library/:bookId" element={<ProtectedRoute><LibraryBookRedirect /></ProtectedRoute>} />

      <Route
        path="/app"
        element={
          <ProtectedRoute>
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
        <Route path="timetable" element={<TimetableScreen />} />
        <Route path="messages" element={<MessengerScreen />} />
        <Route path="ranking" element={<RankingScreen />} />
        <Route path="cabinet" element={<CabinetScreen />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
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
