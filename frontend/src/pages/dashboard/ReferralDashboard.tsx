import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Copy,
  Check,
  Share2,
  Trophy,
  Gift,
  Clock,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardHeader, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ProgressRing } from '../../components/referral/ProgressRing';
import { InviteSlots } from '../../components/referral/InviteSlots';
import { useReferrals } from '../../hooks/useReferrals';
import { useNotification } from '../../context/NotificationContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { formatCurrency } from '../../lib/utils';

function ReferralStat({ label, value, icon, color }: { label: string; value: string | number; icon: ReactNode; color: string }) {
  return (
    <Card>
      <CardBody className="flex items-center gap-4">
        <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${color}`}>
          {icon}
        </div>
        <div>
          <p className="text-2xl font-display font-bold text-white">{value}</p>
          <p className="text-2xs text-slate-500 uppercase tracking-wider">{label}</p>
        </div>
      </CardBody>
    </Card>
  );
}

export function ReferralDashboard() {
  const { notify } = useNotification();
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const {
    referralCode,
    referrals,
    rewards,
    milestones,
    progress,
    summary,
    rules,
    loading,
    shareUrl,
  } = useReferrals();

  const [copied, setCopied] = useState(false);

  const currentLevel = progress.current_level;
  const completedMilestones = useMemo(
    () => milestones.filter((item) => item.status === 'completed'),
    [milestones]
  );

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    notify('success', 'Copied', 'Referral invite link copied to clipboard.');
  };

  const handleShare = async () => {
    if (!shareUrl) return;
    if (navigator.share) {
      await navigator.share({ title: `Join ${websiteName}`, url: shareUrl });
      return;
    }
    await handleCopy();
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">
            Referral <span className="text-gold-400">Rewards</span>
          </h1>
          <p className="text-slate-400 text-sm mt-0.5">
            Invite unique players, unlock milestone rewards, and auto-credit your wallet.
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <ReferralStat
            label="Total Invites"
            value={summary.total_invites}
            icon={<Users size={18} />}
            color="bg-cyan-500/10 text-cyan-400"
          />
          <ReferralStat
            label="Unique Success"
            value={summary.unique_successful_invites}
            icon={<Check size={18} />}
            color="bg-success-500/10 text-success-400"
          />
          <ReferralStat
            label="Pending"
            value={summary.pending_invites}
            icon={<Clock size={18} />}
            color="bg-gold-500/10 text-gold-400"
          />
          <ReferralStat
            label="Rewards Earned"
            value={formatCurrency(summary.total_rewards_earned)}
            icon={<Trophy size={18} />}
            color="bg-gold-500/10 text-gold-400"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            <Card glow={referralCode ? 'gold' : 'none'}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Share2 size={17} className="text-gold-400" />
                  <h3 className="font-display font-bold text-white">Your Invite Link</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-arena-surface border border-arena-border rounded-xl px-4 py-3 text-sm text-slate-300 font-mono truncate">
                    {shareUrl || 'Generating your link...'}
                  </div>
                  <Button variant="secondary" size="sm" onClick={handleCopy} icon={copied ? <Check size={15} /> : <Copy size={15} />}>
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                  <Button size="sm" onClick={handleShare} icon={<Share2 size={15} />}>
                    Share
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-slate-400">Referral code:</span>
                  <span className="font-mono font-bold text-gold-400 text-sm tracking-widest bg-gold-500/10 border border-gold-500/20 rounded-lg px-3 py-1">
                    {referralCode?.code ?? '—'}
                  </span>
                </div>

                <div className="rounded-xl border border-arena-border/80 bg-arena-surface/40 p-3">
                  <p className="text-sm text-slate-300">{rules.counting_note}</p>
                  {summary.invalid_invites > 0 && (
                    <p className="text-xs text-warning-300 mt-1">
                      {summary.invalid_invites} invite{summary.invalid_invites === 1 ? '' : 's'} flagged as duplicate/invalid.
                    </p>
                  )}
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={17} className="text-cyan-400" />
                    <h3 className="font-display font-bold text-white">Invite History</h3>
                  </div>
                  <Badge variant="neutral" size="sm">{summary.total_invites} total</Badge>
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                {loading ? (
                  <div className="h-16 bg-arena-surface rounded-lg animate-pulse" />
                ) : referrals.length === 0 ? (
                  <p className="text-sm text-slate-500">No invites yet. Share your referral link to get started.</p>
                ) : (
                  <>
                    <InviteSlots referrals={referrals} maxSlots={Math.max(10, referrals.length)} />
                    <div className="space-y-2">
                      {referrals.slice(0, 8).map((ref) => {
                        const isValid = ref.status === 'confirmed' || ref.status === 'rewarded';
                        const isRewarded = ref.status === 'rewarded';
                        const statusLabel =
                          ref.status === 'pending'
                            ? 'Pending'
                            : ref.status === 'invalid'
                              ? 'Invalid'
                              : isRewarded
                                ? 'Reward Counted'
                                : 'Confirmed';
                        return (
                          <div key={ref.id} className="flex items-center gap-3 py-2 border-b border-arena-border last:border-0">
                            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-700 to-slate-800 flex items-center justify-center text-xs font-bold text-slate-300">
                              {ref.referee?.username?.[0]?.toUpperCase() ?? '?'}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-white truncate">{ref.referee?.username ?? 'Player'}</p>
                              <p className="text-2xs text-slate-500">
                                {new Date(ref.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                              </p>
                            </div>
                            <Badge variant={isValid ? 'success' : ref.status === 'invalid' ? 'danger' : 'gold'} size="sm">
                              {statusLabel}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardBody className="text-center space-y-3">
                <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Current Milestone</p>
                {!currentLevel ? (
                  <div className="space-y-2">
                    <div className="w-14 h-14 mx-auto rounded-full bg-success-500/12 border border-success-500/30 flex items-center justify-center">
                      <Check size={22} className="text-success-400" />
                    </div>
                    <p className="text-sm text-success-300 font-semibold">All milestones completed</p>
                  </div>
                ) : (
                  <>
                    <div className="relative inline-flex items-center justify-center">
                      <ProgressRing
                        value={progress.completed_invites}
                        max={progress.required_invites || 1}
                        size={102}
                        strokeWidth={7}
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="font-display text-xl font-bold text-white">{progress.completed_invites}</span>
                        <span className="text-2xs text-slate-500">/ {progress.required_invites}</span>
                      </div>
                    </div>
                    <div>
                      <p className="font-bold text-white">{currentLevel.title}</p>
                      <p className="text-2xl font-display font-bold text-gold-400 mt-1">
                        {formatCurrency(progress.current_reward_amount)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {progress.remaining_invites} more unique invite{progress.remaining_invites === 1 ? '' : 's'} to unlock
                      </p>
                    </div>
                  </>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Trophy size={17} className="text-gold-400" />
                  <h3 className="font-display font-bold text-white">Milestones</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-3 pt-2">
                {milestones.map((tier) => (
                  <div
                    key={tier.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border ${
                      tier.status === 'completed'
                        ? 'bg-success-500/5 border-success-500/20'
                        : tier.status === 'active'
                          ? 'bg-gold-500/10 border-gold-500/30'
                          : 'bg-arena-surface border-arena-border opacity-70'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold ${
                        tier.status === 'completed'
                          ? 'bg-success-500/20 text-success-400'
                          : tier.status === 'active'
                            ? 'bg-gold-500/20 text-gold-400'
                            : 'bg-arena-border text-slate-600'
                      }`}
                    >
                      {tier.status === 'completed' ? <Check size={14} /> : tier.tier_number}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-semibold truncate ${tier.status === 'locked' ? 'text-slate-400' : 'text-white'}`}>
                        {tier.title}
                      </p>
                      <p className="text-2xs text-slate-500">
                        {tier.required_referrals} unique invites
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-bold ${tier.status === 'locked' ? 'text-slate-500' : 'text-gold-400'}`}>
                        {formatCurrency(tier.reward_amount)}
                      </p>
                      {tier.status === 'completed' && <p className="text-2xs text-success-400">Credited</p>}
                    </div>
                  </div>
                ))}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Gift size={16} className="text-cyan-400" />
                  <h4 className="font-semibold text-white text-sm">Reward History</h4>
                </div>
              </CardHeader>
              <CardBody className="space-y-3">
                {rewards.length === 0 ? (
                  <p className="text-sm text-slate-500">No rewards credited yet.</p>
                ) : (
                  rewards.slice(0, 4).map((reward) => (
                    <div key={reward.id} className="rounded-lg border border-arena-border/80 bg-arena-surface/40 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm text-white font-semibold">{reward.tier.title}</p>
                        <span className="text-success-400 font-semibold text-sm">{formatCurrency(reward.reward_amount)}</span>
                      </div>
                      <p className="text-2xs text-slate-500 mt-0.5">
                        Credited on {new Date(reward.claimed_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </p>
                    </div>
                  ))
                )}
                <div className="rounded-lg border border-warning-500/30 bg-warning-500/10 p-3 flex items-start gap-2">
                  <AlertTriangle size={14} className="text-warning-300 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-warning-200">
                    Only unique successful registrations are counted. Self-referrals, duplicate identities, and suspicious invites are blocked.
                  </p>
                </div>
                <Link to="/tournaments">
                  <Button fullWidth variant="secondary" size="sm" icon={<ArrowRight size={14} />} iconPosition="right">
                    Browse Tournaments
                  </Button>
                </Link>
              </CardBody>
            </Card>
          </div>
        </div>

        <Card>
          <CardBody className="flex flex-wrap gap-6 text-xs text-slate-400">
            <div>
              <p className="text-slate-500 uppercase tracking-wider">Completed Milestones</p>
              <p className="text-white text-sm font-semibold mt-1">{completedMilestones.length}</p>
            </div>
            <div>
              <p className="text-slate-500 uppercase tracking-wider">Current Cycle Progress</p>
              <p className="text-white text-sm font-semibold mt-1">
                {progress.completed_invites} / {progress.required_invites}
              </p>
            </div>
            <div>
              <p className="text-slate-500 uppercase tracking-wider">Counter Reset Rule</p>
              <p className="text-white text-sm font-semibold mt-1">
                After each milestone, counter restarts from zero.
              </p>
            </div>
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
