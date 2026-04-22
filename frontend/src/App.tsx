import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { SiteSettingsProvider, useSiteSettings } from './context/SiteSettingsContext';
import { BrandLockup } from './components/layout/BrandLockup';

const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const TournamentsPage = lazy(() => import('./pages/TournamentsPage').then((m) => ({ default: m.TournamentsPage })));
const TournamentDetailPage = lazy(() => import('./pages/TournamentDetailPage').then((m) => ({ default: m.TournamentDetailPage })));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })));
const LiveLeaderboardPage = lazy(() => import('./pages/LiveLeaderboardPage').then((m) => ({ default: m.LiveLeaderboardPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const NewsPage = lazy(() => import('./pages/NewsPage').then((m) => ({ default: m.NewsPage })));
const NewsDetailPage = lazy(() => import('./pages/NewsDetailPage').then((m) => ({ default: m.NewsDetailPage })));
const LoginPage = lazy(() => import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const AdminRegisterPage = lazy(() => import('./pages/auth/AdminRegisterPage').then((m) => ({ default: m.AdminRegisterPage })));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const PlayerDashboard = lazy(() => import('./pages/dashboard/PlayerDashboard').then((m) => ({ default: m.PlayerDashboard })));
const PlayerTournamentsPage = lazy(() => import('./pages/dashboard/PlayerTournamentsPage').then((m) => ({ default: m.PlayerTournamentsPage })));
const PlayerTeamPage = lazy(() => import('./pages/dashboard/PlayerTeamPage').then((m) => ({ default: m.PlayerTeamPage })));
const SearchTeamsPage = lazy(() => import('./pages/dashboard/SearchTeamsPage').then((m) => ({ default: m.SearchTeamsPage })));
const PlayerWalletPage = lazy(() => import('./pages/dashboard/PlayerWalletPage').then((m) => ({ default: m.PlayerWalletPage })));
const PlayerProfilePage = lazy(() => import('./pages/dashboard/PlayerProfilePage').then((m) => ({ default: m.PlayerProfilePage })));
const HelpCenterPage = lazy(() => import('./pages/dashboard/HelpCenterPage').then((m) => ({ default: m.HelpCenterPage })));
const OrgDashboard = lazy(() => import('./pages/organizer/OrgDashboard').then((m) => ({ default: m.OrgDashboard })));
const OrgTournamentsPage = lazy(() => import('./pages/organizer/OrgTournamentsPage').then((m) => ({ default: m.OrgTournamentsPage })));
const CreateTournamentPage = lazy(() => import('./pages/organizer/CreateTournamentPage').then((m) => ({ default: m.CreateTournamentPage })));
const EditTournamentPage = lazy(() => import('./pages/organizer/EditTournamentPage').then((m) => ({ default: m.EditTournamentPage })));
const OrgPayoutsPage = lazy(() => import('./pages/organizer/OrgPayoutsPage').then((m) => ({ default: m.OrgPayoutsPage })));
const OrgSettingsPage = lazy(() => import('./pages/organizer/OrgSettingsPage').then((m) => ({ default: m.OrgSettingsPage })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminTournamentsPage = lazy(() => import('./pages/admin/AdminTournamentsPage').then((m) => ({ default: m.AdminTournamentsPage })));
const AdminOrganizersPage = lazy(() => import('./pages/admin/AdminOrganizersPage').then((m) => ({ default: m.AdminOrganizersPage })));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })));
const AdminFinancePage = lazy(() => import('./pages/admin/AdminFinancePage').then((m) => ({ default: m.AdminFinancePage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })));
const AdminNewsPage = lazy(() => import('./pages/admin/AdminNewsPage').then((m) => ({ default: m.AdminNewsPage })));
const AdminSupportTicketsPage = lazy(() => import('./pages/admin/AdminSupportTicketsPage').then((m) => ({ default: m.AdminSupportTicketsPage })));
const ReferralDashboard = lazy(() => import('./pages/dashboard/ReferralDashboard').then((m) => ({ default: m.ReferralDashboard })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

function LoadingScreen() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;
  return (
    <div className="min-h-screen app-page-bg arena-app flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <BrandLockup
          websiteName={websiteName}
          websiteLogo={websiteLogo}
          className="justify-center"
          logoContainerClassName="h-[2.35rem] w-[8.75rem] sm:w-[10.25rem]"
          textClassName="font-display text-2xl font-bold text-white"
        />
        <div className="w-12 h-12 rounded-xl bg-gold-500/20 border border-gold-500/30 flex items-center justify-center">
          <div className="w-6 h-6 rounded-full border-2 border-gold-500 border-t-transparent animate-spin" />
        </div>
        <p className="text-sm text-slate-500 font-medium">Loading {websiteName}...</p>
      </div>
    </div>
  );
}

function MaintenanceScreen() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;

  return (
    <div className="min-h-screen app-page-bg arena-app flex items-center justify-center px-6">
      <div className="max-w-lg text-center arena-card p-10">
        <BrandLockup
          websiteName={websiteName}
          websiteLogo={websiteLogo}
          className="justify-center"
          logoContainerClassName="h-[3rem] sm:h-[3.25rem] w-[10.75rem] sm:w-[12.5rem]"
          textClassName="font-display text-4xl font-bold text-white"
        />
        <p className="text-gold-400 font-semibold mt-3">Maintenance Mode Enabled</p>
        <p className="text-slate-400 mt-4">
          We are currently performing scheduled updates. Please check back shortly.
        </p>
      </div>
    </div>
  );
}

function getDefaultDashboardPath(role?: string) {
  if (role === 'admin') return '/admin';
  if (role === 'organizer') return '/org/dashboard';
  return '/dashboard';
}

function ProtectedRoute({ children, allowedRoles }: { children: React.ReactNode; allowedRoles?: string[] }) {
  const { user, profile, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/auth/player/login" replace />;
  if (allowedRoles && profile && !allowedRoles.includes(profile.role)) {
    return <Navigate to={getDefaultDashboardPath(profile.role)} replace />;
  }
  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (user) return <Navigate to={getDefaultDashboardPath(profile?.role)} replace />;
  return <>{children}</>;
}

function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const { settings, loading } = useSiteSettings();
  const { profile, loading: authLoading } = useAuth();
  const location = useLocation();

  if (loading || authLoading) return <LoadingScreen />;
  if (!settings.maintenance_mode) return <>{children}</>;

  const adminPathAllowed = location.pathname.startsWith('/auth/admin/login') || location.pathname.startsWith('/auth/admin/register');
  const isAdmin = profile?.role === 'admin';

  if (isAdmin || adminPathAllowed) return <>{children}</>;
  return <MaintenanceScreen />;
}

function AppRoutes() {
  return (
    <MaintenanceGate>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/tournaments" element={<TournamentsPage />} />
        <Route path="/tournaments/:id" element={<TournamentDetailPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/live/:matchId" element={<LiveLeaderboardPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/news" element={<NewsPage />} />
        <Route path="/news/:slug" element={<NewsDetailPage />} />
        <Route path="/blogs" element={<NewsPage />} />
        <Route path="/blogs/:slug" element={<NewsDetailPage />} />
        <Route path="/login" element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        } />
        <Route path="/register" element={
          <PublicOnlyRoute>
            <RegisterPage />
          </PublicOnlyRoute>
        } />
        <Route path="/auth/player/login" element={
          <PublicOnlyRoute>
            <LoginPage intendedRole="player" />
          </PublicOnlyRoute>
        } />
        <Route path="/auth/player/register" element={
          <PublicOnlyRoute>
            <RegisterPage intendedRole="player" />
          </PublicOnlyRoute>
        } />
        <Route path="/auth/organizer/login" element={
          <PublicOnlyRoute>
            <LoginPage intendedRole="organizer" />
          </PublicOnlyRoute>
        } />
        <Route path="/auth/organizer/register" element={
          <PublicOnlyRoute>
            <RegisterPage intendedRole="organizer" />
          </PublicOnlyRoute>
        } />
        <Route path="/auth/admin/login" element={
          <PublicOnlyRoute>
            <LoginPage intendedRole="admin" />
          </PublicOnlyRoute>
        } />
        <Route path="/auth/admin/register" element={
          <PublicOnlyRoute>
            <AdminRegisterPage />
          </PublicOnlyRoute>
        } />
        <Route path="/auth" element={<Navigate to="/auth/player/login" replace />} />
        <Route path="/auth/forgot-password" element={
          <ForgotPasswordPage />
        } />
        <Route path="/auth/reset-password" element={
          <ResetPasswordPage />
        } />

        <Route path="/dashboard" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <PlayerDashboard />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/referrals" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <ReferralDashboard />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/tournaments" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <PlayerTournamentsPage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/team" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <PlayerTeamPage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/search-teams" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <SearchTeamsPage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/wallet" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <PlayerWalletPage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/profile" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <PlayerProfilePage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/help-center" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <HelpCenterPage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard/*" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <Navigate to="/dashboard" replace />
          </ProtectedRoute>
        } />

        <Route path="/org/dashboard" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <OrgDashboard />
          </ProtectedRoute>
        } />
        <Route path="/org/tournaments" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <OrgTournamentsPage />
          </ProtectedRoute>
        } />
        <Route path="/org/tournaments/create" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <CreateTournamentPage />
          </ProtectedRoute>
        } />
        <Route path="/org/tournaments/:id" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <EditTournamentPage />
          </ProtectedRoute>
        } />
        <Route path="/org/tournaments/:matchId/live" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <LiveLeaderboardPage />
          </ProtectedRoute>
        } />
        <Route path="/org/payouts" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <OrgPayoutsPage />
          </ProtectedRoute>
        } />
        <Route path="/org/settings" element={
          <ProtectedRoute allowedRoles={['organizer', 'admin']}>
            <OrgSettingsPage />
          </ProtectedRoute>
        } />

        <Route path="/admin" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminDashboard />
          </ProtectedRoute>
        } />
        <Route path="/admin/tournaments" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminTournamentsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/tenants" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminOrganizersPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/users" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminUsersPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/finance" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminFinancePage />
          </ProtectedRoute>
        } />
        <Route path="/admin/settings" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminSettingsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/news" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminNewsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/support" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminSupportTicketsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/*" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <Navigate to="/admin" replace />
          </ProtectedRoute>
        } />

        <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </MaintenanceGate>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SiteSettingsProvider>
        <NotificationProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </NotificationProvider>
      </SiteSettingsProvider>
    </BrowserRouter>
  );
}
