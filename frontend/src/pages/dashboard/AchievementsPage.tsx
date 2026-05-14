import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Award,
  CalendarCheck,
  CheckCircle2,
  Coins,
  Flame,
  Gift,
  Lock,
  Medal,
  ShieldCheck,
  Sparkles,
  Trophy,
  Wallet,
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { achievementsApi, type AchievementRecord, type AchievementsOverview } from '../../lib/api';
import { formatCurrency } from '../../lib/utils';

function achievementIcon(category: AchievementRecord['category']) {
  switch (category) {
    case 'streak':
      return <Flame size={18} />;
    case 'tournament':
      return <Trophy size={18} />;
    case 'referral':
      return <Gift size={18} />;
    case 'verification':
      return <ShieldCheck size={18} />;
    default:
      return <Award size={18} />;
  }
}

function statusBadge(achievement: AchievementRecord) {
  if (achievement.status === 'claimed') return <Badge variant="success" size="sm">Claimed</Badge>;
  if (achievement.status === 'unlocked') return <Badge variant="gold" size="sm">Ready</Badge>;
  return <Badge variant="neutral" size="sm">Locked</Badge>;
}

function tierBadge(tier: AchievementRecord['badge_tier']) {
  if (tier === 'gold') return <Badge variant="gold" size="sm">Gold</Badge>;
  if (tier === 'silver') return <Badge variant="cyan" size="sm">Silver</Badge>;
  return <Badge variant="neutral" size="sm">Bronze</Badge>;
}

function StatCard({ label, value, icon, tone }: { label: string; value: ReactNode; icon: ReactNode; tone: string }) {
  return (
    <Card>
      <CardBody className="flex items-center gap-4">
        <div className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${tone}`}>
          {icon}
        </div>
        <div className="min-w-0">
          <p className="font-display text-2xl font-bold text-white truncate">{value}</p>
          <p className="text-2xs text-slate-500 uppercase tracking-wider">{label}</p>
        </div>
      </CardBody>
    </Card>
  );
}

function ProgressBar({ value }: { value: number }) {
  const safeValue = Math.max(0, Math.min(100, Math.round(value || 0)));
  return (
    <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
      <div
        className="h-full rounded-full bg-gradient-to-r from-gold-500 to-cyan-400"
        style={{ width: `${safeValue}%` }}
      />
    </div>
  );
}

function LoadingState() {
  return (
    <PageShell variant="dashboard">
      <div className="space-y-6" aria-busy="true">
        <Skeleton height={42} width="min(20rem, 80vw)" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} height={94} />
          ))}
        </div>
        <Skeleton height={280} />
      </div>
    </PageShell>
  );
}

export function AchievementsPage() {
  const { notify } = useNotification();
  const [overview, setOverview] = useState<AchievementsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);
  const [claimingCode, setClaimingCode] = useState<string | null>(null);

  const sortedAchievements = useMemo(() => {
    const records = overview?.achievements ?? [];
    return [...records].sort((a, b) => {
      const order = { unlocked: 0, locked: 1, claimed: 2 };
      return order[a.status] - order[b.status] || b.progress_percent - a.progress_percent;
    });
  }, [overview?.achievements]);

  const loadOverview = async () => {
    const payload = await achievementsApi.overview();
    setOverview(payload);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    achievementsApi.overview()
      .then((payload) => {
        if (active) setOverview(payload);
      })
      .catch(() => {
        if (active) notify('warning', 'Achievements unavailable', 'Could not load achievement progress.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [notify]);

  const handleCheckIn = async () => {
    setCheckingIn(true);
    try {
      const payload = await achievementsApi.checkIn();
      setOverview(payload.overview);
      notify(
        payload.checked_in ? 'success' : 'info',
        payload.checked_in ? 'Checked in' : 'Already checked in',
        payload.checked_in ? 'Daily streak updated.' : 'Today is already counted.'
      );
    } catch {
      notify('warning', 'Check-in failed', 'Could not save daily activity.');
    } finally {
      setCheckingIn(false);
    }
  };

  const handleClaim = async (achievement: AchievementRecord) => {
    setClaimingCode(achievement.code);
    try {
      const payload = await achievementsApi.claim(achievement.code);
      setOverview(payload.overview);
      notify(
        payload.already_claimed ? 'info' : 'success',
        payload.already_claimed ? 'Already claimed' : 'Reward claimed',
        payload.already_claimed ? `${achievement.title} was already claimed.` : `${achievement.title} added to your rewards.`
      );
    } catch {
      notify('warning', 'Claim failed', 'Reward could not be claimed.');
      await loadOverview();
    } finally {
      setClaimingCode(null);
    }
  };

  if (loading || !overview) {
    return <LoadingState />;
  }

  const seasonPassPercent = overview.season_pass.required_invites > 0
    ? Math.round((overview.season_pass.completed_invites / overview.season_pass.required_invites) * 100)
    : 100;

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">
              Achievements <span className="text-gold-400">Rewards</span>
            </h1>
            <p className="text-slate-400 text-sm mt-0.5">
              XP, streaks, tournament badges, invite milestones, and claimable wallet rewards.
            </p>
          </div>
          <Button
            variant={overview.daily_streak.checked_in_today ? 'secondary' : 'primary'}
            onClick={handleCheckIn}
            loading={checkingIn}
            disabled={overview.daily_streak.checked_in_today}
            icon={<CalendarCheck size={16} />}
          >
            {overview.daily_streak.checked_in_today ? 'Checked In' : 'Daily Check-In'}
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Level"
            value={overview.xp.level}
            icon={<Sparkles size={18} />}
            tone="bg-gold-500/10 text-gold-400"
          />
          <StatCard
            label="Total XP"
            value={overview.xp.total.toLocaleString('en-IN')}
            icon={<Medal size={18} />}
            tone="bg-cyan-500/10 text-cyan-400"
          />
          <StatCard
            label="Daily Streak"
            value={`${overview.daily_streak.current} day${overview.daily_streak.current === 1 ? '' : 's'}`}
            icon={<Flame size={18} />}
            tone="bg-orange-500/10 text-orange-300"
          />
          <StatCard
            label="Claimable"
            value={formatCurrency(overview.summary.claimable_wallet)}
            icon={<Wallet size={18} />}
            tone="bg-success-500/10 text-success-400"
          />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <Card glow={overview.summary.unlocked > 0 ? 'gold' : 'none'} className="xl:col-span-2">
            <CardHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <Award size={18} className="text-gold-400" />
                  <h2 className="font-display font-bold text-white">Achievement Track</h2>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="gold" size="sm">{overview.summary.unlocked} ready</Badge>
                  <Badge variant="success" size="sm">{overview.summary.claimed} claimed</Badge>
                </div>
              </div>
            </CardHeader>
            <CardBody>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sortedAchievements.map((achievement) => {
                  const claimable = achievement.status === 'unlocked';
                  return (
                    <div
                      key={achievement.code}
                      className={`rounded-xl border p-4 bg-arena-surface/55 ${
                        claimable ? 'border-gold-500/35 shadow-[0_16px_38px_-26px_rgba(212,255,58,0.65)]' : 'border-arena-border/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                            achievement.status === 'claimed'
                              ? 'bg-success-500/10 text-success-400'
                              : claimable
                                ? 'bg-gold-500/10 text-gold-400'
                                : 'bg-slate-800 text-slate-500'
                          }`}>
                            {achievement.status === 'claimed' ? <CheckCircle2 size={18} /> : achievement.status === 'locked' ? <Lock size={18} /> : achievementIcon(achievement.category)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-display text-lg font-bold text-white truncate">{achievement.title}</h3>
                            <p className="text-sm text-slate-400 mt-0.5 line-clamp-2">{achievement.description}</p>
                          </div>
                        </div>
                        {statusBadge(achievement)}
                      </div>

                      <div className="mt-4 space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span>{achievement.progress_current}/{achievement.progress_target}</span>
                          <span>{achievement.progress_percent}%</span>
                        </div>
                        <ProgressBar value={achievement.progress_percent} />
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {tierBadge(achievement.badge_tier)}
                        <Badge variant="cyan" size="sm">{achievement.xp_reward} XP</Badge>
                        {achievement.wallet_reward > 0 && (
                          <Badge variant="success" size="sm">{formatCurrency(achievement.wallet_reward)}</Badge>
                        )}
                      </div>

                      <div className="mt-4">
                        <Button
                          size="sm"
                          variant={claimable ? 'primary' : 'secondary'}
                          disabled={!claimable}
                          loading={claimingCode === achievement.code}
                          onClick={() => handleClaim(achievement)}
                          icon={claimable ? <Coins size={15} /> : achievement.status === 'claimed' ? <CheckCircle2 size={15} /> : <Lock size={15} />}
                        >
                          {achievement.status === 'claimed' ? 'Claimed' : claimable ? 'Claim' : 'Locked'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardBody>
          </Card>

          <div className="space-y-5">
            <Card glow="cyan">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Sparkles size={18} className="text-cyan-400" />
                  <h2 className="font-display font-bold text-white">XP Progress</h2>
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-3xl font-display font-bold text-white">Level {overview.xp.level}</p>
                    <p className="text-sm text-slate-500">{overview.xp.current_level_xp}/{overview.xp.next_level_xp} XP</p>
                  </div>
                  <Badge variant="cyan" size="md">{overview.xp.progress_percent}%</Badge>
                </div>
                <ProgressBar value={overview.xp.progress_percent} />
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Gift size={18} className="text-gold-400" />
                  <h2 className="font-display font-bold text-white">Season Pass</h2>
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-2xl font-display font-bold text-white">
                      {overview.season_pass.completed_tiers}/{overview.season_pass.total_tiers}
                    </p>
                    <p className="text-2xs uppercase tracking-wider text-slate-500">Tiers Complete</p>
                  </div>
                  <Badge variant={overview.season_pass.all_levels_completed ? 'success' : 'gold'} size="md">
                    {overview.season_pass.all_levels_completed ? 'Complete' : `Tier ${overview.season_pass.level_index}`}
                  </Badge>
                </div>

                {!overview.season_pass.all_levels_completed && (
                  <>
                    <div className="rounded-xl border border-arena-border/80 bg-arena-surface/45 p-4">
                      <p className="text-sm font-semibold text-white">{overview.season_pass.current_level?.title ?? 'Next Tier'}</p>
                      <p className="text-xs text-slate-500 mt-1">{formatCurrency(overview.season_pass.current_reward_amount)} wallet reward</p>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>{overview.season_pass.completed_invites}/{overview.season_pass.required_invites} invites</span>
                        <span>{seasonPassPercent}%</span>
                      </div>
                      <ProgressBar value={seasonPassPercent} />
                    </div>
                  </>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
