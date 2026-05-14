import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Gamepad2,
  HelpCircle,
  Info,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Newspaper,
  Settings,
  ShieldCheck,
  Skull,
  TicketPercent,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { notificationsApi } from '../../lib/api';
import type { Notification as AppNotification } from '../../types/database';
import { Badge } from '../ui/Badge';
import { Skeleton } from '../ui/Skeleton';
import { PushNotificationControl } from '../pwa/PushNotificationControl';
import { BrandLockup } from './BrandLockup';

function getNotificationIcon(type: AppNotification['type']) {
  switch (type) {
    case 'success':
      return <CheckCircle2 size={15} className="text-success-400" />;
    case 'warning':
      return <AlertTriangle size={15} className="text-warning-400" />;
    case 'elimination':
      return <Skull size={15} className="text-danger-400" />;
    case 'prize':
      return <Trophy size={15} className="text-gold-400" />;
    case 'tournament':
      return <Gamepad2 size={15} className="text-gold-400" />;
    default:
      return <Info size={15} className="text-cyan-400" />;
  }
}

function formatNotificationTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function Navbar() {
  const { user, profile, signOut } = useAuth();
  const { settings } = useSiteSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setNotificationsLoading(true);

    try {
      const payload = await notificationsApi.list(25);
      setNotifications(payload.results);
      setUnreadCount(payload.unread_count);
    } catch {
      // Keep previous notifications if request fails.
    } finally {
      setNotificationsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      setNotificationsOpen(false);
      return;
    }

    void loadNotifications();
  }, [user, loadNotifications]);

  useEffect(() => {
    setMenuOpen(false);
    setProfileOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [profile?.avatar_url]);

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const handleToggleNotifications = () => {
    const nextState = !notificationsOpen;
    setNotificationsOpen(nextState);
    setProfileOpen(false);
    if (nextState) {
      void loadNotifications();
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;

    try {
      await notificationsApi.markAllRead();
      setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    } catch {
      // Ignore transient failures and keep dropdown interactive.
    }
  };

  const handleMarkNotificationRead = async (notification: AppNotification) => {
    if (notification.is_read) return;

    try {
      await notificationsApi.markRead(notification.id);
      setNotifications((prev) => prev.map((item) => (
        item.id === notification.id ? { ...item, is_read: true } : item
      )));
      setUnreadCount((prev) => Math.max(prev - 1, 0));
    } catch {
      // Ignore transient failures and keep dropdown interactive.
    }
  };

  const navLinks = [
    { label: 'About', path: '/about', icon: Info },
    { label: 'Tournaments', path: '/tournaments', icon: Trophy },
    { label: 'Calendar', path: '/calendar', icon: CalendarDays },
    { label: 'Leaderboards', path: '/leaderboard', icon: BarChart3 },
    { label: 'Contact', path: '/contact', icon: HelpCircle },
    { label: 'News', path: '/news', icon: Newspaper },
  ];

  const isActive = (path: string) => location.pathname.startsWith(path);
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = typeof settings.website_logo === 'string' ? settings.website_logo.trim() : '';
  const avatarUrl = typeof profile?.avatar_url === 'string' ? profile.avatar_url.trim() : '';
  const showAvatarImage = avatarUrl.length > 0 && !avatarLoadFailed;

  return (
    <nav className="fixed top-0 left-0 right-0 z-40 bg-[linear-gradient(180deg,rgba(11,14,20,0.96),rgba(10,12,18,0.92))] backdrop-blur-xl border-b border-arena-border/90 shadow-[0_14px_36px_-26px_rgba(0,0,0,0.9)]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-16">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center flex-shrink-0">
              <BrandLockup
                websiteName={websiteName}
                websiteLogo={websiteLogo}
                logoContainerClassName="h-[2.9rem] sm:h-[3.15rem] md:h-[3.35rem] w-[10.75rem] sm:w-[12.85rem] md:w-[15.25rem]"
                textClassName="arena-brand-title"
              />
            </Link>

            <div className="hidden md:flex items-center gap-1">
              {navLinks.map((link) => (
                <Link
                  key={link.path}
                  to={link.path}
                  className={`
                    arena-nav-link
                    ${isActive(link.path) ? 'arena-nav-link-active' : 'arena-nav-link-idle'}
                  `}
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <>
                {(profileOpen || notificationsOpen) && (
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => {
                      setProfileOpen(false);
                      setNotificationsOpen(false);
                    }}
                  />
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={handleToggleNotifications}
                    aria-label="View notifications"
                    aria-haspopup="menu"
                    aria-expanded={notificationsOpen}
                    aria-controls="navbar-notification-menu"
                    className="relative p-2 rounded-lg border border-transparent text-slate-400 hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70"
                  >
                    <Bell size={20} />
                    {unreadCount > 0 && (
                      <>
                        <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-danger-500 rounded-full" />
                        <span className="sr-only">{unreadCount} unread notifications</span>
                      </>
                    )}
                  </button>

                  {notificationsOpen && (
                    <div
                      id="navbar-notification-menu"
                      className="sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[23rem] fixed top-[60px] left-2 right-2 w-auto arena-card border border-arena-border/95 shadow-modal z-20 overflow-hidden animate-slide-in-up motion-reduce:animate-none"
                    >
                      <div className="px-4 py-3 border-b border-arena-border flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-white">Notifications</p>
                          <p className="text-2xs text-slate-500">Stay updated with latest activity</p>
                        </div>
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          disabled={unreadCount === 0}
                          className="text-xs font-medium text-gold-400 hover:text-gold-300 disabled:text-slate-600 disabled:cursor-not-allowed"
                        >
                          Mark all read
                        </button>
                      </div>

                      <div className="px-4 py-3 border-b border-arena-border/70">
                        <PushNotificationControl />
                      </div>

                      <div className="max-h-80 overflow-y-auto">
                        {notificationsLoading && notifications.length === 0 ? (
                          <div className="px-4 py-4 space-y-3" aria-busy="true">
                            {Array.from({ length: 3 }).map((_, i) => (
                              <div key={i} className="flex items-start gap-3">
                                <Skeleton height={30} width={30} rounded="full" />
                                <div className="flex-1 space-y-2">
                                  <Skeleton height={12} width="85%" />
                                  <Skeleton height={10} width="55%" />
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : notifications.length === 0 ? (
                          <div className="px-4 py-6 text-sm text-slate-500">No notifications yet.</div>
                        ) : (
                          <ul className="divide-y divide-arena-border/70">
                            {notifications.map((notification) => (
                              <li key={notification.id}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleMarkNotificationRead(notification);
                                  }}
                                  className={`
                                    w-full text-left px-4 py-3 transition-colors
                                    ${notification.is_read
                                      ? 'bg-transparent hover:bg-arena-hover/60'
                                      : 'bg-danger-500/5 hover:bg-danger-500/10'}
                                  `}
                                >
                                  <div className="flex items-start gap-2.5">
                                    <span className="mt-0.5 flex-shrink-0">
                                      {getNotificationIcon(notification.type)}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2">
                                        <p className="text-sm font-semibold text-white truncate">{notification.title}</p>
                                        {!notification.is_read && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-2xs font-semibold uppercase tracking-wide">
                                            New
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{notification.message}</p>
                                      <p className="text-2xs text-slate-500 mt-1">{formatNotificationTime(notification.created_at)}</p>
                                    </div>
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(!profileOpen);
                      setNotificationsOpen(false);
                    }}
                    aria-haspopup="menu"
                    aria-expanded={profileOpen}
                    aria-label="Open profile menu"
                    className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-arena-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70"
                  >
                    {showAvatarImage ? (
                      <img
                        src={avatarUrl}
                        alt={`${profile?.username ?? 'User'} avatar`}
                        className="w-8 h-8 rounded-lg object-cover border border-arena-border/80"
                        onError={() => setAvatarLoadFailed(true)}
                      />
                    ) : (
                      <div className="w-8 h-8 arena-chamfer bg-gradient-to-br from-gold-500 to-gold-300 border border-gold-300/40 flex items-center justify-center text-arena-bg font-bold text-sm">
                        {profile?.username?.[0]?.toUpperCase() ?? 'U'}
                      </div>
                    )}
                    <div className="hidden sm:block text-left">
                      <p className="text-sm font-semibold text-white leading-none">
                        {profile?.username ?? 'Player'}
                      </p>
                      <p className="text-2xs text-slate-500 capitalize">{profile?.role ?? 'player'}</p>
                    </div>
                    <ChevronDown size={14} className="text-slate-500 hidden sm:block" />
                  </button>

                  {profileOpen && (
                    <div className="absolute right-0 top-full mt-2 w-56 arena-card border border-arena-border/95 shadow-modal z-20 overflow-hidden animate-slide-in-up">
                      <div className="px-4 py-3 border-b border-arena-border">
                        <p className="text-sm font-semibold text-white">{profile?.username}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <Badge variant={profile?.role === 'organizer' ? 'cyan' : 'gold'} size="sm">
                            {profile?.role ?? 'player'}
                          </Badge>
                          <span className="text-xs text-slate-500">
                            ₹{((profile?.wallet_balance ?? 0) / 100).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <div className="py-1">
                        {/* Role-based dashboard links — desktop only */}
                        <div className="hidden md:block">
                        {profile && (profile.role === 'player' || profile.role === 'captain') && (
                          <>
                            {[
                              { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
                              { label: 'My Tournaments', path: '/dashboard/tournaments', icon: Trophy },
                              { label: 'My Team', path: '/dashboard/team', icon: Users },
                              { label: 'Wallet', path: '/dashboard/wallet', icon: Wallet },
                              { label: 'Achievements', path: '/dashboard/achievements', icon: Award },
                              { label: 'Profile & Settings', path: '/dashboard/profile', icon: Settings },
                            ].map(({ label, path, icon: Icon }) => (
                              <Link key={path} to={path}
                                onClick={() => setProfileOpen(false)}
                                className="flex items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:text-white hover:bg-arena-hover transition-colors"
                              >
                                <Icon size={15} className="text-slate-500" />
                                {label}
                              </Link>
                            ))}
                          </>
                        )}

                        {profile?.role === 'organizer' && (
                          <>
                            {[
                              { label: 'Dashboard', path: '/org/dashboard', icon: LayoutDashboard },
                              { label: 'Tournaments', path: '/org/tournaments', icon: Trophy },
                              { label: 'Payouts', path: '/org/payouts', icon: Wallet },
                              { label: 'Settings', path: '/org/settings', icon: Settings },
                            ].map(({ label, path, icon: Icon }) => (
                              <Link key={path} to={path}
                                onClick={() => setProfileOpen(false)}
                                className="flex items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:text-white hover:bg-arena-hover transition-colors"
                              >
                                <Icon size={15} className="text-slate-500" />
                                {label}
                              </Link>
                            ))}
                          </>
                        )}

                        {profile?.role === 'admin' && (
                          <>
                            {[
                              { label: 'Dashboard', path: '/admin', icon: LayoutDashboard },
                              { label: 'Tournaments', path: '/admin/tournaments', icon: Trophy },
                              { label: 'Users', path: '/admin/users', icon: Users },
                              { label: 'Finance', path: '/admin/finance', icon: Wallet },
                              { label: 'Notifications', path: '/admin/notifications', icon: Bell },
                              { label: 'Promo Codes', path: '/admin/promo-codes', icon: TicketPercent },
                              { label: 'Promo Emails', path: '/admin/promotional-emails', icon: Mail },
                              { label: 'Settings', path: '/admin/settings', icon: Settings },
                            ].map(({ label, path, icon: Icon }) => (
                              <Link key={path} to={path}
                                onClick={() => setProfileOpen(false)}
                                className="flex items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:text-white hover:bg-arena-hover transition-colors"
                              >
                                <Icon size={15} className="text-slate-500" />
                                {label}
                              </Link>
                            ))}
                          </>
                        )}

                        </div>{/* end hidden md:block */}
                        <div className="border-t border-arena-border/60 mt-1 pt-1 hidden md:block">
                          <button
                            type="button"
                            onClick={handleSignOut}
                            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-danger-400 hover:bg-danger-500/10 transition-colors"
                          >
                            <LogOut size={16} />
                            Sign Out
                          </button>
                        </div>
                        {/* Sign Out — mobile only */}
                        <div className="md:hidden">
                          <button
                            type="button"
                            onClick={handleSignOut}
                            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-danger-400 hover:bg-danger-500/10 transition-colors"
                          >
                            <LogOut size={16} />
                            Sign Out
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/auth/player/login"
                  className="hidden sm:block px-4 py-2 text-[0.82rem] font-medium text-slate-300 border border-transparent arena-chamfer hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors uppercase tracking-[0.06em]"
                >
                  Sign In
                </Link>
                <Link
                  to="/auth/player/register"
                  className="px-4 py-2 text-[0.82rem] font-bold bg-gradient-to-r from-gold-500 to-gold-300 border border-gold-300/40 text-arena-bg arena-chamfer transition-colors shadow-[0_12px_28px_-16px_rgba(176,219,44,0.9)] hover:brightness-105 uppercase tracking-[0.06em]"
                >
                  Join Now
                </Link>
              </div>
            )}

            <button
              type="button"
              className="md:hidden p-2 rounded-lg border border-transparent text-slate-400 hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-menu"
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div id="mobile-nav-menu" className="md:hidden border-t border-arena-border/90 py-3 animate-slide-in-up motion-reduce:animate-none">

            {/* Public nav links */}
            <div className="mb-1">
              {navLinks.map((link) => {
                const LinkIcon = link.icon;
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    onClick={() => setMenuOpen(false)}
                    className="group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-300 border border-transparent hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center text-slate-300 transition-colors group-hover:text-gold-300">
                      <LinkIcon size={16} strokeWidth={1.9} />
                    </span>
                    <span>{link.label}</span>
                  </Link>
                );
              })}
            </div>

            {/* Authenticated: role-based dashboard links */}
            {user && profile && (
              <div className="border-t border-arena-border/60 pt-2 mt-1">
                <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                  {profile.role === 'admin' ? 'Admin Panel' : profile.role === 'organizer' ? 'Organizer' : 'My Account'}
                </p>

                {/* Player & Captain links */}
                {(profile.role === 'player' || profile.role === 'captain') && (
                  <>
                    {[
                      { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
                      { label: 'My Tournaments', path: '/dashboard/tournaments', icon: Trophy },
                      { label: 'My Team', path: '/dashboard/team', icon: Users },
                      { label: 'Find Teams', path: '/dashboard/search-teams', icon: Gamepad2 },
                      { label: 'Wallet', path: '/dashboard/wallet', icon: Wallet },
                      { label: 'Referrals', path: '/dashboard/referrals', icon: CreditCard },
                      { label: 'Achievements', path: '/dashboard/achievements', icon: Award },
                      { label: 'Profile & Settings', path: '/dashboard/profile', icon: Settings },
                      { label: 'Help Center', path: '/dashboard/help-center', icon: HelpCircle },
                    ].map(({ label, path, icon: Icon }) => (
                      <Link key={path} to={path} onClick={() => setMenuOpen(false)}
                        className="group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-300 border border-transparent hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-slate-300 group-hover:text-gold-300 transition-colors"><Icon size={16} strokeWidth={1.9} /></span>
                        <span>{label}</span>
                      </Link>
                    ))}
                  </>
                )}

                {/* Organizer links */}
                {profile.role === 'organizer' && (
                  <>
                    {[
                      { label: 'Dashboard', path: '/org/dashboard', icon: LayoutDashboard },
                      { label: 'Tournaments', path: '/org/tournaments', icon: Trophy },
                      { label: 'Payouts', path: '/org/payouts', icon: Wallet },
                      { label: 'Settings', path: '/org/settings', icon: Settings },
                    ].map(({ label, path, icon: Icon }) => (
                      <Link key={path} to={path} onClick={() => setMenuOpen(false)}
                        className="group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-300 border border-transparent hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-slate-300 group-hover:text-gold-300 transition-colors"><Icon size={16} strokeWidth={1.9} /></span>
                        <span>{label}</span>
                      </Link>
                    ))}
                  </>
                )}

                {/* Admin links */}
                {profile.role === 'admin' && (
                  <>
                    {[
                      { label: 'Dashboard', path: '/admin', icon: LayoutDashboard },
                      { label: 'Tournaments', path: '/admin/tournaments', icon: Trophy },
                      { label: 'Users', path: '/admin/users', icon: Users },
                      { label: 'Organizers', path: '/admin/tenants', icon: ShieldCheck },
                      { label: 'Finance', path: '/admin/finance', icon: Wallet },
                      { label: 'Notifications', path: '/admin/notifications', icon: Bell },
                      { label: 'Promo Codes', path: '/admin/promo-codes', icon: TicketPercent },
                      { label: 'Promo Emails', path: '/admin/promotional-emails', icon: Mail },
                      { label: 'News', path: '/admin/news', icon: Newspaper },
                      { label: 'Support', path: '/admin/support', icon: HelpCircle },
                      { label: 'Settings', path: '/admin/settings', icon: Settings },
                    ].map(({ label, path, icon: Icon }) => (
                      <Link key={path} to={path} onClick={() => setMenuOpen(false)}
                        className="group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-300 border border-transparent hover:text-white hover:bg-white/[0.03] hover:border-white/10 transition-colors">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-slate-300 group-hover:text-gold-300 transition-colors"><Icon size={16} strokeWidth={1.9} /></span>
                        <span>{label}</span>
                      </Link>
                    ))}
                  </>
                )}

              </div>
            )}

            {/* Not logged in: show auth buttons */}
            {!user && (
              <div className="border-t border-arena-border/60 pt-3 mt-1 flex flex-col gap-2 px-1">
                <Link to="/login" onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-center px-4 py-2.5 rounded-lg text-sm font-semibold text-white border border-arena-border hover:bg-white/[0.04] transition-colors">
                  Sign In
                </Link>
                <Link to="/auth/player/register" onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-center px-4 py-2.5 rounded-lg text-sm font-bold text-arena-bg bg-gold-400 hover:bg-gold-300 transition-colors">
                  Join Now
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}
