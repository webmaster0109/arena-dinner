import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Tournament } from '../../types/database';
import { Badge } from '../ui/Badge';
import { formatCurrency, formatTimeLeft, getStatusConfig, getGameConfig } from '../../lib/utils';

interface TournamentCardProps {
  tournament: Tournament;
  linkTo?: string;
  actionLabel?: string;
  isRegistered?: boolean;
  extraBadges?: ReactNode;
  bottomMeta?: ReactNode;
  className?: string;
}

export function TournamentCard({
  tournament,
  linkTo,
  actionLabel,
  isRegistered = false,
  extraBadges,
  bottomMeta,
  className = '',
}: TournamentCardProps) {
  const statusConfig = getStatusConfig(tournament.status);
  const gameConfig = getGameConfig(tournament.game);
  const teamLabel = tournament.team_size === 'solo' ? 'Solo' : tournament.team_size === 'duo' ? 'Duo' : 'Squad';
  const totalSlots = Math.max(1, tournament.total_slots || 1);
  const filledSlots = Math.max(0, tournament.filled_slots || 0);
  const fillPercent = Math.min(100, Math.round((filledSlots / totalSlots) * 100));
  const entryLabel = tournament.entry_fee === 0 ? 'Free' : formatCurrency(tournament.entry_fee);
  const typeLabel = tournament.is_private ? 'Invite' : 'Cash';
  const tourActionLabel = actionLabel ?? (isRegistered ? 'Registered' : (tournament.status === 'ongoing' ? 'Watch Live' : 'Register'));
  const destination = linkTo ?? `/tournaments/${tournament.id}`;
  const slotsWarn = fillPercent >= 85;
  const prizePoolDisplay = Math.max(0, Math.round((tournament.prize_pool || 0) / 100)).toLocaleString('en-IN');

  return (
    <Link to={destination} className="block">
      <article
        className={`group relative overflow-hidden border border-arena-border bg-[linear-gradient(180deg,#17171C,#111114)] arena-chamfer transition-all duration-300 hover:border-gold-500 hover:-translate-y-1 hover:shadow-[0_30px_60px_-20px_rgba(212,255,58,0.15)] ${className}`}
      >
        <div className="relative h-40 overflow-hidden bg-[#1E1E25]">
          <img
            src={tournament.banner_url ?? 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg'}
            alt={tournament.title}
            width={640}
            height={360}
            className="absolute inset-0 w-full h-full object-cover opacity-55 saturate-110 contrast-105 group-hover:scale-105 transition-transform duration-500"
            loading="lazy"
            decoding="async"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_42%,#111114_100%)]" />
          <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2">
            <Badge variant={statusConfig.variant} size="sm" dot={statusConfig.dot}>
              {statusConfig.label}
            </Badge>
            <Badge variant="neutral" size="sm">{teamLabel}</Badge>
          </div>
          <div className="absolute bottom-3 left-4 z-10 text-[11px] font-mono uppercase tracking-[0.1em] text-slate-400">
            <span className="inline-block w-1.5 h-1.5 bg-gold-500 mr-2 align-middle" />
            {gameConfig.label} - {teamLabel}
          </div>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div>
            <h3 className="font-display text-[1.65rem] leading-[0.96] text-white line-clamp-2">
              {tournament.title}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {extraBadges}
            </div>
          </div>

          <div className="flex gap-4 flex-wrap">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Format</p>
              <p className="font-display text-[1.45rem] leading-none text-white">{teamLabel}</p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Region</p>
              <p className="font-display text-[1.45rem] leading-none text-white">IN</p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Type</p>
              <p className="font-display text-[1.45rem] leading-none text-white">{typeLabel}</p>
            </div>
          </div>

          <div className="border border-dashed border-arena-border px-4 py-3 flex items-center justify-between">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Prize Pool</p>
              <p className="font-display text-[1.95rem] leading-none text-gold-500">
                <span className="text-[1.1rem] text-gold-700 mr-1">₹</span>
                {prizePoolDisplay}
              </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Slots</span>
              <span className="font-mono text-[11px] text-slate-300">{filledSlots} / {totalSlots}</span>
            </div>
            <div className="h-1 bg-[#1E1E25]">
              <div
                className={`h-full transition-[width] duration-500 motion-reduce:transition-none ${slotsWarn ? 'bg-gradient-to-r from-warning-500 to-danger-500' : 'bg-gradient-to-r from-gold-600 to-gold-500'}`}
                style={{ width: `${fillPercent}%` }}
              />
            </div>
          </div>

          <div className="border-t border-arena-border pt-3 mt-auto">
            <div className="flex items-center justify-between text-sm">
              <span className="font-mono text-slate-300">
                Entry · <b className="text-white font-semibold">{entryLabel}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-gold-500 text-[11px] uppercase tracking-[0.08em] font-mono">
                {tourActionLabel}
                <ArrowRight size={13} className="transition-transform duration-200 group-hover:translate-x-1" />
              </span>
            </div>
            {tournament.registration_deadline && tournament.status === 'open' && (
              <p className="mt-2 text-xs text-slate-500 inline-flex items-center gap-1.5">
                <Clock size={12} />
                {formatTimeLeft(tournament.registration_deadline)}
              </p>
            )}
            {tournament.mvp_prize > 0 && (
              <p className="mt-2 text-xs text-cyan-400 inline-flex items-center gap-1.5">
                <Star size={12} fill="currentColor" />
                MVP Prize: {formatCurrency(tournament.mvp_prize)}
              </p>
            )}
            {bottomMeta ? <div className="mt-2 text-xs text-slate-400">{bottomMeta}</div> : null}
          </div>
        </div>
      </article>
    </Link>
  );
}
