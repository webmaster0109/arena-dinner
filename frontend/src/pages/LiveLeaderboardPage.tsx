import { useEffect, useMemo, useState } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, TrendingUp, TrendingDown, Minus,
  Skull, Maximize2, RefreshCw, Play, Flag, Save, Plus, Crown, Star, Wifi, WifiOff
} from 'lucide-react';
import { useLiveLeaderboard } from '../hooks/useLiveLeaderboard';
import { formatCurrency, getGameConfig } from '../lib/utils';
import { Badge } from '../components/ui/Badge';
import { Skeleton, SkeletonTableRows } from '../components/ui/Skeleton';
import { tournamentsApi, type KillFeedEventApi, type LiveControlData, type PrizeDistributionApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import type { Tournament } from '../types/database';
import { PageShell } from '../components/layout/PageShell';
import { queryKeys } from '../lib/queryKeys';

const SINGLE_MATCH_LABEL = 'Match 1';
const LIVE_POLL_INTERVAL_MS = 8000;

interface ControlRow {
  teamId: string;
  teamName: string;
  placement: string;
  kills: string;
}

type TournamentWithLegacyOwner = Tournament & { organizer?: string };

function getTeamCode(teamName: string) {
  const words = teamName.replace(/[^a-zA-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const code = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : teamName.slice(0, 2);
  return code.toUpperCase();
}

function getBadgeTone(rank: number) {
  if (rank === 1) return '';
  if (rank === 2) return ' silver';
  if (rank === 3) return ' bronze';
  return ' dark';
}

export function LiveLeaderboardPage() {
  const { matchId } = useParams<{ matchId: string }>();
  const id = matchId ?? '';
  const location = useLocation();
  const { profile } = useAuth();
  const { notify } = useNotification();
  const queryClient = useQueryClient();

  const [elapsed, setElapsed] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlRows, setControlRows] = useState<ControlRow[]>([]);
  const [savingStandings, setSavingStandings] = useState(false);
  const [selectedAttackerId, setSelectedAttackerId] = useState('');
  const [victimTeamName, setVictimTeamName] = useState('');
  const [newKillCount, setNewKillCount] = useState('1');
  const [addingFeed, setAddingFeed] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(
    () => (typeof document === 'undefined' ? true : document.visibilityState === 'visible'),
  );

  // Tournament detail
  const { data: tournament = null, isLoading: tournamentLoading } = useQuery<Tournament | null>({
    queryKey: queryKeys.tournament(id),
    queryFn: () => tournamentsApi.detail(id).catch(() => null),
    enabled: Boolean(id),
    staleTime: 10_000,
  });

  const tournamentOwnerId = useMemo(() => {
    const tournamentData = tournament as TournamentWithLegacyOwner | null;
    return tournamentData?.organizer_id ?? tournamentData?.organizer ?? null;
  }, [tournament]);

  const isOrganizerLiveRoute = location.pathname.startsWith('/org/tournaments/');
  const shellVariant = isOrganizerLiveRoute ? 'dashboard' : 'public';
  const canManageLive = Boolean(
    isOrganizerLiveRoute
    && profile?.role === 'organizer'
    && tournamentOwnerId === profile.id
  );

  const isLive = tournament?.status === 'ongoing';
  const isEnded = tournament?.status === 'completed' || tournament?.status === 'cancelled';
  const isUpcoming = Boolean(tournament) && !isLive && !isEnded;

  // Leaderboard: WebSocket for live, HTTP poll for fallback.
  const { entries, loading, connected: wsConnected } = useLiveLeaderboard(id, {
    wsEnabled: isLive || isEnded,
    pollIntervalMs: isPageVisible ? LIVE_POLL_INTERVAL_MS : 0,
  });

  // Kill feed
  const { data: killFeed = [], isLoading: killFeedLoading } = useQuery<KillFeedEventApi[]>({
    queryKey: queryKeys.killFeed(id),
    queryFn: () => tournamentsApi.killFeed(id),
    enabled: Boolean(id) && isPageVisible,
    staleTime: 3000,
    refetchInterval: isLive && isPageVisible ? LIVE_POLL_INTERVAL_MS : false,
  });

  // Prize distribution (only after tournament ends)
  const { data: prizeDistribution = null, isLoading: prizeDistributionLoading } = useQuery<PrizeDistributionApi | null>({
    queryKey: ['prize-distribution', id],
    queryFn: () => tournamentsApi.prizeDistribution(id).catch(() => null),
    enabled: Boolean(id) && isEnded,
    staleTime: 60_000,
  });

  // Live control data (organizer only)
  const { data: controlData, isLoading: controlLoading } = useQuery<LiveControlData | null>({
    queryKey: ['live-control', id],
    queryFn: () => tournamentsApi.liveControl(id, 1).catch(() => null),
    enabled: Boolean(id) && canManageLive,
    staleTime: 5000,
  });

  const chickenDinnerPrize = useMemo(() => {
    if (!tournament) return 0;
    return Number(tournament.prize_distribution?.['1'] ?? tournament.prize_pool);
  }, [tournament]);

  const winner = entries[0] ?? null;
  const distributionPositions = useMemo(() => {
    if (!prizeDistribution) return [];

    const summaryPositions = prizeDistribution.summary?.positions ?? [];
    if (summaryPositions.length > 0) {
      return [...summaryPositions]
        .filter((item) => item.position >= 1 && item.position <= 3)
        .sort((a, b) => a.position - b.position);
    }

    const grouped = new Map<number, {
      position: number;
      team_id: string;
      team_name: string;
      team_size: string;
      position_prize: number;
      recipients: Array<{ user_id: string; username: string; amount: number }>;
    }>();

    for (const entry of prizeDistribution.entries) {
      if (entry.position < 1 || entry.position > 3 || !entry.team_id || !entry.team_name) continue;
      const current = grouped.get(entry.position) ?? {
        position: entry.position,
        team_id: entry.team_id,
        team_name: entry.team_name,
        team_size: tournament?.team_size ?? 'squad',
        position_prize: 0,
        recipients: [],
      };
      current.position_prize += entry.amount;
      current.recipients.push({
        user_id: entry.user_id,
        username: entry.username,
        amount: entry.amount,
      });
      grouped.set(entry.position, current);
    }

    return Array.from(grouped.values()).sort((a, b) => a.position - b.position);
  }, [prizeDistribution, tournament?.team_size]);

  // Sync control data into editable rows whenever the query refreshes.
  useEffect(() => {
    if (!controlData) return;
    const rows = controlData.entries.map((entry) => ({
      teamId: entry.team_id,
      teamName: entry.team_name,
      placement: entry.placement == null ? '' : String(entry.placement),
      kills: String(entry.kills),
    }));
    setControlRows(rows);
    setSelectedAttackerId((prev) => {
      if (prev && rows.some((row) => row.teamId === prev)) return prev;
      return rows[0]?.teamId ?? '';
    });
  }, [controlData]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => setIsPageVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  useEffect(() => {
    if (!isLive) {
      setElapsed(0);
      return;
    }

    const startBase = tournament?.start_date
      ? Math.max(0, Math.floor((Date.now() - new Date(tournament.start_date).getTime()) / 1000))
      : 0;

    setElapsed(startBase);
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000);

    return () => clearInterval(timer);
  }, [isLive, tournament?.start_date]);

  const handleControlValueChange = (teamId: string, key: 'placement' | 'kills', value: string) => {
    setControlRows((prev) => prev.map((row) => (row.teamId === teamId ? { ...row, [key]: value } : row)));
  };

  const handleSaveStandings = async () => {
    if (!id || !canManageLive || controlRows.length === 0) return;

    const payloadEntries: Array<{ team_id: string; placement: number | null; kills: number }> = [];

    for (const row of controlRows) {
      const placementText = row.placement.trim();
      let placementValue: number | null = null;
      if (placementText.length > 0) {
        const parsedPlacement = Number.parseInt(placementText, 10);
        if (Number.isNaN(parsedPlacement) || parsedPlacement < 1) {
          notify('warning', 'Invalid placement', `Placement for ${row.teamName} must be 1 or more.`);
          return;
        }
        placementValue = parsedPlacement;
      }

      const parsedKills = Number.parseInt(row.kills, 10);
      if (Number.isNaN(parsedKills) || parsedKills < 0) {
        notify('warning', 'Invalid kills', `Kills for ${row.teamName} must be 0 or more.`);
        return;
      }

      payloadEntries.push({
        team_id: row.teamId,
        placement: placementValue,
        kills: parsedKills,
      });
    }

    setSavingStandings(true);
    try {
      await tournamentsApi.updateLiveControl(id, {
        match_number: 1,
        entries: payloadEntries,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['live-control', id] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tournament(id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(id) }),
      ]);
      notify('success', 'Standings updated', 'Points recalculated using placement + kill formula.');
    } catch (error) {
      notify('warning', 'Update failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSavingStandings(false);
    }
  };

  const handleAddKillFeed = async () => {
    if (!id || !canManageLive) return;

    const victim = victimTeamName.trim();
    if (!selectedAttackerId || !victim) {
      notify('warning', 'Missing details', 'Select attacker team and enter victim team name.');
      return;
    }

    const parsedKills = Number.parseInt(newKillCount, 10);
    if (Number.isNaN(parsedKills) || parsedKills < 1) {
      notify('warning', 'Invalid kill count', 'Kill count must be 1 or more.');
      return;
    }

    setAddingFeed(true);
    try {
      await tournamentsApi.addKillFeed(id, {
        attacker_team_id: selectedAttackerId,
        victim_team_name: victim,
        kills: parsedKills,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.killFeed(id) });
      setVictimTeamName('');
      setNewKillCount('1');
      notify('success', 'Kill feed updated', 'New elimination event added.');
    } catch (error) {
      notify('warning', 'Kill feed update failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setAddingFeed(false);
    }
  };

  const handleMarkLive = async () => {
    if (!id) return;
    setUpdatingStatus(true);
    try {
      await tournamentsApi.update(id, { status: 'ongoing' });
      queryClient.invalidateQueries({ queryKey: queryKeys.tournament(id) });
      notify('success', 'Tournament is live', 'Live mode started.');
    } catch (error) {
      notify('warning', 'Unable to start live', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleMarkCompleted = async () => {
    if (!id) return;
    setUpdatingStatus(true);
    try {
      await tournamentsApi.update(id, { status: 'completed' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.tournament(id) }),
        queryClient.invalidateQueries({ queryKey: ['prize-distribution', id] }),
      ]);
      notify('success', 'Tournament completed', 'Final standings locked and prize distribution generated.');
    } catch (error) {
      notify('warning', 'Unable to complete tournament', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const mins = Math.floor(elapsed / 60).toString().padStart(2, '0');
  const secs = (elapsed % 60).toString().padStart(2, '0');

  const getRankStyle = (rank: number) => {
    if (rank === 1) return 'text-gold-400';
    if (rank === 2) return 'text-slate-300';
    if (rank === 3) return 'text-amber-600';
    return 'text-slate-500';
  };

  const getTopPositionBadge = (rank: number) => {
    if (rank === 1) return { label: '🥇 1st', className: 'bg-gold-500/15 text-gold-300 border border-gold-500/35' };
    if (rank === 2) return { label: '🥈 2nd', className: 'bg-slate-400/15 text-slate-200 border border-slate-400/30' };
    return { label: '🥉 3rd', className: 'bg-amber-600/15 text-amber-300 border border-amber-500/35' };
  };

  const formatDistributionTime = (value: string | null) => {
    if (!value) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (!id) {
    return (
      <PageShell variant={shellVariant} showFooter={false}>
        <div className="min-h-[calc(100vh-64px)] app-page-bg arena-app flex items-center justify-center px-6">
          <div className="text-center">
            <p className="text-slate-400 mb-3">Live tournament not found.</p>
            <Link to="/leaderboard" className="text-gold-400 hover:text-gold-300 text-sm font-semibold">
              Back to leaderboards
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  if (tournamentLoading) {
    return (
      <PageShell variant={shellVariant} showFooter={false}>
        <div className="min-h-[calc(100vh-64px)] app-page-bg arena-app px-4 sm:px-6 py-6" aria-busy="true">
          <div className="max-w-6xl mx-auto space-y-6">
            <div className="arena-card p-5 flex items-center justify-between gap-4">
              <div className="space-y-2">
                <Skeleton height={22} width={180} />
                <Skeleton height={14} width={120} />
              </div>
              <Skeleton height={40} width={120} />
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
              <div className="xl:col-span-3 arena-card overflow-hidden">
                <div className="px-5 py-3 border-b border-arena-border">
                  <Skeleton height={24} width={160} />
                </div>
                <div className="arena-table-wrap">
                  <table className="w-full">
                    <tbody>
                      <SkeletonTableRows rows={8} cols={6} />
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="space-y-4">
                <div className="arena-card p-4 space-y-3">
                  <Skeleton height={18} width={110} />
                  <Skeleton height={34} className="w-full" />
                  <Skeleton height={34} className="w-full" />
                </div>
                <div className="arena-card p-4 space-y-3">
                  <Skeleton height={18} width={130} />
                  <Skeleton height={42} className="w-full" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </PageShell>
    );
  }

  if (!tournament) {
    return (
      <PageShell variant={shellVariant} showFooter={false}>
        <div className="min-h-[calc(100vh-64px)] app-page-bg arena-app flex items-center justify-center px-6">
          <div className="text-center">
            <p className="text-slate-400 mb-3">Tournament not found.</p>
            <Link to="/leaderboard" className="text-gold-400 hover:text-gold-300 text-sm font-semibold">
              Back to leaderboards
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  const gameConfig = getGameConfig(tournament.game);

  return (
    <PageShell variant={shellVariant} showFooter={false}>
      <div className={`min-h-[calc(100vh-64px)] app-page-bg arena-app ${fullscreen ? 'fixed inset-0 z-50 overflow-auto' : ''}`}>
        <div className="sticky top-0 z-30 bg-arena-bg/95 backdrop-blur-md border-b border-arena-border">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-3">
                {!fullscreen && (
                  <Link
                    to={`/tournaments/${id}`}
                    aria-label="Back to tournament details"
                    className="text-slate-400 hover:text-white transition-colors"
                  >
                    <ArrowLeft size={20} />
                  </Link>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant={gameConfig.variant} size="sm">{gameConfig.label}</Badge>
                    {isLive && <span className="live-indicator">LIVE</span>}
                    {isUpcoming && <Badge variant="warning" size="sm">Upcoming</Badge>}
                    {isEnded && <Badge variant="neutral" size="sm">Tournament Over</Badge>}
                  </div>
                  <h1 className="font-display text-xl font-bold text-white mt-0.5 line-clamp-1">
                    {tournament.title}
                  </h1>
                </div>
              </div>

              {isLive ? (
                <div className="flex items-center gap-4 flex-shrink-0">
                  <div className="text-center">
                    <p className="font-display text-2xl font-bold text-white tabular-nums">{mins}:{secs}</p>
                    <p className="text-2xs text-slate-500">Elapsed</p>
                  </div>
                  <div className="w-px h-10 bg-arena-border" />
                  <div className="text-center">
                    <p className="font-display text-2xl font-bold text-danger-400">{SINGLE_MATCH_LABEL}</p>
                    <p className="text-2xs text-slate-500">Single Match</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFullscreen(!fullscreen)}
                    aria-label={fullscreen ? 'Exit fullscreen leaderboard view' : 'Enter fullscreen leaderboard view'}
                    className="p-2 rounded-lg bg-arena-card border border-arena-border text-slate-400 hover:text-white transition-colors"
                  >
                    <Maximize2 size={16} />
                  </button>
                </div>
              ) : (
                <div className="text-right">
                  {isUpcoming && <p className="text-sm text-slate-400 font-semibold">Match is upcoming</p>}
                  {isEnded && <p className="text-sm text-slate-400 font-semibold">Tournament is over</p>}
                  {!isEnded && <p className="text-2xs text-slate-500 mt-0.5">No live timer until match starts</p>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
          <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
          <div className="xl:col-span-3">
            {isEnded && (
              <div className="arena-card mb-4 overflow-hidden">
                <div className="px-5 py-3 border-b border-arena-border flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="font-display text-base font-bold text-gold-300">Prize Distributed</h2>
                  {prizeDistribution?.credited_at && (
                    <p className="text-2xs text-slate-500">
                      Credited on {formatDistributionTime(prizeDistribution.credited_at)}
                    </p>
                  )}
                </div>

                <div className="px-5 py-4">
                  {prizeDistributionLoading ? (
                    <div className="space-y-3" aria-busy="true">
                      <div className="flex items-center justify-between gap-3">
                        <Skeleton height={16} width="55%" />
                        <Skeleton height={16} width={150} />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <Skeleton key={i} height={96} className="w-full" />
                        ))}
                      </div>
                    </div>
                  ) : !prizeDistribution ? (
                    <p className="text-sm text-slate-500">Prize distribution not available yet.</p>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <p className="text-sm text-slate-300">Final payouts have been credited to winners&apos; winning balances.</p>
                        <p className="text-sm font-bold text-gold-300">
                          Total Credited: {formatCurrency(prizeDistribution.total_distributed)}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {distributionPositions.length === 0 ? (
                          <div className="md:col-span-3 rounded-lg border border-arena-border bg-arena-surface/40 p-3 text-sm text-slate-500">
                            Top-3 payout breakdown is unavailable.
                          </div>
                        ) : (
                          distributionPositions.map((position) => (
                            <div key={position.position} className="rounded-lg border border-arena-border bg-arena-surface/40 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-white">
                                  {position.position === 1 ? '🥇 1st' : position.position === 2 ? '🥈 2nd' : '🥉 3rd'} • {position.team_name}
                                </span>
                                <span className="text-sm font-bold text-gold-300">{formatCurrency(position.position_prize)}</span>
                              </div>
                              <div className="space-y-1">
                                {position.recipients.length === 0 ? (
                                  <p className="text-xs text-slate-500">No recipient records.</p>
                                ) : (
                                  position.recipients.map((recipient) => (
                                    <div key={recipient.user_id} className="flex items-center justify-between text-xs">
                                      <span className="text-slate-400">{recipient.username}</span>
                                      <span className="text-success-300 font-semibold">{formatCurrency(recipient.amount)}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="arena-card overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3 border-b border-arena-border">
                <h2 className="font-display text-lg font-bold text-white">{isLive ? 'Live Standings' : 'Standings'}</h2>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">{entries.length} teams</span>
                  {isLive && (
                    wsConnected
                      ? <span className="flex items-center gap-1 text-2xs text-success-400"><Wifi size={12} />Live</span>
                      : <span className="flex items-center gap-1 text-2xs text-slate-500"><WifiOff size={12} />Polling</span>
                  )}
                  {isLive && !wsConnected && <RefreshCw size={14} className="text-slate-500 animate-spin-slow" />}
                </div>
              </div>

              <table className="w-full">
                <thead>
                  <tr className="border-b border-arena-border bg-arena-surface/50">
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3 w-12">#</th>
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-3 py-3">Team</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-3 py-3">
                      <span className="flex items-center gap-1 justify-end">
                        <Skull size={12} />
                        Kills
                      </span>
                    </th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-3 py-3">Place Pts</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-3 py-3">Kill Pts</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {loading
                    ? Array.from({ length: 8 }).map((_, i) => (
                        <tr key={i} className="border-b border-arena-border/50">
                          <td className="px-5 py-4"><div className="w-6 h-4 bg-arena-border rounded animate-pulse" /></td>
                          <td className="px-3 py-4">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-lg bg-arena-border animate-pulse" />
                              <div className="w-32 h-4 bg-arena-border rounded animate-pulse" />
                            </div>
                          </td>
                          <td colSpan={4} className="px-3 py-4"><div className="w-24 h-4 bg-arena-border rounded animate-pulse ml-auto" /></td>
                        </tr>
                      ))
                    : entries.length === 0
                      ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500">
                            {isUpcoming && 'Tournament is upcoming. Standings will appear when organizer starts live updates.'}
                            {isLive && 'Waiting for organizer updates to standings.'}
                            {isEnded && 'Tournament is over. Final points are unavailable.'}
                          </td>
                        </tr>
                        )
                    : (
                        <AnimatePresence initial={false}>
                          {entries.map((entry, i) => {
                            const topBadge = entry.rank <= 3 ? getTopPositionBadge(entry.rank) : null;
                            return (
                              <motion.tr
                                key={entry.teamId}
                                layout
                                layoutId={entry.teamId}
                                initial={{ opacity: 0, y: -8 }}
                                animate={{
                                  opacity: 1,
                                  y: 0,
                                  backgroundColor: entry.flash
                                    ? ['rgba(34,197,94,0.15)', 'rgba(34,197,94,0)', 'rgba(0,0,0,0)']
                                    : undefined,
                                }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.35, layout: { duration: 0.4, type: 'spring', bounce: 0.15 } }}
                                className={`
                                  border-b border-arena-border/50 last:border-0
                                  ${i === 0 ? 'bg-gold-500/5' : ''}
                                  hover:bg-arena-hover
                                `}
                              >
                                <td className="px-5 py-3.5">
                                  <motion.span
                                    key={`rank-${entry.teamId}-${entry.rank}`}
                                    initial={{ scale: 1.4, color: '#22c55e' }}
                                    animate={{ scale: 1, color: 'inherit' }}
                                    transition={{ duration: 0.4 }}
                                    className={`text-base font-bold font-display ${getRankStyle(entry.rank)}`}
                                  >
                                    {entry.rank}
                                  </motion.span>
                                </td>
                                <td className="px-3 py-3.5">
                                  <div className="flex items-center gap-3">
                                    <div className={`arena-team-badge${getBadgeTone(entry.rank)}`}>
                                      {getTeamCode(entry.teamName)}
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className={`font-semibold ${i < 3 ? 'text-white' : 'text-slate-300'}`}>
                                        {entry.teamName}
                                      </span>
                                      {topBadge && (
                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-semibold ${topBadge.className}`}>
                                          {topBadge.label}
                                        </span>
                                      )}
                                      <AnimatePresence mode="wait">
                                        {entry.change === 'up' && (
                                          <motion.span key="up" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                                            <TrendingUp size={12} className="text-success-400 flex-shrink-0" />
                                          </motion.span>
                                        )}
                                        {entry.change === 'down' && (
                                          <motion.span key="down" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                                            <TrendingDown size={12} className="text-danger-400 flex-shrink-0" />
                                          </motion.span>
                                        )}
                                        {entry.change === 'same' && (
                                          <motion.span key="same" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                                            <Minus size={12} className="text-slate-600 flex-shrink-0" />
                                          </motion.span>
                                        )}
                                      </AnimatePresence>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-3.5 text-right">
                                  <motion.span
                                    key={`kills-${entry.teamId}-${entry.kills}`}
                                    initial={{ scale: 1.3 }}
                                    animate={{ scale: 1 }}
                                    transition={{ duration: 0.3 }}
                                    className="text-sm font-bold text-danger-400"
                                  >
                                    {entry.kills}
                                  </motion.span>
                                </td>
                                <td className="px-3 py-3.5 text-right text-sm text-slate-400">{entry.placementPts}</td>
                                <td className="px-3 py-3.5 text-right text-sm text-slate-400">{entry.killPts}</td>
                                <td className="px-5 py-3.5 text-right">
                                  <motion.span
                                    key={`total-${entry.teamId}-${entry.total}`}
                                    initial={{ scale: 1.25, color: '#22c55e' }}
                                    animate={{ scale: 1, color: i === 0 ? '#eab308' : '#fff' }}
                                    transition={{ duration: 0.4 }}
                                    className="text-base font-bold font-display"
                                  >
                                    {entry.total}
                                  </motion.span>
                                </td>
                              </motion.tr>
                            );
                          })}
                        </AnimatePresence>
                      )}
                </tbody>
              </table>
            </div>

            {canManageLive && (
              <div className="arena-card mt-4 p-4 space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">Organizer Controls</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Only the tournament organizer can update standings and kill feed.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isUpcoming && (
                      <button
                        type="button"
                        onClick={handleMarkLive}
                        disabled={updatingStatus}
                        className="px-3 py-2 rounded-lg bg-success-500/20 border border-success-500/40 text-success-300 text-sm font-semibold hover:bg-success-500/25 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5"><Play size={14} /> Start Live</span>
                      </button>
                    )}
                    {isLive && (
                      <button
                        type="button"
                        onClick={handleMarkCompleted}
                        disabled={updatingStatus}
                        className="px-3 py-2 rounded-lg bg-danger-500/20 border border-danger-500/40 text-danger-300 text-sm font-semibold hover:bg-danger-500/25 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5"><Flag size={14} /> End Tournament</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-400 bg-arena-surface border border-arena-border rounded-lg p-3">
                  Formula: Total Points = Placement Points + Kill Points. Kill = 1 point.
                  Placement: #1=10, #2=6, #3=5, #4=4, #5=3, #6-10=2, #11-16=1.
                </div>

                {controlLoading ? (
                  <div className="arena-table-wrap" aria-busy="true">
                    <table className="w-full">
                      <tbody>
                        <SkeletonTableRows rows={5} cols={3} />
                      </tbody>
                    </table>
                  </div>
                ) : controlRows.length === 0 ? (
                  <p className="text-sm text-slate-500">No registered teams available for live control.</p>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="text-2xs text-slate-500 uppercase tracking-wider border-b border-arena-border">
                            <th className="text-left py-2">Team</th>
                            <th className="text-right py-2">Placement</th>
                            <th className="text-right py-2">Kills</th>
                          </tr>
                        </thead>
                        <tbody>
                          {controlRows.map((row) => (
                            <tr key={row.teamId} className="border-b border-arena-border/50 last:border-0">
                              <td className="py-2.5 text-sm text-white">{row.teamName}</td>
                              <td className="py-2.5 text-right">
                                <input
                                  type="number"
                                  min="1"
                                  placeholder="-"
                                  value={row.placement}
                                  onChange={(event) => handleControlValueChange(row.teamId, 'placement', event.target.value)}
                                  className="arena-input inline-block w-24 h-9 text-sm"
                                />
                              </td>
                              <td className="py-2.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  value={row.kills}
                                  onChange={(event) => handleControlValueChange(row.teamId, 'kills', event.target.value)}
                                  className="arena-input inline-block w-24 h-9 text-sm"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleSaveStandings}
                        disabled={savingStandings}
                        className="px-4 py-2 rounded-lg bg-gold-500 text-black text-sm font-bold hover:bg-gold-400 transition-colors disabled:opacity-60"
                      >
                        <span className="inline-flex items-center gap-1.5"><Save size={14} /> Save Standings</span>
                      </button>
                    </div>

                    <div className="border-t border-arena-border pt-4 space-y-3">
                      <h4 className="font-display text-sm font-bold text-white">Add Kill Feed Event</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <select
                          value={selectedAttackerId}
                          onChange={(event) => setSelectedAttackerId(event.target.value)}
                          className="arena-input h-10"
                        >
                          <option value="" className="bg-arena-surface">Select Attacker</option>
                          {controlRows.map((row) => (
                            <option key={row.teamId} value={row.teamId} className="bg-arena-surface">{row.teamName}</option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="Victim Team"
                          value={victimTeamName}
                          onChange={(event) => setVictimTeamName(event.target.value)}
                          className="arena-input h-10"
                        />
                        <input
                          type="number"
                          min="1"
                          value={newKillCount}
                          onChange={(event) => setNewKillCount(event.target.value)}
                          className="arena-input h-10"
                        />
                        <button
                          type="button"
                          onClick={handleAddKillFeed}
                          disabled={addingFeed}
                          className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-sm font-semibold hover:bg-cyan-500/25 disabled:opacity-60"
                        >
                          <span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add Feed</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="xl:col-span-1 space-y-4">
            <div className="arena-card overflow-hidden">
              <div className="px-4 py-3 border-b border-arena-border flex items-center gap-2">
                <Skull size={16} className="text-danger-400" />
                <h3 className="font-display font-bold text-white">{isLive ? 'Kill Feed' : 'Match Feed'}</h3>
              </div>
              <div className="p-3 space-y-2 min-h-[200px]">
                {killFeedLoading ? (
                  <div className="space-y-2 py-1" aria-busy="true">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Skeleton key={i} height={34} className="w-full" />
                    ))}
                  </div>
                ) : killFeed.length === 0 ? (
                  <p className="text-xs text-slate-600 text-center py-4">No feed events yet</p>
                ) : (
                  killFeed.map((feed) => (
                    <div
                      key={feed.id}
                      className="flex items-center gap-2 text-xs p-2 rounded-lg bg-danger-500/10 border border-danger-500/20"
                    >
                      <Skull size={11} className="text-danger-400 flex-shrink-0" />
                      <span className="text-slate-300">{feed.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="arena-card overflow-hidden">
              <div className="px-4 py-3 border-b border-arena-border">
                <h3 className="font-display font-bold text-white">Winner Reward</h3>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold rank-gold">
                    <Crown size={16} strokeWidth={2.5} />
                    #1 Chicken Dinner
                  </span>
                  <span className="text-sm font-bold text-gold-400">{formatCurrency(chickenDinnerPrize)}</span>
                </div>
                {tournament.mvp_prize > 0 && (
                  <div className="flex items-center justify-between border-t border-arena-border pt-3">
                    <span className="inline-flex items-center gap-2 text-xs text-cyan-400 font-semibold">
                      <Star size={13} fill="currentColor" />
                      MVP Prize
                    </span>
                    <span className="text-sm font-bold text-cyan-400">
                      {formatCurrency(tournament.mvp_prize)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="arena-card p-4">
              <h3 className="font-display font-bold text-white mb-3">{isEnded ? 'Final Winner' : 'Chicken Dinner'}</h3>
              {winner ? (
                <div className="flex items-center gap-3">
                  <span className="text-xl font-bold font-display rank-gold">#1</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{winner.teamName}</p>
                    <p className="text-2xs text-slate-500">{winner.kills} kills</p>
                  </div>
                  <span className="font-display font-bold text-gold-400">{winner.total}pts</span>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Winner will appear once standings are updated.</p>
              )}
            </div>
          </div>
        </div>
          </div>
        </div>
    </PageShell>
  );
}
