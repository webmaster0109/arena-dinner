import { useEffect, useMemo, useState } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, TrendingUp, TrendingDown, Minus,
  Skull, Maximize2, RefreshCw, Play, Pause, Flag, Save, Plus, Star, Wifi, WifiOff, Mail, Send, History, Trophy, Medal, Award
} from 'lucide-react';
import { useLiveLeaderboard } from '../hooks/useLiveLeaderboard';
import { formatCurrency, getGameConfig } from '../lib/utils';
import { Badge } from '../components/ui/Badge';
import { Skeleton, SkeletonTableRows } from '../components/ui/Skeleton';
import {
  tournamentsApi,
  type KillFeedEventApi,
  type LiveControlData,
  type PrizeDistributionApi,
  type RoomCodeEmailDispatchApi,
  type RoomCodeRecipientMode,
  type RoomCodeRecipientsResponseApi,
  type TournamentActiveMatchApi,
  type TournamentMatchFlowApi,
  type TournamentMatchPlanRowApi,
  type TournamentTeam,
} from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import type { Tournament } from '../types/database';
import { PageShell } from '../components/layout/PageShell';
import { queryKeys } from '../lib/queryKeys';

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
  const [selectedMatchNumber, setSelectedMatchNumber] = useState(1);
  const [roomCode, setRoomCode] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [roomInstructions, setRoomInstructions] = useState('');
  const [roomMessage, setRoomMessage] = useState('');
  const [recipientMode, setRecipientMode] = useState<RoomCodeRecipientMode>('team_captains');
  const [selectedRoomTeamIds, setSelectedRoomTeamIds] = useState<string[]>([]);
  const [selectedRoomUserIds, setSelectedRoomUserIds] = useState<string[]>([]);
  const [sendingRoomCodeEmails, setSendingRoomCodeEmails] = useState(false);
  const [resendingDispatchId, setResendingDispatchId] = useState<string | null>(null);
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
    queryKey: ['live-control', id, selectedMatchNumber],
    queryFn: () => tournamentsApi.liveControl(id, selectedMatchNumber).catch(() => null),
    enabled: Boolean(id) && canManageLive,
    staleTime: 5000,
  });

  const { data: activeMatchData = null } = useQuery<TournamentActiveMatchApi | null>({
    queryKey: ['active-match', id],
    queryFn: () => tournamentsApi.activeMatch(id).catch(() => null),
    enabled: Boolean(id),
    staleTime: 3000,
    refetchInterval: isPageVisible ? LIVE_POLL_INTERVAL_MS : false,
  });

  const { data: matchFlowData = null } = useQuery<TournamentMatchFlowApi | null>({
    queryKey: ['match-flow', id],
    queryFn: () => tournamentsApi.matchFlow(id).catch(() => null),
    enabled: Boolean(id),
    staleTime: 3000,
    refetchInterval: isPageVisible ? LIVE_POLL_INTERVAL_MS : false,
  });

  const { data: roomCodeRecipients = null } = useQuery<RoomCodeRecipientsResponseApi | null>({
    queryKey: ['room-code-recipients', id],
    queryFn: () => tournamentsApi.roomCodeEmailRecipients(id).catch(() => null),
    enabled: Boolean(id) && canManageLive,
    staleTime: 30_000,
  });

  const { data: tournamentTeams = [] } = useQuery<TournamentTeam[]>({
    queryKey: ['tournament-teams', id],
    queryFn: () => tournamentsApi.teams(id).catch(() => []),
    enabled: Boolean(id),
    staleTime: 30_000,
  });

  const { data: roomCodeHistory = [] } = useQuery<RoomCodeEmailDispatchApi[]>({
    queryKey: ['room-code-history', id],
    queryFn: async () => {
      const payload = await tournamentsApi.roomCodeEmailHistory(id);
      return payload.results;
    },
    enabled: Boolean(id) && canManageLive,
    staleTime: 5000,
    refetchInterval: isPageVisible ? 15_000 : false,
  });

  const rewardByRank = useMemo(() => {
    if (!tournament) return { winner: 0, runnerUp1: 0, runnerUp2: 0 };
    const dist = tournament.prize_distribution ?? {};
    return {
      winner: Number(dist['1'] ?? tournament.prize_pool),
      runnerUp1: Number(dist['2'] ?? 0),
      runnerUp2: Number(dist['3'] ?? 0),
    };
  }, [tournament]);

  const teamLogoById = useMemo(() => {
    const byId = new Map<string, string>();
    for (const team of tournamentTeams) {
      if (team.logo_url) byId.set(team.id, team.logo_url);
    }
    return byId;
  }, [tournamentTeams]);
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
    setSelectedMatchNumber((prev) => {
      if (prev === controlData.match_number) return prev;
      return controlData.match_number;
    });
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
    const activeNumber = matchFlowData?.active_match_number ?? activeMatchData?.active_match_number;
    if (!activeNumber) return;
    setSelectedMatchNumber(activeNumber);
  }, [matchFlowData?.active_match_number, activeMatchData?.active_match_number]);

  useEffect(() => {
    if (!roomCodeRecipients) return;
    const isSolo = roomCodeRecipients.team_size === 'solo';
    const defaultMode: RoomCodeRecipientMode = isSolo ? 'solo_players' : 'team_captains';
    const validModes = new Set(
      isSolo
        ? roomCodeRecipients.recipient_modes.solo
        : roomCodeRecipients.recipient_modes.team
    );
    if (!validModes.has(recipientMode)) {
      setRecipientMode(defaultMode);
      setSelectedRoomTeamIds([]);
      setSelectedRoomUserIds([]);
    }
  }, [roomCodeRecipients, recipientMode]);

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

  const buildPayloadEntries = (): Array<{ team_id: string; placement: number | null; kills: number }> | null => {
    const payloadEntries: Array<{ team_id: string; placement: number | null; kills: number }> = [];

    for (const row of controlRows) {
      const placementText = row.placement.trim();
      let placementValue: number | null = null;
      if (placementText.length > 0) {
        const parsedPlacement = Number.parseInt(placementText, 10);
        if (Number.isNaN(parsedPlacement) || parsedPlacement < 1) {
          notify('warning', 'Invalid placement', `Placement for ${row.teamName} must be 1 or more.`);
          return null;
        }
        placementValue = parsedPlacement;
      }

      const parsedKills = Number.parseInt(row.kills, 10);
      if (Number.isNaN(parsedKills) || parsedKills < 0) {
        notify('warning', 'Invalid kills', `Kills for ${row.teamName} must be 0 or more.`);
        return null;
      }

      payloadEntries.push({
        team_id: row.teamId,
        placement: placementValue,
        kills: parsedKills,
      });
    }

    return payloadEntries;
  };

  const handleSaveStandings = async () => {
    if (!id || !canManageLive || controlRows.length === 0) return;
    const payloadEntries = buildPayloadEntries();
    if (!payloadEntries) return;

    setSavingStandings(true);
    try {
      await tournamentsApi.updateLiveControl(id, {
        match_number: selectedMatchNumber,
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

  const requiredMatchCount =
    controlData?.required_match_count
    ?? matchFlowData?.required_match_count
    ?? activeMatchData?.required_match_count
    ?? tournament?.required_match_count
    ?? 1;
  const flowState = matchFlowData?.flow_state ?? activeMatchData?.flow_state ?? controlData?.flow_state ?? 'next_match_pending';
  const flowMessage = matchFlowData?.status_message ?? activeMatchData?.status_message ?? controlData?.status_message ?? 'Next match starting soon.';
  const isPaused = flowState === 'paused';
  const completedMatchesCount =
    matchFlowData?.completed_matches
    ?? (controlData?.match_plan?.filter((row) => row.status === 'completed').length
      ?? activeMatchData?.match_plan?.filter((row) => row.status === 'completed').length
      ?? 0);
  const canPause = canManageLive && flowState !== 'paused' && flowState !== 'tournament_completed' && flowState !== 'match_live' && completedMatchesCount > 0;
  const canResume = canManageLive && flowState === 'paused';
  const canStartNext = canManageLive && (flowState === 'next_match_pending' || flowState === 'match_completed');

  const selectedMatchPlanRow: TournamentMatchPlanRowApi | null = useMemo(() => {
    const rows = controlData?.match_plan ?? matchFlowData?.match_plan ?? activeMatchData?.match_plan ?? [];
    return rows.find((row) => row.match_number === selectedMatchNumber) ?? null;
  }, [controlData?.match_plan, matchFlowData?.match_plan, activeMatchData?.match_plan, selectedMatchNumber]);

  const availableRecipientModes = useMemo<RoomCodeRecipientMode[]>(() => {
    if (!roomCodeRecipients) return [];
    if (roomCodeRecipients.team_size === 'solo') return roomCodeRecipients.recipient_modes.solo;
    return roomCodeRecipients.recipient_modes.team;
  }, [roomCodeRecipients]);

  const isTeamSelectionMode = recipientMode === 'selected_team_captains' || recipientMode === 'selected_team_players';
  const isSoloSelectionMode = recipientMode === 'selected_solo_players';

  const toggleRoomTeamSelection = (teamId: string) => {
    setSelectedRoomTeamIds((prev) => (
      prev.includes(teamId) ? prev.filter((idValue) => idValue !== teamId) : [...prev, teamId]
    ));
  };

  const toggleRoomUserSelection = (userId: string) => {
    setSelectedRoomUserIds((prev) => (
      prev.includes(userId) ? prev.filter((idValue) => idValue !== userId) : [...prev, userId]
    ));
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

  const handleCompleteCurrentMatch = async () => {
    if (!id || !canManageLive || controlRows.length === 0) return;
    const payloadEntries = buildPayloadEntries();
    if (!payloadEntries) return;

    setUpdatingStatus(true);
    try {
      await tournamentsApi.updateLiveControl(id, {
        match_number: selectedMatchNumber,
        mark_completed: true,
        entries: payloadEntries,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['live-control', id] }),
        queryClient.invalidateQueries({ queryKey: ['match-flow', id] }),
        queryClient.invalidateQueries({ queryKey: ['active-match', id] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tournament(id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(id) }),
      ]);
      notify('success', 'Match completed', 'Current match closed. Pause/Resume and next-match controls updated.');
    } catch (error) {
      notify('warning', 'Unable to complete match', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleFlowAction = async (action: 'pause' | 'resume' | 'start_next_match') => {
    if (!id || !canManageLive) return;
    setUpdatingStatus(true);
    try {
      await tournamentsApi.updateMatchFlow(id, action);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['match-flow', id] }),
        queryClient.invalidateQueries({ queryKey: ['active-match', id] }),
        queryClient.invalidateQueries({ queryKey: ['live-control', id] }),
      ]);
      if (action === 'pause') notify('success', 'Tournament paused', 'Teams can rest now.');
      if (action === 'resume') notify('success', 'Tournament resumed', 'Next match can be started.');
      if (action === 'start_next_match') notify('success', 'Next match started', 'Live scoring is active.');
    } catch (error) {
      notify('warning', 'Flow update failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSendRoomCodeEmails = async () => {
    if (!id || !canManageLive) return;
    if (!roomCode.trim()) {
      notify('warning', 'Missing room code', 'Please enter a room code before sending.');
      return;
    }
    if (isTeamSelectionMode && selectedRoomTeamIds.length === 0 && selectedRoomUserIds.length === 0) {
      notify('warning', 'Select recipients', 'Pick at least one team or recipient.');
      return;
    }
    if (isSoloSelectionMode && selectedRoomUserIds.length === 0) {
      notify('warning', 'Select recipients', 'Pick at least one solo player.');
      return;
    }

    const confirmMessage = `Send room code for Match ${selectedMatchNumber} to selected recipients?`;
    if (!window.confirm(confirmMessage)) return;

    setSendingRoomCodeEmails(true);
    try {
      const payload = await tournamentsApi.sendRoomCodeEmails(id, {
        match_number: selectedMatchNumber,
        room_code: roomCode.trim(),
        room_password: roomPassword.trim() || undefined,
        instructions: roomInstructions.trim() || undefined,
        custom_message: roomMessage.trim() || undefined,
        recipient_mode: recipientMode,
        selected_team_ids: selectedRoomTeamIds,
        selected_user_ids: selectedRoomUserIds,
      });
      await queryClient.invalidateQueries({ queryKey: ['room-code-history', id] });
      notify(
        payload.failed > 0 ? 'warning' : 'success',
        payload.failed > 0 ? 'Room code emails partially sent' : 'Room code emails sent',
        `Sent: ${payload.sent}, Failed: ${payload.failed}, Skipped: ${payload.skipped}`,
      );
    } catch (error) {
      notify('warning', 'Room code email send failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSendingRoomCodeEmails(false);
    }
  };

  const handleResendRoomCodeEmails = async (dispatchId: string) => {
    if (!id || !canManageLive) return;
    if (!window.confirm('Resend this room code dispatch to recipients?')) return;

    setResendingDispatchId(dispatchId);
    try {
      const payload = await tournamentsApi.resendRoomCodeEmails(id, {
        dispatch_id: dispatchId,
        force_resend: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['room-code-history', id] });
      notify(
        payload.failed > 0 ? 'warning' : 'success',
        payload.failed > 0 ? 'Room code resend partially sent' : 'Room code resend completed',
        `Sent: ${payload.sent}, Failed: ${payload.failed}, Skipped: ${payload.skipped}`,
      );
    } catch (error) {
      notify('warning', 'Room code resend failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setResendingDispatchId(null);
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
                    {isPaused && <Badge variant="warning" size="sm">Paused</Badge>}
                    {flowState === 'next_match_pending' && <Badge variant="cyan" size="sm">Waiting</Badge>}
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
                    <p className="font-display text-2xl font-bold text-danger-400">Match {selectedMatchNumber}</p>
                    <p className="text-2xs text-slate-500">
                      {requiredMatchCount > 1 ? `of ${requiredMatchCount}` : 'Single match'}
                      {(selectedMatchPlanRow?.map || activeMatchData?.active_match_map)
                        ? ` • ${selectedMatchPlanRow?.map ?? activeMatchData?.active_match_map}`
                        : ''}
                    </p>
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
                  {!isEnded && <p className="text-2xs text-slate-500 mt-0.5">{flowMessage}</p>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
          <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
          <div className="xl:col-span-3">
            <div className="arena-card mb-4 border border-cyan-500/20 bg-cyan-500/5 px-4 py-3">
              <p className="text-sm text-cyan-300 font-semibold">{flowMessage}</p>
              {isPaused && <p className="text-xs text-slate-400 mt-1">Tournament paused. Teams are resting.</p>}
              {flowState === 'next_match_pending' && <p className="text-xs text-slate-400 mt-1">Next match starting soon.</p>}
            </div>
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
                            const teamLogoUrl = teamLogoById.get(entry.teamId);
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
                                    {teamLogoUrl ? (
                                      <img
                                        src={teamLogoUrl}
                                        alt={`${entry.teamName} logo`}
                                        className="h-10 w-10 rounded-lg border border-arena-border/70 object-cover bg-arena-surface"
                                        loading="lazy"
                                      />
                                    ) : (
                                      <div className={`arena-team-badge${getBadgeTone(entry.rank)}`}>
                                        {getTeamCode(entry.teamName)}
                                      </div>
                                    )}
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
                    {(isUpcoming || canStartNext) && (
                      <button
                        type="button"
                        onClick={() => handleFlowAction('start_next_match')}
                        disabled={updatingStatus || !canStartNext}
                        className="px-3 py-2 rounded-lg bg-success-500/20 border border-success-500/40 text-success-300 text-sm font-semibold hover:bg-success-500/25 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5"><Play size={14} /> Start Next Match</span>
                      </button>
                    )}
                    {!isEnded && (
                      <button
                        type="button"
                        onClick={() => handleFlowAction('pause')}
                        disabled={updatingStatus || !canPause}
                        title={canPause ? 'Pause tournament between matches.' : 'Pause becomes available after a match is completed.'}
                        className="px-3 py-2 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-sm font-semibold hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5"><Pause size={14} /> Pause</span>
                      </button>
                    )}
                    {!isEnded && (
                      <button
                        type="button"
                        onClick={() => handleFlowAction('resume')}
                        disabled={updatingStatus || !canResume}
                        title={canResume ? 'Resume tournament flow.' : 'Resume is available when tournament is paused.'}
                        className="px-3 py-2 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-sm font-semibold hover:bg-cyan-500/25 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5"><Play size={14} /> Resume</span>
                      </button>
                    )}
                    {!isEnded && flowState === 'match_live' && (
                      <button
                        type="button"
                        onClick={handleCompleteCurrentMatch}
                        disabled={updatingStatus || savingStandings || controlRows.length === 0}
                        title="Complete the current match and lock its standings."
                        className="px-3 py-2 rounded-lg bg-primary-500/20 border border-primary-500/40 text-primary-300 text-sm font-semibold hover:bg-primary-500/25 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5"><Flag size={14} /> Complete Match</span>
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

                {controlData?.match_plan?.length ? (
                  <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-3 items-end">
                    <label className="block">
                      <span className="text-2xs uppercase tracking-[0.16em] text-slate-500 block mb-1">Active Match</span>
                      <select
                        value={selectedMatchNumber}
                        onChange={(event) => {
                          const nextMatchNumber = Number(event.target.value);
                          const selectedRow = controlData.match_plan.find((row) => row.match_number === nextMatchNumber);
                          if (!selectedRow) return;
                          const isPreviousCompleted = !isEnded && selectedRow.status === 'completed';
                          if (isPreviousCompleted) return;
                          setSelectedMatchNumber(nextMatchNumber);
                        }}
                        className="arena-input h-10 w-full"
                        disabled={!canManageLive}
                      >
                        {controlData.match_plan.map((row) => (
                          <option
                            key={row.match_id}
                            value={row.match_number}
                            className="bg-arena-surface"
                            disabled={!isEnded && row.status === 'completed'}
                          >
                            Match {row.match_number} - {row.map}{!isEnded && row.status === 'completed' ? ' (Completed)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="rounded-lg border border-arena-border bg-arena-surface/40 px-3 py-2">
                      <p className="text-2xs uppercase tracking-[0.14em] text-slate-500">Selected Map</p>
                      <p className="text-sm text-white font-semibold">{selectedMatchPlanRow?.map ?? controlData.current_match_map}</p>
                    </div>
                  </div>
                ) : null}

                <div className="rounded-lg border border-arena-border bg-arena-surface/30 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-sm font-semibold text-white inline-flex items-center gap-2">
                        <Mail size={14} className="text-cyan-400" />
                        Send Room Code Emails
                      </p>
                      <p className="text-2xs text-slate-500 mt-1">Only registered participants of this tournament will receive room details.</p>
                    </div>
                    <span className="text-2xs text-slate-400">Match {selectedMatchNumber}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-2xs uppercase tracking-[0.14em] text-slate-500 block mb-1">Room Code</span>
                      <input
                        type="text"
                        value={roomCode}
                        onChange={(event) => setRoomCode(event.target.value)}
                        placeholder="Enter room code"
                        className="arena-input h-10 w-full"
                      />
                    </label>
                    <label className="block">
                      <span className="text-2xs uppercase tracking-[0.14em] text-slate-500 block mb-1">Room Password (Optional)</span>
                      <input
                        type="text"
                        value={roomPassword}
                        onChange={(event) => setRoomPassword(event.target.value)}
                        placeholder="Enter room password"
                        className="arena-input h-10 w-full"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="text-2xs uppercase tracking-[0.14em] text-slate-500 block mb-1">Recipient Type</span>
                    <select
                      value={recipientMode}
                      onChange={(event) => {
                        setRecipientMode(event.target.value as RoomCodeRecipientMode);
                        setSelectedRoomTeamIds([]);
                        setSelectedRoomUserIds([]);
                      }}
                      className="arena-input h-10 w-full"
                    >
                      {availableRecipientModes.map((mode) => (
                        <option key={mode} value={mode} className="bg-arena-surface">
                          {mode === 'team_captains' && 'Team Captains Only'}
                          {mode === 'team_players' && 'All Team Players'}
                          {mode === 'selected_team_captains' && 'Selected Team Captains'}
                          {mode === 'selected_team_players' && 'Selected Team Players'}
                          {mode === 'solo_players' && 'All Solo Players'}
                          {mode === 'selected_solo_players' && 'Selected Solo Players'}
                        </option>
                      ))}
                    </select>
                  </label>

                  {isTeamSelectionMode && (
                    <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 p-2 max-h-40 overflow-y-auto space-y-1.5">
                      {roomCodeRecipients?.teams?.length ? roomCodeRecipients.teams.map((team) => (
                        <label key={team.team_id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-arena-surface">
                          <span className="text-xs text-slate-200">{team.team_name}</span>
                          <input
                            type="checkbox"
                            checked={selectedRoomTeamIds.includes(team.team_id)}
                            onChange={() => toggleRoomTeamSelection(team.team_id)}
                          />
                        </label>
                      )) : (
                        <p className="text-2xs text-slate-500 px-2 py-1">No registered teams found.</p>
                      )}
                    </div>
                  )}

                  {isSoloSelectionMode && (
                    <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 p-2 max-h-40 overflow-y-auto space-y-1.5">
                      {roomCodeRecipients?.solo_players?.length ? roomCodeRecipients.solo_players.map((player) => (
                        <label key={player.user_id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-arena-surface">
                          <span className="text-xs text-slate-200 truncate">{player.username} <span className="text-slate-500">({player.email})</span></span>
                          <input
                            type="checkbox"
                            checked={selectedRoomUserIds.includes(player.user_id)}
                            onChange={() => toggleRoomUserSelection(player.user_id)}
                          />
                        </label>
                      )) : (
                        <p className="text-2xs text-slate-500 px-2 py-1">No registered solo players found.</p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-2xs uppercase tracking-[0.14em] text-slate-500 block mb-1">Organizer Instructions</span>
                      <textarea
                        value={roomInstructions}
                        onChange={(event) => setRoomInstructions(event.target.value)}
                        rows={3}
                        className="arena-input w-full resize-y min-h-[84px]"
                        placeholder="Match timings, lineup rules, join guidance..."
                      />
                    </label>
                    <label className="block">
                      <span className="text-2xs uppercase tracking-[0.14em] text-slate-500 block mb-1">Custom Message</span>
                      <textarea
                        value={roomMessage}
                        onChange={(event) => setRoomMessage(event.target.value)}
                        rows={3}
                        className="arena-input w-full resize-y min-h-[84px]"
                        placeholder="Any additional note for participants..."
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleSendRoomCodeEmails}
                      disabled={sendingRoomCodeEmails || !roomCode.trim()}
                      className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-sm font-semibold hover:bg-cyan-500/25 disabled:opacity-60"
                    >
                      <span className="inline-flex items-center gap-1.5"><Send size={14} /> Send Room Code Emails</span>
                    </button>
                  </div>

                  <div className="border-t border-arena-border pt-3">
                    <p className="text-2xs uppercase tracking-[0.14em] text-slate-500 mb-2 inline-flex items-center gap-1.5">
                      <History size={12} />
                      Recent Room Code Email History
                    </p>
                    <div className="space-y-2">
                      {roomCodeHistory.length === 0 ? (
                        <p className="text-2xs text-slate-500">No room code dispatch history yet.</p>
                      ) : (
                        roomCodeHistory.slice(0, 5).map((row) => (
                          <div key={row.id} className="rounded-lg border border-arena-border/70 bg-arena-surface/40 px-3 py-2 flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs text-white">Match {row.match_number} · {row.recipient_mode.replace(/_/g, ' ')}</p>
                              <p className="text-2xs text-slate-500">
                                Sent {row.sent_count}/{row.total_recipients} · Failed {row.failed_count}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleResendRoomCodeEmails(row.id)}
                              disabled={resendingDispatchId === row.id}
                              className="px-2.5 py-1.5 rounded-md border border-arena-border text-2xs text-slate-200 hover:bg-arena-surface disabled:opacity-60"
                            >
                              Resend
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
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
              <div className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between rounded-lg border border-gold-500/25 bg-gold-500/5 px-2.5 py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold-300">
                    <Trophy size={14} strokeWidth={2.4} />
                    Winner
                  </span>
                  <span className="text-xs font-bold text-gold-300">{formatCurrency(rewardByRank.winner)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-400/20 bg-slate-500/5 px-2.5 py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Medal size={14} strokeWidth={2.3} />
                    1st Runner-Up
                  </span>
                  <span className="text-xs font-semibold text-slate-200">{formatCurrency(rewardByRank.runnerUp1)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-amber-700/25 bg-amber-700/5 px-2.5 py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
                    <Award size={14} strokeWidth={2.3} />
                    2nd Runner-Up
                  </span>
                  <span className="text-xs font-semibold text-amber-300">{formatCurrency(rewardByRank.runnerUp2)}</span>
                </div>
                {tournament.mvp_prize > 0 && (
                  <div className="flex items-center justify-between border-t border-arena-border pt-2.5">
                    <span className="inline-flex items-center gap-1.5 text-2xs text-cyan-400 font-semibold">
                      <Star size={13} fill="currentColor" />
                      MVP Prize
                    </span>
                    <span className="text-xs font-bold text-cyan-400">
                      {formatCurrency(tournament.mvp_prize)}
                    </span>
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>
          </div>
        </div>
    </PageShell>
  );
}
