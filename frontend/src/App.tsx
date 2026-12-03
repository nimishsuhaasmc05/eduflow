import React, { useState, useEffect, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AffectiveProvider } from './context/AffectiveContext';
import { Navbar } from './components/common/Navbar';
import { Sidebar } from './components/common/Sidebar';
import { CinematicIntro } from './components/common/CinematicIntro';
import { VerifyEmailModal } from './components/common/VerifyEmailModal';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ThemeProvider } from './context/ThemeContext';
import { isDevShadowQaEnabled } from './utils/devShadowQaGate';

const Login = lazy(() => import('./pages/Login').then(m => ({ default: m.Login })));
const Register = lazy(() => import('./pages/Register').then(m => ({ default: m.Register })));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail').then(m => ({ default: m.VerifyEmail })));
const LandingPage = lazy(() => import('./pages/LandingPage').then(m => ({ default: m.LandingPage })));
const StudentDashboard = lazy(() => import('./pages/StudentDashboard').then(m => ({ default: m.StudentDashboard })));
const PersonalizationHubPage = lazy(() => import('./pages/PersonalizationHubPage').then(m => ({ default: m.PersonalizationHubPage })));
const TeacherDashboard = lazy(() => import('./pages/TeacherDashboard').then(m => ({ default: m.TeacherDashboard })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminUserManagement = lazy(() => import('./pages/AdminUserManagement').then(m => ({ default: m.AdminUserManagement })));
const AdminTeacherManagement = lazy(() => import('./pages/AdminTeacherManagement').then(m => ({ default: m.AdminTeacherManagement })));
const AdminStudentManagement = lazy(() => import('./pages/AdminStudentManagement').then(m => ({ default: m.AdminStudentManagement })));
const AdminCourseManagement = lazy(() => import('./pages/AdminCourseManagement').then(m => ({ default: m.AdminCourseManagement })));
const AdminLiveClasses = lazy(() => import('./pages/AdminLiveClasses').then(m => ({ default: m.AdminLiveClasses })));
const AdminSystemMonitoring = lazy(() => import('./pages/AdminSystemMonitoring').then(m => ({ default: m.AdminSystemMonitoring })));
const AdminAuditLogs = lazy(() => import('./pages/AdminAuditLogs').then(m => ({ default: m.AdminAuditLogs })));
const AdminSettings = lazy(() => import('./pages/AdminSettings').then(m => ({ default: m.AdminSettings })));
const CourseView = lazy(() => import('./pages/CourseView').then(m => ({ default: m.CourseView })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage').then(m => ({ default: m.LeaderboardPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(m => ({ default: m.ProfilePage })));
const ExploreCoursesPage = lazy(() => import('./pages/ExploreCoursesPage').then(m => ({ default: m.ExploreCoursesPage })));
const DigitalLibraryPage = lazy(() => import('./pages/DigitalLibraryPage').then(m => ({ default: m.DigitalLibraryPage })));
const LiveClassesPage = lazy(() => import('./pages/LiveClassesPage').then(m => ({ default: m.LiveClassesPage })));
const LiveClassLobby = lazy(() => import('./pages/LiveClassLobby').then(m => ({ default: m.LiveClassLobby })));
const LiveClassroomView = lazy(() => import('./pages/LiveClassroomView').then(m => ({ default: m.LiveClassroomView })));
const PlayZonePage = lazy(() => import('./pages/PlayZonePage').then(m => ({ default: m.PlayZonePage })));
const DevShadowQaPage = lazy(() => import('./pages/DevShadowQaPage').then(m => ({ default: m.DevShadowQaPage })));

const DevShadowQaGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (!isDevShadowQaEnabled()) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

const RouteFallback: React.FC = () => (
  <div className="min-h-[60vh] flex items-center justify-center bg-[#F4EBDD] dark:bg-[#121413] text-[#E76F45] dark:text-[#E6A65D] font-mono text-xs font-bold tracking-wider">
    LOADING VIEW...
  </div>
);

const ProtectedLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isEmailVerified, loading, logout, setIsEmailVerified } = useAuth();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const location = useLocation();

  // Close mobile sidebar whenever route changes
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4EBDD] dark:bg-[#121413] flex items-center justify-center text-[#E76F45] dark:text-[#E6A65D] font-mono text-xs font-bold">
        LOADING EDU-FLOW SYSTEMS...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-[#F4EBDD] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] flex flex-col transition-colors duration-200 font-sans">
      {!isEmailVerified && (
        <VerifyEmailModal
          email={user.email}
          onVerified={() => setIsEmailVerified(true)}
          onLogout={logout}
        />
      )}
      <Navbar onToggleMobileMenu={() => setMobileSidebarOpen(prev => !prev)} isMobileMenuOpen={mobileSidebarOpen} />
      <div className="flex-1 flex min-w-0 relative">
        <Sidebar mobileOpen={mobileSidebarOpen} onCloseMobile={() => setMobileSidebarOpen(false)} />
        <main key={location.pathname} className="flex-1 p-4 sm:p-6 max-w-7xl mx-auto w-full min-w-0 ef-enter">
          {isEmailVerified ? (
            children
          ) : (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8 space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center font-mono font-bold">
                ⚠️
              </div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-tight">
                Email Verification Required
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md font-sans leading-relaxed">
                Protected learning materials, live classrooms, and AI tutoring are restricted until your email address is verified.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

const AdminRoleGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  if (user?.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

export const TeacherRoleGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  if (user?.role !== 'teacher') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const StudentRoleGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  if (user?.role === 'admin' || user?.role === 'teacher') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const DashboardSelector: React.FC = () => {
  const { user } = useAuth();
  if (user?.role === 'admin') return <AdminDashboard />;
  if (user?.role === 'teacher') return <TeacherDashboard />;
  return <StudentDashboard />;
};

export const App: React.FC = () => {
  // ── Cinematic intro: plays on every hard browser refresh.
  // Uses in-memory React state — resets naturally on page reload,
  // but survives internal React Router navigations (no re-trigger).
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    // Only play the landing-page banyan-leaf intro on '/' and skip for reduced-motion users
    try {
      const isLanding = window.location.pathname === '/';
      return isLanding && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });

  return (
    <ThemeProvider>
      {/* Global cinematic intro — mounted at App root so route changes never re-trigger it */}
      {showIntro && (
        <CinematicIntro onComplete={() => {
          setShowIntro(false);
          window.dispatchEvent(new CustomEvent('eduflow:intro-complete'));
        }} />
      )}
      <AuthProvider>
        <AffectiveProvider>
          <Router>
            <ErrorBoundary>
              <Suspense fallback={<RouteFallback />}>
                <Routes>
            {/* Landing Page */}
            <Route path="/" element={<LandingPage />} />

            {/* Public Auth Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/verify-email" element={<VerifyEmail />} />

            {/* Protected SaaS App Routes */}
            <Route
              path="/dashboard"
              element={
                <ProtectedLayout>
                  <DashboardSelector />
                </ProtectedLayout>
              }
            />
            <Route
              path="/personalization-hub"
              element={
                <ProtectedLayout>
                  <StudentRoleGuard>
                    <PersonalizationHubPage />
                  </StudentRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/my-learning"
              element={
                <ProtectedLayout>
                  <StudentRoleGuard>
                    <PersonalizationHubPage />
                  </StudentRoleGuard>
                </ProtectedLayout>
              }
            />

            {/* Dedicated Teacher Routes */}
            <Route
              path="/teacher"
              element={
                <ProtectedLayout>
                  <TeacherRoleGuard>
                    <TeacherDashboard />
                  </TeacherRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/teacher/analytics"
              element={
                <ProtectedLayout>
                  <TeacherRoleGuard>
                    <AnalyticsPage />
                  </TeacherRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/teacher/*"
              element={
                <ProtectedLayout>
                  <TeacherRoleGuard>
                    <Navigate to="/teacher" replace />
                  </TeacherRoleGuard>
                </ProtectedLayout>
              }
            />

            {/* Dedicated Admin Routes */}
            <Route
              path="/admin"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminDashboard />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/users"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminUserManagement />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/teachers"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminTeacherManagement />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/students"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminStudentManagement />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/courses"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminCourseManagement />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/live-classes"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminLiveClasses />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/system"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminSystemMonitoring />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/audit-logs"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminAuditLogs />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <ProtectedLayout>
                  <AdminRoleGuard>
                    <AdminSettings />
                  </AdminRoleGuard>
                </ProtectedLayout>
              }
            />
            <Route
              path="/explore"
              element={
                <ProtectedLayout>
                  <ExploreCoursesPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/library"
              element={
                <ProtectedLayout>
                  <DigitalLibraryPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/course/:id"
              element={
                <ProtectedLayout>
                  <CourseView />
                </ProtectedLayout>
              }
            />
            <Route
              path="/analytics"
              element={
                <ProtectedLayout>
                  <AnalyticsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/leaderboard"
              element={
                <ProtectedLayout>
                  <LeaderboardPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedLayout>
                  <ProfilePage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/play-zone"
              element={
                <ProtectedLayout>
                  <PlayZonePage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/live"
              element={
                <ProtectedLayout>
                  <LiveClassesPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/live/:joinToken"
              element={
                <ProtectedLayout>
                  <LiveClassLobby />
                </ProtectedLayout>
              }
            />
            <Route
              path="/live-class/:joinToken"
              element={
                <ProtectedLayout>
                  <LiveClassLobby />
                </ProtectedLayout>
              }
            />
            <Route
              path="/live-classes/join/:joinToken"
              element={
                <ProtectedLayout>
                  <LiveClassLobby />
                </ProtectedLayout>
              }
            />
            <Route
              path="/live/:joinToken/room"
              element={
                <ProtectedLayout>
                  <LiveClassroomView />
                </ProtectedLayout>
              }
            />
            <Route
              path="/live-class/:joinToken/room"
              element={
                <ProtectedLayout>
                  <LiveClassroomView />
                </ProtectedLayout>
              }
            />
            <Route
              path="/online-class/:joinToken/room"
              element={
                <ProtectedLayout>
                  <LiveClassroomView />
                </ProtectedLayout>
              }
            />
            <Route
              path="/online-class/:joinToken"
              element={
                <ProtectedLayout>
                  <LiveClassroomView />
                </ProtectedLayout>
              }
            />
            <Route
              path="/online-classes/:joinToken"
              element={
                <ProtectedLayout>
                  <LiveClassroomView />
                </ProtectedLayout>
              }
            />

            {/* Developer-Only Local Webcam QA & Shadow Challenger Diagnostics */}
            <Route
              path="/dev/shadow-qa"
              element={
                <DevShadowQaGuard>
                  <DevShadowQaPage />
                </DevShadowQaGuard>
              }
            />

            {/* Fallback Root */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
              </Suspense>
            </ErrorBoundary>
        </Router>
      </AffectiveProvider>
    </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
