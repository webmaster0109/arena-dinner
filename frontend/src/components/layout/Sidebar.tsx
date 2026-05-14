import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Trophy, Users, Wallet, Settings,
  Plus, BarChart3, ShieldCheck, Building2, Swords, ChevronRight, Gift, Newspaper, LifeBuoy, Search, PanelLeftClose, PanelLeftOpen, Mail, Bell, Award, TicketPercent
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface NavItem {
  label: string;
  path: string;
  icon: React.ReactNode;
  badge?: string;
}

interface SidebarProps {
  collapsed?: boolean;
  onToggle?: () => void;
}

export function Sidebar({ collapsed = false, onToggle }: SidebarProps) {
  const { profile } = useAuth();
  const location = useLocation();
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const role = profile?.role ?? 'player';
  const avatarUrl = typeof profile?.avatar_url === 'string' ? profile.avatar_url.trim() : '';
  const showAvatarImage = avatarUrl.length > 0 && !avatarLoadFailed;

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [profile?.avatar_url]);

  const playerNav: NavItem[] = [
    { label: 'Overview', path: '/dashboard', icon: <LayoutDashboard size={18} /> },
    { label: 'My Tournaments', path: '/dashboard/tournaments', icon: <Trophy size={18} /> },
    { label: 'My Team', path: '/dashboard/team', icon: <Users size={18} /> },
    { label: 'Search Teams', path: '/dashboard/search-teams', icon: <Search size={18} /> },
    { label: 'Wallet', path: '/dashboard/wallet', icon: <Wallet size={18} /> },
    { label: 'Referral', path: '/dashboard/referrals', icon: <Gift size={18} /> },
    { label: 'Achievements', path: '/dashboard/achievements', icon: <Award size={18} /> },
    { label: 'Help & Support', path: '/dashboard/help-center', icon: <LifeBuoy size={18} /> },
    { label: 'Profile', path: '/dashboard/profile', icon: <Settings size={18} /> },
  ];

  const organizerNav: NavItem[] = [
    { label: 'Overview', path: '/org/dashboard', icon: <LayoutDashboard size={18} /> },
    { label: 'Tournaments', path: '/org/tournaments', icon: <Trophy size={18} /> },
    { label: 'Create Tournament', path: '/org/tournaments/create', icon: <Plus size={18} /> },
    { label: 'Payouts', path: '/org/payouts', icon: <Wallet size={18} /> },
    { label: 'Org Settings', path: '/org/settings', icon: <Building2 size={18} /> },
  ];

  const adminNav: NavItem[] = [
    { label: 'Overview', path: '/admin', icon: <LayoutDashboard size={18} /> },
    { label: 'Tournaments', path: '/admin/tournaments', icon: <Trophy size={18} /> },
    { label: 'Organizers', path: '/admin/tenants', icon: <Building2 size={18} /> },
    { label: 'Users', path: '/admin/users', icon: <Users size={18} /> },
    { label: 'News', path: '/admin/news', icon: <Newspaper size={18} /> },
    { label: 'Notifications', path: '/admin/notifications', icon: <Bell size={18} /> },
    { label: 'Support Tickets', path: '/admin/support', icon: <LifeBuoy size={18} /> },
    { label: 'Finance', path: '/admin/finance', icon: <BarChart3 size={18} /> },
    { label: 'Promo Codes', path: '/admin/promo-codes', icon: <TicketPercent size={18} /> },
    { label: 'Promo Emails', path: '/admin/promotional-emails', icon: <Mail size={18} /> },
    { label: 'Settings', path: '/admin/settings', icon: <ShieldCheck size={18} /> },
  ];

  const navItems = role === 'admin' ? adminNav : role === 'organizer' ? organizerNav : playerNav;
  const walletLink = role === 'organizer' ? '/org/payouts' : role === 'admin' ? '/admin/finance' : '/dashboard/wallet';

  const isActive = (path: string) => {
    if (path === '/dashboard' || path === '/org/dashboard' || path === '/admin') {
      return location.pathname === path;
    }
    return location.pathname.startsWith(path);
  };

  return (
    <aside className={`${collapsed ? 'w-[78px]' : 'w-60'} flex-shrink-0 bg-[linear-gradient(180deg,rgba(16,21,32,0.98),rgba(12,16,25,0.98))] border-r border-arena-border/90 shadow-[20px_0_42px_-34px_rgba(0,0,0,0.92)] flex flex-col min-h-0 transition-[width] duration-200 motion-reduce:transition-none`}>
      <div className={`p-4 border-b border-arena-border/80 ${collapsed ? 'px-2' : ''}`}>
        <div className={`flex items-center ${collapsed ? 'flex-col gap-2 justify-center' : 'gap-3'}`}>
          {showAvatarImage ? (
            <img
              src={avatarUrl}
              alt={`${profile?.username ?? 'User'} avatar`}
              className="w-10 h-10 rounded-lg object-cover border border-arena-border/80 shadow-[0_8px_20px_-10px_rgba(0,0,0,0.9)] flex-shrink-0"
              onError={() => setAvatarLoadFailed(true)}
            />
          ) : (
            <div className="w-10 h-10 arena-chamfer bg-gradient-to-br from-gold-500 to-gold-300 border border-gold-300/45 flex items-center justify-center text-[#111723] font-bold shadow-[0_8px_20px_-10px_rgba(176,219,44,0.9)] flex-shrink-0">
              {profile?.username?.[0]?.toUpperCase() ?? 'U'}
            </div>
          )}
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate tracking-wide">{profile?.username ?? 'Player'}</p>
              <p className="text-2xs text-slate-500 capitalize flex items-center gap-1.5">
                <Swords size={10} />
                {role}
              </p>
            </div>
          )}
        </div>
        <div className={`mt-3 flex ${collapsed ? 'justify-center' : 'justify-end'}`}>
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg border border-arena-border text-slate-400 hover:text-white hover:border-slate-500 transition-colors"
          >
            {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
        </div>
      </div>

      <nav className={`flex-1 overflow-y-auto ${collapsed ? 'p-2' : 'p-3'}`}>
        <div className="space-y-0.5">
          {navItems.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              title={collapsed ? item.label : undefined}
              className={`
                flex items-center arena-chamfer text-sm font-semibold
                transition-colors duration-150 motion-reduce:transition-none group border
                ${collapsed ? 'justify-center px-0 py-2.5' : 'gap-3 px-3 py-2.5'}
                ${isActive(item.path)
                  ? 'bg-gradient-to-r from-gold-500/18 to-gold-500/8 text-gold-300 border-gold-500/30'
                  : 'text-slate-400 hover:text-white bg-transparent border-transparent hover:border-white/10 hover:bg-white/[0.03]'
                }
              `}
            >
              <span className={isActive(item.path) ? 'text-gold-300' : 'text-slate-500 group-hover:text-slate-300'}>
                {item.icon}
              </span>
              {!collapsed && <span className="flex-1">{item.label}</span>}
              {!collapsed && isActive(item.path) && (
                <ChevronRight size={14} className="text-gold-400" />
              )}
            </Link>
          ))}
        </div>
      </nav>

      {collapsed ? (
        <div className="p-2 border-t border-arena-border/80">
          <Link
            to={walletLink}
            title="Wallet"
            className="w-full h-10 arena-chamfer border border-arena-border text-slate-400 hover:text-white hover:border-gold-500/40 hover:bg-white/[0.03] transition-colors inline-flex items-center justify-center"
          >
            <Wallet size={18} />
          </Link>
        </div>
      ) : (
        <div className="p-4 border-t border-arena-border/80">
          <div className="arena-card p-3 border border-arena-border/90">
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wide">Wallet Balance</p>
            <p className="text-lg font-bold text-white mt-0.5">
              ₹{((profile?.wallet_balance ?? 0) / 100).toLocaleString()}
            </p>
            <Link
              to={walletLink}
              className="text-xs text-gold-300 hover:text-gold-200 font-semibold mt-1 block"
            >
              {role === 'organizer' ? 'View payouts →' : role === 'admin' ? 'View finance →' : 'Add funds →'}
            </Link>
          </div>
        </div>
      )}
    </aside>
  );
}
