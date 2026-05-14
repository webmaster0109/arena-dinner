import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  SlidersHorizontal,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageShell } from '../components/layout/PageShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { tournamentsApi } from '../lib/api';
import { queryKeys } from '../lib/queryKeys';
import { formatCurrency, getGameConfig, getStatusConfig } from '../lib/utils';
import type { GameType, PublicTournamentCalendarItem, TeamSize } from '../types/database';

type CalendarFilters = {
  game: GameType | 'all';
  mode: TeamSize | 'all';
  date_from: string;
  date_to: string;
};

type CalendarGroup = {
  key: string;
  label: string;
  items: PublicTournamentCalendarItem[];
};

const EMPTY_FILTERS: CalendarFilters = {
  game: 'all',
  mode: 'all',
  date_from: '',
  date_to: '',
};

const EMPTY_CALENDAR_ITEMS: PublicTournamentCalendarItem[] = [];

const GAME_OPTIONS: Array<{ value: CalendarFilters['game']; label: string }> = [
  { value: 'all', label: 'All Games' },
  { value: 'bgmi', label: 'BGMI' },
  { value: 'freefire', label: 'Free Fire' },
  { value: 'cod_mobile', label: 'COD Mobile' },
];

const MODE_OPTIONS: Array<{ value: CalendarFilters['mode']; label: string }> = [
  { value: 'all', label: 'All Modes' },
  { value: 'solo', label: 'Solo' },
  { value: 'duo', label: 'Duo' },
  { value: 'squad', label: 'Squad' },
];

function formatCalendarDate(value: string | null): string {
  if (!value) return 'Date TBD';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date TBD';
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCalendarTime(value: string | null): string {
  if (!value) return 'TBD';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'TBD';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildQueryParams(filters: CalendarFilters, page: number): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.game !== 'all') params.game = filters.game;
  if (filters.mode !== 'all') params.mode = filters.mode;
  if (filters.date_from) params.date_from = filters.date_from;
  if (filters.date_to) params.date_to = filters.date_to;
  if (page > 1) params.page = String(page);
  return params;
}

function groupCalendarItems(items: PublicTournamentCalendarItem[]): CalendarGroup[] {
  const groups = new Map<string, CalendarGroup>();
  items.forEach((item) => {
    const dateValue = item.calendar_at ?? item.start_date ?? item.registration_deadline;
    const date = dateValue ? new Date(dateValue) : null;
    const key = date && !Number.isNaN(date.getTime())
      ? `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
      : 'tbd';
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
      return;
    }
    groups.set(key, {
      key,
      label: formatCalendarDate(dateValue),
      items: [item],
    });
  });
  return Array.from(groups.values());
}

function CalendarTournamentCard({ tournament }: { tournament: PublicTournamentCalendarItem }) {
  const gameConfig = getGameConfig(tournament.game);
  const statusConfig = getStatusConfig(tournament.status);
  const totalSlots = Math.max(1, tournament.total_slots || 1);
  const filledSlots = Math.max(0, tournament.filled_slots || 0);
  const fillPercent = Math.min(100, Math.round((filledSlots / totalSlots) * 100));
  const entryLabel = tournament.entry_fee === 0 ? 'Free' : formatCurrency(tournament.entry_fee);

  return (
    <article className="arena-card arena-card-interactive p-0">
      <div className="grid gap-0 lg:grid-cols-[15rem_1fr]">
        <Link to={`/tournaments/${tournament.id}`} className="relative min-h-[12rem] overflow-hidden bg-arena-surface">
          <img
            src={tournament.banner_url ?? 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg'}
            alt={tournament.title}
            width={480}
            height={270}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover opacity-60 saturate-110 transition-transform duration-500 hover:scale-105"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_35%,rgba(8,10,15,0.92)_100%)]" />
          <div className="absolute left-4 top-4 flex flex-wrap gap-2">
            <Badge variant={gameConfig.variant}>{gameConfig.label}</Badge>
            <Badge variant={statusConfig.variant} dot={statusConfig.dot}>{statusConfig.label}</Badge>
          </div>
        </Link>

        <div className="p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="min-w-0">
              <Link to={`/tournaments/${tournament.id}`} className="group inline-flex max-w-full">
                <h2 className="font-display text-[1.65rem] leading-none text-white line-clamp-2 group-hover:text-gold-300 transition-colors">
                  {tournament.title}
                </h2>
              </Link>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Swords size={14} className="text-slate-500" />
                  {tournament.mode_label}
                </span>
              </div>
            </div>

            <Link
              to={`/tournaments/${tournament.id}`}
              className="inline-flex self-start items-center justify-center gap-2 border border-gold-500/70 bg-transparent px-3.5 py-1.5 text-sm font-semibold uppercase tracking-[0.08em] text-gold-300 arena-chamfer transition-colors hover:bg-gold-500/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70"
            >
              View
              <ChevronRight size={15} />
            </Link>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="border border-arena-border/80 bg-arena-bg/45 px-3 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Starts</p>
              <p className="mt-1 text-sm font-semibold text-white">{formatCalendarTime(tournament.start_date)}</p>
            </div>
            <div className="border border-arena-border/80 bg-arena-bg/45 px-3 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Deadline</p>
              <p className="mt-1 text-sm font-semibold text-white">{formatCalendarTime(tournament.registration_deadline)}</p>
            </div>
            <div className="border border-arena-border/80 bg-arena-bg/45 px-3 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Entry Fee</p>
              <p className="mt-1 text-sm font-semibold text-white">{entryLabel}</p>
            </div>
            <div className="border border-arena-border/80 bg-arena-bg/45 px-3 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">Prize Pool</p>
              <p className="mt-1 text-sm font-semibold text-gold-300">{formatCurrency(tournament.prize_pool)}</p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Users size={14} className="text-slate-500" />
              <span>{filledSlots} / {totalSlots} slots filled</span>
            </div>
            <div className="h-1.5 w-full bg-[#1E1E25] sm:max-w-[16rem]">
              <div
                className="h-full bg-gradient-to-r from-gold-600 to-gold-400 transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${fillPercent}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

export function EsportsCalendarPage() {
  const [filters, setFilters] = useState<CalendarFilters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);

  const queryParams = useMemo(() => buildQueryParams(filters, page), [filters, page]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: queryKeys.tournamentCalendar(queryParams),
    queryFn: () => tournamentsApi.calendar(queryParams),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const tournaments = data?.results ?? EMPTY_CALENDAR_ITEMS;
  const groups = useMemo(() => groupCalendarItems(tournaments), [tournaments]);
  const totalCount = data?.count ?? 0;
  const currentPageStart = totalCount === 0 ? 0 : (page - 1) * 20 + 1;
  const currentPageEnd = totalCount === 0 ? 0 : Math.min(currentPageStart + tournaments.length - 1, totalCount);

  const updateFilter = <K extends keyof CalendarFilters>(key: K, value: CalendarFilters[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  return (
    <PageShell variant="public">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="mb-7 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="section-heading mb-2">Esports Calendar</h1>
            <div className="flex flex-wrap items-center gap-3 text-sm text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays size={15} className="text-gold-400" />
                {totalCount} upcoming tournaments
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock3 size={15} className="text-cyan-400" />
                Registration windows and start times
              </span>
            </div>
          </div>
          <Link to="/tournaments" className="text-sm font-semibold uppercase tracking-[0.08em] text-gold-400 hover:text-gold-300">
            Browse cards
          </Link>
        </div>

        <div className="arena-card p-4 md:p-5 mb-7">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { id: 'calendar-game', label: 'Game', value: filters.game, keyName: 'game' as const, options: GAME_OPTIONS },
              { id: 'calendar-mode', label: 'Mode', value: filters.mode, keyName: 'mode' as const, options: MODE_OPTIONS },
            ].map((control) => (
              <div key={control.id}>
                <label htmlFor={control.id} className="arena-label">{control.label}</label>
                <select
                  id={control.id}
                  value={control.value}
                  onChange={(event) => updateFilter(control.keyName, event.target.value as never)}
                  className="arena-input appearance-none cursor-pointer"
                >
                  {control.options.map((option) => (
                    <option key={option.value} value={option.value} className="bg-arena-surface">
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            <div>
              <label htmlFor="calendar-date-from" className="arena-label">From</label>
              <input
                id="calendar-date-from"
                type="date"
                value={filters.date_from}
                onChange={(event) => updateFilter('date_from', event.target.value)}
                className="arena-input"
              />
            </div>
            <div>
              <label htmlFor="calendar-date-to" className="arena-label">To</label>
              <input
                id="calendar-date-to"
                type="date"
                value={filters.date_to}
                onChange={(event) => updateFilter('date_to', event.target.value)}
                className="arena-input"
              />
            </div>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-400">
          <span>
            Showing {currentPageStart}-{currentPageEnd} of {totalCount}
          </span>
          {isFetching && !isLoading ? <span className="text-gold-400">Refreshing...</span> : null}
        </div>

        {isLoading ? (
          <div className="space-y-4" aria-busy="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="arena-card p-5">
                <div className="grid gap-5 lg:grid-cols-[15rem_1fr]">
                  <Skeleton height={190} rounded="lg" />
                  <div className="space-y-4">
                    <Skeleton height={28} width="55%" />
                    <Skeleton height={18} width="35%" />
                    <div className="grid gap-3 sm:grid-cols-4">
                      {Array.from({ length: 4 }).map((__, statIndex) => (
                        <Skeleton key={statIndex} height={58} />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : tournaments.length === 0 ? (
          <div className="arena-card text-center py-24">
            <SlidersHorizontal size={40} className="text-slate-500 mx-auto mb-4" />
            <h2 className="font-display text-xl font-bold text-slate-500 mb-2">No calendar entries found</h2>
            <p className="text-slate-600 text-sm">Try a different game, mode, or date filter.</p>
          </div>
        ) : (
          <div className="space-y-8">
            {groups.map((group) => (
              <section key={group.key} aria-labelledby={`calendar-group-${group.key}`}>
                <div className="mb-3 flex items-center gap-3">
                  <div className="inline-flex h-10 w-10 items-center justify-center border border-gold-500/35 bg-gold-500/10 text-gold-300">
                    <CalendarDays size={18} />
                  </div>
                  <div>
                    <h2 id={`calendar-group-${group.key}`} className="font-display text-xl leading-none text-white">
                      {group.label}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {group.items.length} tournament{group.items.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  {group.items.map((tournament) => (
                    <CalendarTournamentCard key={tournament.id} tournament={tournament} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <div className="mt-8 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={<ChevronLeft size={15} />}
            disabled={!data?.previous || page <= 1}
            onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
          >
            Prev
          </Button>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Trophy size={14} />
            <span>Page {page}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={<ChevronRight size={15} />}
            iconPosition="right"
            disabled={!data?.next}
            onClick={() => setPage((prev) => prev + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </PageShell>
  );
}
