import { Link } from 'react-router-dom';
import { useSiteSettings } from '../../context/SiteSettingsContext';

function splitBrand(name: string) {
  const value = name.trim();
  if (!value) return { first: 'Arena', accent: 'Dinner' };
  const parts = value.split(/\s+/);
  if (parts.length === 1) return { first: parts[0], accent: '' };
  return {
    first: parts.slice(0, -1).join(' '),
    accent: parts[parts.length - 1],
  };
}

export function AppFooter() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const year = new Date().getFullYear();
  const brand = splitBrand(websiteName);

  return (
    <footer className="border-t border-arena-border/70 bg-[#05070d]">
      <div className="max-w-[1320px] mx-auto px-6 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-10">
          <div>
            <p className="font-display text-[1.65rem] leading-[0.95] uppercase text-white">
              {brand.first}
              {brand.accent ? <span className="text-gold-400"> {brand.accent}</span> : null}
            </p>
            <p className="text-[13px] text-slate-400 mt-4 max-w-xs leading-[1.6]">
              India&apos;s premier esports tournament platform. Verified lobbies, instant UPI payouts, zero gatekeeping.
            </p>
          </div>

          <div>
            <h4 className="text-[11px] uppercase tracking-[0.22em] text-slate-500 font-mono mb-4">Compete</h4>
            <ul className="space-y-2.5 text-[13px] text-slate-300">
              <li><Link to="/tournaments" className="hover:text-white transition-colors">Browse Tournaments</Link></li>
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
              <li><Link to="/auth/player/login" className="hover:text-white transition-colors">Contact</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-arena-border/80 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-600 font-mono">
            © {year} {websiteName.toUpperCase()} · BENGALURU · INDIA
          </p>
          <div className="flex items-center gap-6 text-[11px] uppercase tracking-[0.2em] text-slate-500 font-mono">
            <a href="#" className="hover:text-slate-300 transition-colors">Terms</a>
            <a href="#" className="hover:text-slate-300 transition-colors">Privacy</a>
            <a href="#" className="hover:text-slate-300 transition-colors">Fair Play</a>
            <a href="#" className="hover:text-slate-300 transition-colors">18+</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
