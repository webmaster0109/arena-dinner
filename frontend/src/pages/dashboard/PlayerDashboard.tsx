import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Trophy, Users, Wallet,
  TrendingUp, Swords, Calendar, ChevronRight, Gift, Sparkles
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardHeader, CardBody } from '../../components/ui/Card';
import { SkeletonStatCard, SkeletonTournamentCard, Skeleton, SkeletonText } from '../../components/ui/Skeleton';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { TournamentCard } from '../../components/tournament/TournamentCard';
import { useAuth } from '../../context/AuthContext';
import {
  dashboardsApi,
  type PlayerDashboardData,
  type PlayerTournamentsData,
} from '../../lib/api';
import { formatTimeLeft } from '../../lib/utils';

const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';

function ApprovalBadge({ status }: { status: 'pending' | 'approved' | 'rejected' }) {
  if (status === 'approved') return <Badge variant="success" size="sm">Approved</Badge>;
  if (status === 'rejected') return <Badge variant="danger" size="sm">Rejected</Badge>;
  return <Badge variant="neutral" size="sm">Approval Pending</Badge>;
}

function PaymentBadge({ status }: { status: 'pending' | 'paid' | 'refunded' }) {
  if (status === 'paid') return <Badge variant="success" size="sm">Paid</Badge>;
  if (status === 'refunded') return <Badge variant="neutral" size="sm">Refunded</Badge>;
  return <Badge variant="warning" size="sm">Payment Pending</Badge>;
}

export function PlayerDashboard() {
  const { profile } = useAuth();
  const [dashboardData, setDashboardData] = useState<PlayerDashboardData | null>(null);
  const [tournamentsData, setTournamentsData] = useState<PlayerTournamentsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [dashboardResponse, tournamentsResponse] = await Promise.all([
          dashboardsApi.player(),
          dashboardsApi.playerTournaments(),
        ]);
        if (!active) return;
        setDashboardData(dashboardResponse);
        setTournamentsData(tournamentsResponse);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <PageShell variant="dashboard">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <Skeleton height={32} width={240} />
              <Skeleton height={14} width={180} />
            </div>
            <Skeleton height={36} width={160} rounded="lg" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonStatCard key={i} />)}
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <div className="xl:col-span-2 space-y-4">
              <Skeleton height={22} width={160} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SkeletonTournamentCard />
                <SkeletonTournamentCard />
              </div>
            </div>
            <div className="space-y-4">
              <div className="arena-card p-5 space-y-3">
                <Skeleton height={18} width={100} />
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton height={36} width={36} rounded="full" />
                    <SkeletonText lines={2} className="flex-1" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </PageShell>
    );
  }

  const stats = dashboardData?.stats ?? {
    active_registrations: 0,
    team_members: 0,
    wallet_balance: profile?.wallet_balance ?? 0,
    total_earnings: 0,
  };

  const registeredTournaments = tournamentsData?.registered ?? [];
  const schedule = dashboardData?.schedule ?? [];
  const teamRoster = dashboardData?.team_roster ?? [];

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">
              Welcome back, <span className="text-gold-400">{profile?.username ?? 'Player'}</span>
            </h1>
            <p className="text-slate-400 text-sm mt-0.5">Here's your tournament overview</p>
          </div>
          <Link to="/tournaments">
            <Button icon={<Swords size={16} />} size="sm">
              Browse Tournaments
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              label: 'Active Registrations',
              value: stats.active_registrations.toString(),
              sub: 'in ongoing/open tournaments',
              icon: <Trophy size={20} />,
              color: 'text-gold-400',
              bg: 'bg-gold-500/10',
            },
            {
              label: 'Team Members',
              value: stats.team_members.toString(),
              sub: 'across your teams',
              icon: <Users size={20} />,
              color: 'text-cyan-400',
              bg: 'bg-cyan-500/10',
            },
            {
              label: 'Wallet Balance',
              value: `₹${(stats.wallet_balance / 100).toLocaleString()}`,
              sub: 'available',
              icon: <Wallet size={20} />,
              color: 'text-success-400',
              bg: 'bg-success-500/10',
            },
            {
              label: 'Total Earnings',
              value: `₹${(stats.total_earnings / 100).toLocaleString()}`,
              sub: 'lifetime',
              icon: <TrendingUp size={20} />,
              color: 'text-gold-400',
              bg: 'bg-gold-500/10',
            },
          ].map((stat) => (
            <Card key={stat.label}>
              <CardBody className="flex items-center gap-4">
                <div className={`w-12 h-12 rounded-xl ${stat.bg} flex items-center justify-center ${stat.color} flex-shrink-0`}>
                  {stat.icon}
                </div>
                <div>
                  <p className="text-2xl font-bold font-display text-white">{stat.value}</p>
                  <p className="text-2xs text-slate-500 uppercase tracking-wider">{stat.label}</p>
                  <p className="text-xs text-slate-500">{stat.sub}</p>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-white">Your Next Match</h2>
            </div>

            {registeredTournaments.length === 0 ? (
              <div className="arena-card p-5 text-slate-500 text-sm">No upcoming tournaments yet.</div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {registeredTournaments.map((entry) => {
                  const tournament = entry.tournament;

                  return (
                    <TournamentCard
                      key={entry.registration_id}
                      tournament={{ ...tournament, banner_url: tournament.banner_url || fallbackBanner }}
                      linkTo={`/tournaments/${tournament.id}`}
                      actionLabel={tournament.status === 'ongoing' ? 'Watch Live' : 'View Details'}
                      extraBadges={
                        <>
                          <ApprovalBadge status={entry.approval_status} />
                          <PaymentBadge status={entry.payment_status} />
                        </>
                      }
                      bottomMeta={
                        <div className="grid grid-cols-2 gap-2">
                          <p>Team: <span className="text-white">{entry.team.name}</span></p>
                          <p>Slot: <span className="text-white">{entry.slot_number ?? 'TBD'}</span></p>
                        </div>
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Users size={18} className="text-cyan-400" />
                  <h3 className="font-display font-bold text-white">My Team</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-2 pt-0">
                {teamRoster.length === 0 ? (
                  <p className="text-sm text-slate-500">No team roster available yet.</p>
                ) : (
                  teamRoster.map((member) => (
                    <div key={member.id} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-700 to-slate-800 flex items-center justify-center text-xs font-bold text-slate-300">
                        {member.username[0]}
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-white">{member.username}</p>
                      </div>
                      {member.is_captain && <Badge variant="gold" size="sm">Captain</Badge>}
                    </div>
                  ))
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Calendar size={18} className="text-cyan-400" />
                  <h3 className="font-display font-bold text-white">Upcoming Schedule</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-3 pt-0">
                {schedule.length === 0 ? (
                  <p className="text-sm text-slate-500">No upcoming schedule yet.</p>
                ) : (
                  schedule.map((tournament) => (
                    <div key={tournament.id} className="flex items-center gap-3">
                      <div className="w-2 h-2 rounded-full bg-gold-500 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">{tournament.title}</p>
                        <p className="text-2xs text-slate-500">{formatTimeLeft(tournament.start_date)}</p>
                      </div>
                    </div>
                  ))
                )}
              </CardBody>
            </Card>

            <div className="pt-2">
              <Link to="/dashboard/referrals">
                <div className="arena-card p-4 border-gold-500/20 bg-gradient-to-br from-gold-500/10 to-gold-700/5 hover:border-gold-500/40 hover:bg-gold-500/15 transition-all cursor-pointer">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gold-500/20 border border-gold-500/30 flex items-center justify-center flex-shrink-0">
                      <Gift size={18} className="text-gold-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-bold text-white text-sm">Referral Rewards</p>
                        <Sparkles size={12} className="text-gold-400" />
                      </div>
                      <p className="text-2xs text-slate-400 mt-0.5">Invite friends, earn wallet credits</p>
                    </div>
                    <ChevronRight size={16} className="text-gold-500 flex-shrink-0" />
                  </div>
                </div>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
