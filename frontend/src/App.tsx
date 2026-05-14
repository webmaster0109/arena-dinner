import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import gsap from 'gsap';
import { pageVariants } from './lib/motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { SiteSettingsProvider, useSiteSettings } from './context/SiteSettingsContext';
import { BrandLockup } from './components/layout/BrandLockup';
import { PwaInstallPrompt } from './components/pwa/PwaInstallPrompt';
import { SeoMeta } from './components/seo/SeoMeta';
import { Skeleton } from './components/ui/Skeleton';

const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const TournamentsPage = lazy(() => import('./pages/TournamentsPage').then((m) => ({ default: m.TournamentsPage })));
const EsportsCalendarPage = lazy(() => import('./pages/EsportsCalendarPage').then((m) => ({ default: m.EsportsCalendarPage })));
const TournamentDetailPage = lazy(() => import('./pages/TournamentDetailPage').then((m) => ({ default: m.TournamentDetailPage })));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })));
const LiveLeaderboardPage = lazy(() => import('./pages/LiveLeaderboardPage').then((m) => ({ default: m.LiveLeaderboardPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const NewsPage = lazy(() => import('./pages/NewsPage').then((m) => ({ default: m.NewsPage })));
const NewsDetailPage = lazy(() => import('./pages/NewsDetailPage').then((m) => ({ default: m.NewsDetailPage })));
const ContactPage = lazy(() => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const TermsPage = lazy(() => import('./pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const FairPlayPage = lazy(() => import('./pages/FairPlayPage').then((m) => ({ default: m.FairPlayPage })));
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
const AchievementsPage = lazy(() => import('./pages/dashboard/AchievementsPage').then((m) => ({ default: m.AchievementsPage })));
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
const AdminPromoCodesPage = lazy(() => import('./pages/admin/AdminPromoCodesPage').then((m) => ({ default: m.AdminPromoCodesPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })));
const AdminNewsPage = lazy(() => import('./pages/admin/AdminNewsPage').then((m) => ({ default: m.AdminNewsPage })));
const AdminSupportTicketsPage = lazy(() => import('./pages/admin/AdminSupportTicketsPage').then((m) => ({ default: m.AdminSupportTicketsPage })));
const AdminPromotionalEmailsPage = lazy(() => import('./pages/admin/AdminPromotionalEmailsPage').then((m) => ({ default: m.AdminPromotionalEmailsPage })));
const AdminNotificationsPage = lazy(() => import('./pages/admin/AdminNotificationsPage').then((m) => ({ default: m.AdminNotificationsPage })));
const ReferralDashboard = lazy(() => import('./pages/dashboard/ReferralDashboard').then((m) => ({ default: m.ReferralDashboard })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
const Arena3DPage = lazy(() => import('./pages/Arena3DPage').then((m) => ({ default: m.Arena3DPage })));

/* ── Initial app loader — GSAP counter + slide-up exit ───────────────────── */
function AppLoader({ onDone }: { onDone: () => void }) {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const loaderRef = useRef<HTMLDivElement>(null);
  const numRef    = useRef<HTMLSpanElement>(null);
  const barRef    = useRef<HTMLDivElement>(null);
  const nameRef   = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loader = loaderRef.current;
    const num    = numRef.current;
    const bar    = barRef.current;
    const name   = nameRef.current;
    if (!loader || !num || !bar || !name) return;

    const tl = gsap.timeline({
      onComplete: () => {
        gsap.to(loader, {
          yPercent: -100,
          duration: 0.9,
          ease: 'power3.inOut',
          delay: 0.15,
          onComplete: () => {
            loader.style.display = 'none';
            onDone();
          },
        });
      },
    });

    /* name reveal */
    tl.fromTo(name, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' });

    /* count up 0 → 100 */
    const obj = { v: 0 };
    tl.to(obj, {
      v: 100,
      duration: 1.6,
      ease: 'power2.inOut',
      onUpdate() {
        if (num) num.textContent = `${Math.round(obj.v)}%`;
        if (bar) bar.style.transform = `scaleX(${obj.v / 100})`;
      },
    }, 0.1);
  }, [onDone, websiteName]);

  return (
    <div
      ref={loaderRef}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: '#0c0c0c',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        willChange: 'transform',
      }}
    >
      {/* brand name */}
      <div ref={nameRef} style={{ opacity: 0, marginBottom: 24 }}>
        <BrandLockup
          websiteName={websiteName}
          websiteLogo={settings.website_logo}
          className="justify-center"
          logoContainerClassName="h-[2rem] w-[8rem]"
          textClassName="font-display text-2xl font-bold text-white"
        />
      </div>

      {/* percentage */}
      <span
        ref={numRef}
        style={{
          fontSize: 'clamp(4rem,14vw,9rem)',
          fontWeight: 900,
          lineHeight: 1,
          color: '#fff',
          fontVariantNumeric: 'tabular-nums',
          letterSpacing: '-0.02em',
        }}
      >
        0%
      </span>

      <div
        className="skeleton-shimmer"
        style={{ width: 148, height: 10, borderRadius: 999, marginTop: 18 }}
        aria-hidden="true"
      />

      {/* progress bar */}
      <div style={{
        position: 'absolute', bottom: 0, left: 0, right: 0,
        height: 3, background: 'rgba(255,255,255,.08)',
      }}>
        <div
          ref={barRef}
          style={{
            height: '100%',
            background: '#c8f03a',
            transformOrigin: 'left',
            transform: 'scaleX(0)',
          }}
        />
      </div>
    </div>
  );
}

/* ── Route-level suspense spinner (fast fallback, not the full loader) ────── */
function LoadingScreen() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  return (
    <div className="min-h-screen app-page-bg arena-app flex items-center justify-center" aria-busy="true" aria-label={`Loading ${websiteName}`}>
      <div className="arena-card p-6 w-[min(22rem,calc(100vw-2rem))] space-y-4">
        <div className="flex items-center gap-3">
          <Skeleton height={44} width={44} />
          <div className="flex-1 space-y-2">
            <Skeleton height={16} width="70%" />
            <Skeleton height={10} width="45%" />
          </div>
        </div>
        <Skeleton height={4} className="w-full" rounded="none" />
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

function RouteSeoDefaults() {
  const location = useLocation();
  const pathname = location.pathname;

  if (pathname.startsWith('/news')) {
    return null;
  }

  let title = 'ArenaDinner';
  let description = 'Discover esports tournaments, public calendars, leaderboards, news, game guides, recaps, and player stories.';

  if (pathname.startsWith('/tournaments')) {
    title = 'Esports Tournaments';
    description = 'Browse upcoming esports tournaments with entry fees, prize pools, live standings, and registration details.';
  } else if (pathname.startsWith('/calendar')) {
    title = 'Esports Calendar';
    description = 'Track upcoming esports tournaments by game, mode, date, registration deadline, entry fee, and prize pool.';
  } else if (pathname.startsWith('/leaderboard')) {
    title = 'Leaderboards';
    description = 'Follow esports tournament leaderboards, team rankings, match results, and live scoring.';
  } else if (pathname.startsWith('/news')) {
    title = 'Esports News';
    description = 'Read esports news, game guides, tournament recaps, winner interviews, and competitive updates.';
  } else if (pathname.startsWith('/about')) {
    title = 'About';
    description = 'Learn about ArenaDinner and its esports tournament platform.';
  } else if (pathname.startsWith('/contact')) {
    title = 'Contact';
    description = 'Contact the ArenaDinner esports platform support and operations team.';
  }

  return (
    <SeoMeta
      title={title}
      description={description}
      canonicalUrl={`${window.location.origin}${pathname}`}
    />
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  return (
    <>
      <RouteSeoDefaults />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          variants={pageVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          style={{ minHeight: '100%' }}
        >
          <Routes location={location}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/arena3d" element={<Arena3DPage />} />
          <Route path="/tournaments" element={<TournamentsPage />} />
          <Route path="/calendar" element={<EsportsCalendarPage />} />
          <Route path="/tournaments/:id" element={<TournamentDetailPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/live/:matchId" element={<LiveLeaderboardPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/news" element={<NewsPage />} />
        <Route path="/news/:slug" element={<NewsDetailPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/blogs" element={<NewsPage />} />
        <Route path="/blogs/:slug" element={<NewsDetailPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/fair-play" element={<FairPlayPage />} />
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
        <Route path="/dashboard/achievements" element={
          <ProtectedRoute allowedRoles={['player', 'captain']}>
            <AchievementsPage />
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
        <Route path="/admin/promo-codes" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminPromoCodesPage />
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
        <Route path="/admin/notifications" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminNotificationsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/promotional-emails" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminPromotionalEmailsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/*" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <Navigate to="/admin" replace />
          </ProtectedRoute>
        } />

          <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </motion.div>
      </AnimatePresence>
    </>
  );
}

function AppRoutes() {
  return (
    <MaintenanceGate>
      <Suspense fallback={<LoadingScreen />}>
        <AnimatedRoutes />
      </Suspense>
    </MaintenanceGate>
  );
}

function AppInner() {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <AppLoader onDone={() => setLoaded(true)} />}
      <div style={{ opacity: loaded ? 1 : 0, transition: 'opacity 0.4s ease' }}>
        <AppRoutes />
        <PwaInstallPrompt />
      </div>
    </>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 1,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SiteSettingsProvider>
          <NotificationProvider>
            <AuthProvider>
              <AppInner />
            </AuthProvider>
          </NotificationProvider>
        </SiteSettingsProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
