import { Link } from 'react-router-dom';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { BrandLockup } from './BrandLockup';

export function AppFooter() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-arena-border/70 bg-[#05070d]">
      <div className="max-w-[1320px] mx-auto px-6 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-10">
          <div>
            <BrandLockup
              websiteName={websiteName}
              websiteLogo={websiteLogo}
              logoContainerClassName="h-[2.9rem] sm:h-[3.1rem] w-[10.5rem] sm:w-[12.4rem] md:w-[14rem]"
              textClassName="font-display text-[1.65rem] leading-[0.95] uppercase text-white"
            />
            <p className="text-[13px] text-slate-400 mt-4 max-w-xs leading-[1.6]">
              India&apos;s premier esports tournament platform. Verified lobbies, instant UPI payouts, zero gatekeeping.
            </p>
          </div>

          <div>
            <h4 className="text-[11px] uppercase tracking-[0.22em] text-slate-500 font-mono mb-4">Compete</h4>
            <ul className="space-y-2.5 text-[13px] text-slate-300">
              <li><Link to="/tournaments" className="hover:text-white transition-colors">Browse Tournaments</Link></li>
              <li><Link to="/calendar" className="hover:text-white transition-colors">Esports Calendar</Link></li>
              <li><Link to="/tournaments?game=bgmi" className="hover:text-white transition-colors">BGMI</Link></li>
              <li><Link to="/tournaments?game=freefire" className="hover:text-white transition-colors">Free Fire</Link></li>
              <li><Link to="/leaderboard" className="hover:text-white transition-colors">Leaderboard</Link></li>
              <li><Link to="/news" className="hover:text-white transition-colors">News</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-[11px] uppercase tracking-[0.22em] text-slate-500 font-mono mb-4">Organize</h4>
            <ul className="space-y-2.5 text-[13px] text-slate-300">
              <li><Link to="/auth/organizer/register" className="hover:text-white transition-colors">Host Console</Link></li>
              <li><Link to="/org/tournaments/create" className="hover:text-white transition-colors">Bracket Builder</Link></li>
              <li><Link to="/org/payouts" className="hover:text-white transition-colors">Prize Splits</Link></li>
              <li><Link to="/org/settings" className="hover:text-white transition-colors">Cashfree Integration</Link></li>
              <li><Link to="/admin/settings" className="hover:text-white transition-colors">Platform Settings</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-[11px] uppercase tracking-[0.22em] text-slate-500 font-mono mb-4">Company</h4>
            <ul className="space-y-2.5 text-[13px] text-slate-300">
              <li><Link to="/about" className="hover:text-white transition-colors">About</Link></li>
              <li><Link to="/news" className="hover:text-white transition-colors">Press</Link></li>
              <li><Link to="/dashboard/help-center" className="hover:text-white transition-colors">Help Center</Link></li>
              <li><Link to="/contact" className="hover:text-white transition-colors">Contact</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-arena-border/80 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-600 font-mono">
            © {year} {websiteName.toUpperCase()} · INDIA
          </p>
          <div className="flex items-center gap-6 text-[11px] uppercase tracking-[0.2em] text-slate-500 font-mono">
            <Link to="/terms" className="hover:text-slate-300 transition-colors">Terms</Link>
            <Link to="/privacy" className="hover:text-slate-300 transition-colors">Privacy</Link>
            <Link to="/fair-play" className="hover:text-slate-300 transition-colors">Fair Play</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
