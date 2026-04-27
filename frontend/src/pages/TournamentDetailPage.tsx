import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  Calendar, Users, Zap, Trophy, Clock, ChevronRight,
  Shield, ArrowLeft, ExternalLink, Crown, Medal, Award, Star
} from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Skeleton, SkeletonText, SkeletonTableRows } from '../components/ui/Skeleton';
import { formatCurrency, formatDate, formatTimeLeft, getStatusConfig, getGameConfig, getTeamSizeLabel } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { useSiteSettings } from '../context/SiteSettingsContext';
import { ApiError, dashboardsApi, tournamentsApi, type LeaderboardEntryApi, type TournamentTeam } from '../lib/api';
import { openCashfreeCheckout } from '../lib/cashfree';
import type { Tournament } from '../types/database';

type Tab = 'overview' | 'teams' | 'leaderboard';
const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';

function getTeamCode(teamName: string) {
  const words = teamName.replace(/[^a-zA-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const code = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : teamName.slice(0, 2);
  return code.toUpperCase();
}

function getBadgeTone(index: number) {
  if (index === 0) return '';
  if (index === 1) return ' silver';
  if (index === 2) return ' bronze';
  return ' dark';
}

function PrizeRankMark({ rank }: { rank: number }) {
  const iconClass = 'h-4 w-4 shrink-0';
  if (rank === 1) {
    return (
      <span className="inline-flex items-center gap-2 rank-gold text-base">
        <Crown className={iconClass} strokeWidth={2.5} />
        <span>#{rank}</span>
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex items-center gap-2 rank-silver">
        <Medal className={iconClass} strokeWidth={2.5} />
        <span>#{rank}</span>
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex items-center gap-2 rank-bronze">
        <Award className={iconClass} strokeWidth={2.5} />
        <span>#{rank}</span>
      </span>
    );
  }
  return <span className="text-slate-400">#{rank}</span>;
}

async function verifyTournamentPaymentWithRetry(
  tournamentId: string,
  transactionId: string,
  cashfreeOrderId: string
) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await dashboardsApi.registerPlayerTournament(tournamentId, {
        payment_method: 'cashfree',
        payment_transaction_id: transactionId,
        cashfree_order_id: cashfreeOrderId,
      });
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : 'Payment verification failed';
      if (!/not captured|verifying|try again/i.test(message) || attempt === 4) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  throw (lastError instanceof Error ? lastError : new Error('Payment verification failed'));
}

export function TournamentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();
  const { settings: siteSettings } = useSiteSettings();
  const { notify } = useNotification();
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [teams, setTeams] = useState<TournamentTeam[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryApi[]>([]);
  const [isRegistered, setIsRegistered] = useState(false);
  const [registrationChecked, setRegistrationChecked] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [loading, setLoading] = useState(true);

  const handleRegisterTeam = async () => {
    if (!id || !tournament || !profile || (profile.role !== 'player' && profile.role !== 'captain')) return;
    const baseAmount = tournament.entry_fee;
    const feePercent = siteSettings.gst_enabled ? Number(siteSettings.gst_percentage || 0) : 0;
    const feeAmount = Math.round(baseAmount * (feePercent / 100));
    const totalPayable = baseAmount + feeAmount;

    // Optimistic: flip the registered flag immediately for free/wallet paths
    const isFreeOrWallet = tournament.entry_fee <= 0 || (profile.wallet_balance ?? 0) >= totalPayable;
    if (isFreeOrWallet) {
      setIsRegistered(true);
      setRegistrationChecked(true);
    }

    setRegistering(true);
    try {
      if (tournament.entry_fee > 0) {
        const profilePhone = (profile.phone_number ?? '').trim();
        if (!profilePhone) {
          notify(
            'warning',
            'Phone number required',
            'Add and verify your phone number before making a payment.'
          );
          navigate(`/dashboard/profile?payment_phone=required&next=${encodeURIComponent(`/tournaments/${id}`)}`);
          return;
        }
        const phoneStatus = await dashboardsApi.phoneVerificationStatus();
        if (!phoneStatus.verified) {
          notify(
            'warning',
            'Phone verification required',
            'Verify your phone number from profile before making a payment.'
          );
          navigate(`/dashboard/profile?payment_phone=verify&next=${encodeURIComponent(`/tournaments/${id}`)}`);
          return;
        }
      }

      let registerPayload:
        | {
            payment_method?: 'wallet' | 'cashfree' | 'free';
            payment_transaction_id?: string;
            cashfree_order_id?: string;
          }
        | undefined;

      if (tournament.entry_fee <= 0) {
        registerPayload = { payment_method: 'free' };
      } else if ((profile.wallet_balance ?? 0) >= totalPayable) {
        registerPayload = { payment_method: 'wallet' };
      } else {
        const order = await dashboardsApi.createTournamentPaymentOrder(id);
        try {
          await openCashfreeCheckout({
            paymentSessionId: order.payment_session_id,
            orderId: order.order_id,
          });
          const confirmed = await verifyTournamentPaymentWithRetry(id, order.transaction_id, order.order_id);
          setIsRegistered(true);
          setRegistrationChecked(true);
          await refreshProfile();
          const detail = confirmed.invoice_number
            ? `${confirmed.detail} Invoice ${confirmed.invoice_number} has been emailed to you.`
            : confirmed.detail;
          notify('success', 'Registration confirmed', detail);
          return;
        } catch (paymentError) {
          const reason = paymentError instanceof Error ? paymentError.message : 'Payment was not completed';
          try {
            await dashboardsApi.markTournamentPaymentFailed(id, {
              payment_transaction_id: order.transaction_id,
              reason,
            });
          } catch {
            // ignore secondary failure status updates
          }
          throw paymentError;
        }
      }

      const payload = await dashboardsApi.registerPlayerTournament(id, registerPayload);
      setIsRegistered(true);
      setRegistrationChecked(true);
      await refreshProfile();
      const detail = payload.invoice_number
        ? `${payload.detail} Invoice ${payload.invoice_number} has been emailed to you.`
        : payload.detail;
      notify('success', 'Registration confirmed', detail);
    } catch (error) {
      // Roll back optimistic registration flag
      setIsRegistered(false);
      setRegistrationChecked(true);
      if (error instanceof ApiError && error.status === 412) {
        notify('warning', 'Phone verification required', error.detail);
        navigate(`/dashboard/profile?payment_phone=verify&next=${encodeURIComponent(`/tournaments/${id}`)}`);
        return;
      }
      notify('warning', 'Registration failed', error instanceof Error ? error.message : 'Unable to register team');
    } finally {
      setRegistering(false);
    }
  };

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }

    let active = true;

    const load = async () => {
      setLoading(true);
      setRegistrationChecked(!(user && (profile?.role === 'player' || profile?.role === 'captain')));
      try {
        const tournamentData = await tournamentsApi.detail(id);
        const [teamsResult, leaderboardResult, registrationsResult] = await Promise.allSettled([
          tournamentsApi.teams(id),
          tournamentsApi.leaderboard(id),
          user && (profile?.role === 'player' || profile?.role === 'captain')
            ? dashboardsApi.playerTournaments()
            : Promise.resolve(null),
        ]);

        if (!active) return;
        setTournament(tournamentData);
        setTeams(teamsResult.status === 'fulfilled' ? teamsResult.value : []);
        setLeaderboard(leaderboardResult.status === 'fulfilled' ? leaderboardResult.value : []);
        if (registrationsResult.status === 'fulfilled' && registrationsResult.value) {
          setIsRegistered(
            registrationsResult.value.registered.some((entry) => entry.tournament.id === id)
          );
        } else {
          setIsRegistered(false);
        }
      } catch {
        if (!active) return;
        setTournament(null);
        setTeams([]);
        setLeaderboard([]);
        setIsRegistered(false);
      } finally {
        if (active) {
          setLoading(false);
          setRegistrationChecked(true);
        }
      }
    };

    load();

    return () => {
      active = false;
    };
  }, [id, user, profile?.role]);

  if (loading) {
    return (
      <PageShell variant="public">
        <div className="max-w-7xl mx-auto px-6 py-10 space-y-6">
          <div className="h-64 rounded-lg skeleton-shimmer" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <Skeleton height={36} width="60%" />
              <SkeletonText lines={3} />
              <div className="flex gap-3 mt-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="arena-card p-4 flex-1 space-y-2">
                    <Skeleton height={11} width="50%" />
                    <Skeleton height={22} width="70%" />
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-4">
              <div className="arena-card p-5 space-y-3">
                <Skeleton height={18} width="60%" />
                <Skeleton height={40} width="80%" />
                <Skeleton height={14} width="90%" />
                <Skeleton height={44} className="w-full" rounded="lg" />
              </div>
            </div>
          </div>
          <div className="arena-card overflow-hidden">
            <div className="px-5 py-4 border-b border-arena-border">
              <Skeleton height={14} width={120} />
            </div>
            <div className="arena-table-wrap"><table className="w-full">
              <tbody><SkeletonTableRows rows={6} cols={4} /></tbody>
            </table></div>
          </div>
        </div>
      </PageShell>
    );
  }

  if (!tournament) {
    return (
      <PageShell variant="public">
        <div className="max-w-7xl mx-auto px-6 py-16 text-center">
          <p className="text-slate-400">Tournament not found.</p>
          <Link to="/tournaments" className="text-gold-400 hover:text-gold-300 text-sm font-semibold mt-3 inline-block">
            Back to tournaments
          </Link>
        </div>
      </PageShell>
    );
  }

  const statusConfig = getStatusConfig(tournament.status);
  const gameConfig = getGameConfig(tournament.game);

  const prizeRows = tournament.prize_distribution
    ? Object.entries(tournament.prize_distribution).map(([rank, amount]) => ({
        rank: parseInt(rank),
        amount: amount as number,
      })).sort((a, b) => a.rank - b.rank)
    : [];

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'teams', label: `Teams (${teams.length})` },
    { key: 'leaderboard', label: 'Leaderboard' },
  ];

  const openSlots = Math.max(0, tournament.total_slots - teams.length);
  const entryBaseAmount = tournament.entry_fee;
  const entryFeePercent = siteSettings.gst_enabled ? Number(siteSettings.gst_percentage || 0) : 0;
  const entryFeeAmount = Math.round(entryBaseAmount * (entryFeePercent / 100));
  const entryGrandTotal = entryBaseAmount + entryFeeAmount;

  return (
    <PageShell variant="public">
      <div className="relative h-72 overflow-hidden">
        <img
          src={tournament.banner_url || fallbackBanner}
          alt={tournament.title}
          width={1920}
          height={400}
          className="w-full h-full object-cover"
          loading="eager"
          fetchPriority="high"
          onError={(event) => {
            event.currentTarget.src = fallbackBanner;
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-arena-bg via-arena-bg/60 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 max-w-7xl mx-auto px-6 pb-6">
          <Link
            to="/tournaments"
            className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white mb-4 transition-colors"
          >
            <ArrowLeft size={16} />
            Back to Tournaments
          </Link>
          <div className="flex items-end justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge variant={gameConfig.variant}>{gameConfig.label}</Badge>
                <Badge variant={statusConfig.variant} dot={statusConfig.dot}>
                  {statusConfig.label}
                </Badge>
                {tournament.status === 'ongoing' && (
                  <Badge variant="cyan">Match In Progress</Badge>
                )}
              </div>
              <h1 className="font-display text-4xl md:text-5xl font-bold text-white">
                {tournament.title}
              </h1>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6">
        <div className="flex gap-8 flex-col lg:flex-row">
          <div className="flex-1 min-w-0">
            <div className="flex gap-0 border-b border-arena-border mb-6 -mt-px overflow-x-auto">
              {tabs.map((tab) => (
                <button
                  type="button"
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  aria-pressed={activeTab === tab.key}
                  className={`px-5 py-3 text-sm font-semibold whitespace-nowrap transition-colors
                    ${activeTab === tab.key ? 'tab-active' : 'tab-inactive'}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === 'overview' && (
              <div className="space-y-6 animate-fade-in">
                <Card>
                  <CardHeader>
                    <h2 className="font-display text-lg font-bold text-white">About This Tournament</h2>
                  </CardHeader>
                  <CardBody>
                    <p className="text-slate-300 leading-relaxed">{tournament.description}</p>
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader>
                    <h2 className="font-display text-lg font-bold text-white">Prize Distribution</h2>
                  </CardHeader>
                  <CardBody className="p-0">
                    <div className="arena-table-wrap">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-arena-border">
                            <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Rank</th>
                            <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Prize</th>
                          </tr>
                        </thead>
                        <tbody>
                          {prizeRows.map(({ rank, amount }) => (
                            <tr key={rank} className="border-b border-arena-border/50 last:border-0">
                              <td className="px-5 py-3 text-sm">
                                <PrizeRankMark rank={rank} />
                              </td>
                              <td className="px-5 py-3 text-right">
                                <span className="font-bold text-white">{formatCurrency(amount)}</span>
                              </td>
                            </tr>
                          ))}
                          {tournament.mvp_prize > 0 && (
                            <tr className="border-t border-arena-border/50 bg-cyan-500/5">
                              <td className="px-5 py-3 text-sm text-cyan-400 font-semibold">
                                <span className="inline-flex items-center gap-2">
                                  <Star size={16} className="text-cyan-300" fill="currentColor" />
                                  MVP Prize
                                </span>
                              </td>
                              <td className="px-5 py-3 text-right font-bold text-cyan-400">
                                <span className="inline-flex items-center justify-end gap-2">
                                  <Zap size={15} className="text-cyan-300" />
                                  {formatCurrency(tournament.mvp_prize)}
                                </span>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardBody>
                </Card>

                {tournament.rules && (
                  <Card>
                    <CardHeader>
                      <div className="flex items-center gap-2">
                        <Shield size={18} className="text-gold-400" />
                        <h2 className="font-display text-lg font-bold text-white">Rules & Guidelines</h2>
                      </div>
                    </CardHeader>
                    <CardBody>
                      <p className="text-slate-300 leading-relaxed whitespace-pre-wrap text-sm">
                        {tournament.rules}
                      </p>
                    </CardBody>
                  </Card>
                )}
              </div>
            )}

            {activeTab === 'teams' && (
              <div className="animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {teams.map((team, i) => (
                    <div key={team.id} className="flex items-center gap-3 p-3 arena-card">
                      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-slate-700 to-slate-800 flex items-center justify-center text-sm font-bold text-slate-300 flex-shrink-0">
                        {team.name[0]}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{team.name}</p>
                        <p className="text-2xs text-slate-500">Slot #{i + 1} • Confirmed</p>
                      </div>
                      <Badge variant="success" size="sm">Ready</Badge>
                    </div>
                  ))}
                  {Array.from({ length: openSlots }).map((_, i) => (
                    <div key={`empty-${i}`} className="flex items-center gap-3 p-3 border border-dashed border-arena-border rounded-xl opacity-40">
                      <div className="w-9 h-9 rounded-lg bg-arena-border flex items-center justify-center">
                        <Users size={14} className="text-slate-600" />
                      </div>
                      <p className="text-sm text-slate-600">Slot available</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'leaderboard' && (
              <div className="animate-fade-in">
                {tournament.status === 'open' ? (
                  <div className="text-center py-16 arena-card">
                    <Trophy size={40} className="text-slate-600 mx-auto mb-3" />
                    <p className="text-slate-500 font-medium">Leaderboard will be live during the tournament</p>
                  </div>
                ) : leaderboard.length === 0 ? (
                  <div className="text-center py-16 arena-card">
                    <Trophy size={40} className="text-slate-600 mx-auto mb-3" />
                    <p className="text-slate-500 font-medium">No leaderboard data yet.</p>
                  </div>
                ) : (
                  <Card>
                    <CardHeader>
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-lg font-bold text-white">Overall Standings</h2>
                        {tournament.status === 'ongoing' && <span className="live-indicator">LIVE</span>}
                      </div>
                    </CardHeader>
                    <CardBody className="p-0">
                      <div className="arena-table-wrap"><table className="w-full">
                        <thead>
                          <tr className="border-b border-arena-border">
                            <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">#</th>
                            <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Team</th>
                            <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Kills</th>
                            <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Pts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leaderboard.map((row, i) => (
                            <tr
                              key={row.team_id}
                              className={`border-b border-arena-border/50 last:border-0 transition-colors hover:bg-arena-hover
                                ${i === 0 ? 'bg-gold-500/5' : ''}
                              `}
                            >
                              <td className="px-5 py-3">
                                <span className={`text-sm font-bold ${i === 0 ? 'rank-gold' : i === 1 ? 'rank-silver' : i === 2 ? 'rank-bronze' : 'text-slate-500'}`}>
                                  {row.rank}
                                </span>
                              </td>
                              <td className="px-5 py-3">
                                <span className="arena-team-cell">
                                  <span className={`arena-team-badge${getBadgeTone(i)}`}>{getTeamCode(row.team_name)}</span>
                                  <span>
                                    <span className="arena-team-main">{row.team_name}</span>
                                    <span className="arena-team-sub">Ranked squad</span>
                                  </span>
                                </span>
                              </td>
                              <td className="px-5 py-3 text-right text-sm text-slate-400">{row.kills}</td>
                              <td className="px-5 py-3 text-right">
                                <span className="text-sm font-bold text-gold-400">{row.total_points}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table></div>
                    </CardBody>
                  </Card>
                )}
              </div>
            )}
          </div>

          <div className="lg:w-80 flex-shrink-0 space-y-4">
            <Card glow={tournament.status === 'open' ? 'gold' : 'none'}>
              <CardBody>
                <div className="text-center mb-5">
                  <p className="text-2xs text-slate-500 uppercase tracking-wider mb-1">Total Prize Pool</p>
                  <p className="font-display text-4xl font-bold text-gold-400">
                    {formatCurrency(tournament.prize_pool)}
                  </p>
                </div>

                {tournament.status === 'open' ? (
                  user ? (
                    (profile?.role === 'player' || profile?.role === 'captain') && !registrationChecked ? (
                      <Button fullWidth size="lg" variant="secondary" disabled>
                        Checking registration...
                      </Button>
                    ) : isRegistered ? (
                      <Link to={`/live/${tournament.id}`}>
                        <Button fullWidth size="lg" variant="cyan" icon={<ExternalLink size={16} />} iconPosition="right">
                          Live Leaderboard
                        </Button>
                      </Link>
                    ) : (
                      <Button
                        fullWidth
                        size="lg"
                        icon={<ChevronRight size={18} />}
                        iconPosition="right"
                        loading={registering}
                        onClick={handleRegisterTeam}
                      >
                        {tournament.entry_fee === 0
                          ? 'Register Team — FREE'
                          : (profile?.wallet_balance ?? 0) >= entryGrandTotal
                            ? `Pay via Wallet — ${formatCurrency(entryGrandTotal)}`
                            : `Pay via Cashfree — ${formatCurrency(entryGrandTotal)}`}
                      </Button>
                    )
                  ) : (
                    <Link to="/register">
                      <Button fullWidth size="lg">
                        Sign Up to Register
                      </Button>
                    </Link>
                  )
                ) : tournament.status === 'ongoing' ? (
                  <Link to={`/live/${tournament.id}`}>
                    <Button fullWidth size="lg" variant="cyan" icon={<ExternalLink size={16} />} iconPosition="right">
                      Watch Live
                    </Button>
                  </Link>
                ) : (
                  <Button fullWidth variant="secondary" disabled>
                    Tournament Ended
                  </Button>
                )}
                {tournament.entry_fee > 0 && tournament.status === 'open' && (
                  <div className="mt-4 rounded-xl border border-arena-border bg-arena-bg/60 p-3 space-y-2">
                    <p className="text-2xs uppercase tracking-[0.16em] text-cyan-300">Pricing Summary</p>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-400">Original Amount</span>
                      <span className="text-slate-200">{formatCurrency(entryBaseAmount)}</span>
                    </div>
                    {entryFeeAmount > 0 && (
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-400">GST / Service Fee ({entryFeePercent}%)</span>
                        <span className="text-slate-200">{formatCurrency(entryFeeAmount)}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-sm border-t border-arena-border pt-2">
                      <span className="text-slate-300 font-semibold">{entryFeeAmount > 0 ? 'Grand Total Payable' : 'Total Payable'}</span>
                      <span className="text-gold-400 font-semibold">{formatCurrency(entryGrandTotal)}</span>
                    </div>
                  </div>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <h3 className="font-display font-bold text-white">Tournament Info</h3>
              </CardHeader>
              <CardBody className="space-y-3 pt-0">
                {[
                  { icon: <Users size={16} />, label: 'Format', value: getTeamSizeLabel(tournament.team_size) },
                  { icon: <Trophy size={16} />, label: 'Total Slots', value: `${tournament.total_slots} teams` },
                  {
                    icon: <Users size={16} />,
                    label: 'Slots Left',
                    value: `${openSlots} remaining`,
                  },
                  { icon: <Calendar size={16} />, label: 'Start Date', value: formatDate(tournament.start_date) },
                  {
                    icon: <Clock size={16} />,
                    label: 'Registration',
                    value: formatTimeLeft(tournament.registration_deadline),
                  },
                  { icon: <Zap size={16} />, label: 'MVP Prize', value: tournament.mvp_prize > 0 ? formatCurrency(tournament.mvp_prize) : 'None' },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-slate-500">
                      {item.icon}
                      <span className="text-sm">{item.label}</span>
                    </div>
                    <span className="text-sm font-semibold text-white">{item.value}</span>
                  </div>
                ))}
              </CardBody>
            </Card>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
