import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Medal,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Target,
  Trophy,
  UserCircle2,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { FacebookAuthButton } from '../../components/auth/FacebookAuthButton';
import { DiscordAuthButton } from '../../components/auth/DiscordAuthButton';
import { PageShell } from '../../components/layout/PageShell';
import { Badge } from '../../components/ui/Badge';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { ApiError, authApi, dashboardsApi, type PlayerReputation } from '../../lib/api';
import { formatCurrency, formatDate, getGameConfig } from '../../lib/utils';

function normalizeIndianPhone(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits;
}

function formatNumber(value: number) {
  return value.toLocaleString('en-IN');
}

function formatPlacement(value: number | null) {
  if (!value) return '-';
  const suffix = value === 1 ? 'st' : value === 2 ? 'nd' : value === 3 ? 'rd' : 'th';
  return `#${value}${suffix}`;
}

function fairPlayVariant(label: PlayerReputation['fair_play']['label']) {
  if (label === 'Excellent') return 'success';
  if (label === 'Strong') return 'cyan';
  if (label === 'Building') return 'warning';
  return 'danger';
}

function badgeVariant(tier: PlayerReputation['badges'][number]['tier']) {
  if (tier === 'gold') return 'gold';
  if (tier === 'silver') return 'cyan';
  return 'neutral';
}

interface ReputationStatProps {
  label: string;
  value: string;
  detail?: string;
}

function ReputationStat({ label, value, detail }: ReputationStatProps) {
  return (
    <div className="rounded-lg border border-arena-border bg-arena-bg/50 px-3 py-3">
      <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-bold text-white">{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-400">{detail}</p>}
    </div>
  );
}

interface ReputationSectionProps {
  reputation: PlayerReputation | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function ReputationSection({ reputation, loading, error, onRetry }: ReputationSectionProps) {
  if (loading && !reputation) {
    return (
      <Card>
        <CardBody className="space-y-4">
          <div className="h-5 w-40 rounded bg-white/10" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="h-20 rounded-lg bg-white/[0.06]" />
            ))}
          </div>
        </CardBody>
      </Card>
    );
  }

  if (error && !reputation) {
    return (
      <Card>
        <CardBody className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldAlert size={18} className="mt-0.5 text-warning-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">Reputation unavailable</h2>
              <p className="mt-1 text-sm text-slate-400">{error}</p>
            </div>
          </div>
          <Button type="button" variant="ghost" size="sm" icon={<RefreshCw size={14} />} onClick={onRetry}>
            Retry
          </Button>
        </CardBody>
      </Card>
    );
  }

  if (!reputation) return null;

  const stats = reputation.stats;
  const fairPlay = reputation.fair_play;
  const referrals = reputation.referrals;
  const verification = reputation.verification;

  return (
    <div className="space-y-6">
      <Card glow="cyan">
        <CardHeader>
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-full border border-cyan-400/30 bg-cyan-500/10 flex items-center justify-center text-cyan-300">
                <Trophy size={21} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-white">Player Reputation</h2>
                  <Badge variant={fairPlayVariant(fairPlay.label)} dot>{fairPlay.label}</Badge>
                </div>
                <p className="mt-1 text-sm text-slate-400">
                  {reputation.profile.display_name || reputation.profile.username} has been active for {formatNumber(reputation.profile.account_age_days)} days.
                </p>
              </div>
            </div>
            <div className="min-w-[132px] rounded-lg border border-arena-border bg-arena-bg/70 px-4 py-3 text-center">
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Fair Play</p>
              <p className="font-display text-3xl font-bold text-white">{fairPlay.score}</p>
              <p className="text-xs text-slate-400">out of 100</p>
            </div>
          </div>
        </CardHeader>
        <CardBody className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <ReputationStat label="Win Rate" value={`${stats.win_rate}%`} detail={`${formatNumber(stats.wins)} wins`} />
            <ReputationStat label="Tournaments" value={formatNumber(stats.completed_tournaments)} detail={`${formatNumber(stats.registered_tournaments)} registered`} />
            <ReputationStat label="Matches" value={formatNumber(stats.matches_played)} detail={`${formatNumber(stats.total_kills)} kills`} />
            <ReputationStat label="Prize Total" value={formatCurrency(stats.prize_total)} detail={`${formatNumber(stats.total_points)} points`} />
            <ReputationStat label="Best Place" value={formatPlacement(stats.best_placement)} detail={stats.average_placement ? `Avg #${stats.average_placement}` : 'No placements yet'} />
            <ReputationStat label="Top 3s" value={formatNumber(stats.top_three_finishes)} detail={`${formatNumber(stats.team_count)} teams`} />
            <ReputationStat
              label="Referral Rank"
              value={referrals.rank ? `#${formatNumber(referrals.rank)}` : 'Unranked'}
              detail={referrals.total_ranked ? `Top ${referrals.percentile ?? 0}% of ${formatNumber(referrals.total_ranked)}` : `${formatNumber(referrals.successful_invites)} successful`}
            />
            <ReputationStat
              label="Verification"
              value={verification.kyc_verified ? 'KYC' : verification.phone_verified ? 'Phone' : verification.email_verified ? 'Email' : 'Basic'}
              detail={verification.kyc_status.replace(/_/g, ' ')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-4">
            <div className="rounded-lg border border-arena-border bg-arena-bg/40 p-4">
              <div className="flex items-center gap-2">
                <Award size={16} className="text-gold-300" />
                <h3 className="text-sm font-semibold text-white">Badges</h3>
              </div>
              {reputation.badges.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {reputation.badges.map((badge) => (
                    <span
                      key={badge.code}
                      title={badge.description}
                      className="inline-flex items-center gap-2 rounded border border-arena-border bg-arena-surface/80 px-3 py-2"
                    >
                      <Star size={14} className={badge.tier === 'gold' ? 'text-gold-300' : badge.tier === 'silver' ? 'text-cyan-300' : 'text-slate-300'} />
                      <span className="text-sm font-semibold text-white">{badge.label}</span>
                      <Badge variant={badgeVariant(badge.tier)} size="sm">{badge.tier}</Badge>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-400">No badges earned yet.</p>
              )}
            </div>

            <div className="rounded-lg border border-arena-border bg-arena-bg/40 p-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-success-300" />
                <h3 className="text-sm font-semibold text-white">Trust Signals</h3>
              </div>
              <div className="mt-3 space-y-2">
                {fairPlay.signals.length > 0 ? fairPlay.signals.map((signal) => (
                  <div key={signal} className="flex items-center gap-2 text-sm text-slate-300">
                    <CheckCircle2 size={14} className="text-success-400" />
                    <span>{signal}</span>
                  </div>
                )) : (
                  <p className="text-sm text-slate-400">Build trust by completing verification and tournaments.</p>
                )}
                {fairPlay.penalties.map((penalty) => (
                  <div key={penalty} className="flex items-center gap-2 text-sm text-warning-300">
                    <ShieldAlert size={14} />
                    <span>{penalty}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Medal size={18} className="text-gold-300" />
            <h2 className="font-display text-lg font-bold text-white">Past Tournaments</h2>
          </div>
        </CardHeader>
        <CardBody>
          {reputation.past_tournaments.length > 0 ? (
            <div className="space-y-3">
              {reputation.past_tournaments.map((entry) => {
                const gameConfig = getGameConfig(entry.tournament.game);
                return (
                  <div key={entry.registration_id} className="rounded-lg border border-arena-border bg-arena-bg/45 p-3">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={gameConfig.variant}>{gameConfig.label}</Badge>
                          <Badge variant={entry.tournament.status === 'completed' ? 'neutral' : entry.tournament.status === 'ongoing' ? 'danger' : 'success'} dot>
                            {entry.tournament.status.replace(/_/g, ' ')}
                          </Badge>
                        </div>
                        <h3 className="mt-2 text-sm font-semibold text-white truncate">{entry.tournament.title}</h3>
                        <p className="mt-1 text-xs text-slate-400">
                          {entry.team.name} {entry.team.tag ? `(${entry.team.tag})` : ''} • {formatDate(entry.tournament.start_date)}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-right">
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Place</p>
                          <p className="text-sm font-semibold text-white">{formatPlacement(entry.performance.best_placement)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Kills</p>
                          <p className="text-sm font-semibold text-white">{formatNumber(entry.performance.kills)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Points</p>
                          <p className="text-sm font-semibold text-white">{formatNumber(entry.performance.points)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Prize</p>
                          <p className="text-sm font-semibold text-gold-300">{formatCurrency(entry.performance.prize_amount)}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-arena-border bg-arena-bg/35 p-5 text-center">
              <Target size={22} className="mx-auto text-slate-500" />
              <p className="mt-2 text-sm text-slate-400">No tournament history yet.</p>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export function PlayerProfilePage() {
  const { user, profile, refreshProfile } = useAuth();
  const { notify } = useNotification();
  const { settings } = useSiteSettings();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'' | 'male' | 'female' | 'other' | 'prefer_not_to_say'>('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bgmiUid, setBgmiUid] = useState('');
  const [ffUid, setFfUid] = useState('');
  const [saving, setSaving] = useState(false);
  const [phoneVerificationLoading, setPhoneVerificationLoading] = useState(false);
  const [phoneOtpSending, setPhoneOtpSending] = useState(false);
  const [phoneOtpVerifying, setPhoneOtpVerifying] = useState(false);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneSessionId, setPhoneSessionId] = useState<string | null>(null);
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [googleConnectLoading, setGoogleConnectLoading] = useState(false);
  const [googleDisconnectLoading, setGoogleDisconnectLoading] = useState(false);
  const [fbConnectLoading, setFbConnectLoading] = useState(false);
  const [fbDisconnectLoading, setFbDisconnectLoading] = useState(false);
  const [discordConnectLoading, setDiscordConnectLoading] = useState(false);
  const [discordDisconnectLoading, setDiscordDisconnectLoading] = useState(false);
  const [reputation, setReputation] = useState<PlayerReputation | null>(null);
  const [reputationLoading, setReputationLoading] = useState(false);
  const [reputationError, setReputationError] = useState<string | null>(null);

  const nextAfterVerifyRaw = searchParams.get('next') || '';
  const nextAfterVerify = nextAfterVerifyRaw.startsWith('/') ? nextAfterVerifyRaw : '';
  const paymentPhoneMode = searchParams.get('payment_phone') || '';

  const loadReputation = useCallback(async () => {
    setReputationLoading(true);
    setReputationError(null);
    try {
      const data = await dashboardsApi.playerReputation();
      setReputation(data);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not load player reputation.';
      setReputationError(message);
    } finally {
      setReputationLoading(false);
    }
  }, []);

  useEffect(() => {
    setUsername(profile?.username ?? '');
    setDisplayName(profile?.display_name ?? '');
    setFullName(profile?.full_name ?? '');
    setDob(profile?.dob ?? '');
    setGender((profile?.gender as typeof gender) ?? '');
    setPhoneNumber(profile?.phone_number ?? '');
    setAvatarUrl(profile?.avatar_url ?? '');
    setBgmiUid(profile?.bgmi_uid ?? '');
    setFfUid(profile?.ff_uid ?? '');
  }, [profile]);

  useEffect(() => {
    loadReputation();
  }, [loadReputation]);

  useEffect(() => {
    let active = true;
    const loadPhoneStatus = async () => {
      setPhoneVerificationLoading(true);
      try {
        const status = await dashboardsApi.phoneVerificationStatus();
        if (!active) return;
        setIsPhoneVerified(status.verified);
        setPhoneSessionId(status.session?.id ?? null);
      } catch {
        if (!active) return;
        setIsPhoneVerified(false);
        setPhoneSessionId(null);
      } finally {
        if (active) setPhoneVerificationLoading(false);
      }
    };
    loadPhoneStatus();
    return () => {
      active = false;
    };
  }, []);

  const hasChanges = useMemo(() => {
    return (
      username !== (profile?.username ?? '') ||
      displayName !== (profile?.display_name ?? '') ||
      fullName !== (profile?.full_name ?? '') ||
      dob !== (profile?.dob ?? '') ||
      gender !== ((profile?.gender ?? '') as typeof gender) ||
      phoneNumber !== (profile?.phone_number ?? '') ||
      avatarUrl !== (profile?.avatar_url ?? '') ||
      bgmiUid !== (profile?.bgmi_uid ?? '') ||
      ffUid !== (profile?.ff_uid ?? '')
    );
  }, [avatarUrl, bgmiUid, displayName, dob, ffUid, fullName, gender, phoneNumber, profile, username]);

  const handleSave = async () => {
    const normalizedUsername = username.trim();
    if (!normalizedUsername) {
      notify('warning', 'Username required', 'Please enter a username before saving.');
      return;
    }

    setSaving(true);
    try {
      await authApi.updateProfile({
        username: normalizedUsername,
        display_name: displayName.trim() || null,
        full_name: fullName.trim() || null,
        dob: dob || null,
        gender: gender || null,
        phone_number: phoneNumber.trim() || null,
        avatar_url: avatarUrl.trim() || null,
        bgmi_uid: bgmiUid.trim() || null,
        ff_uid: ffUid.trim() || null,
      });
      await refreshProfile();
      await loadReputation();
      notify('success', 'Profile updated', 'Your profile details were saved successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not update profile.';
      notify('warning', 'Update failed', message);
    } finally {
      setSaving(false);
    }
  };

  const handleSendPhoneOtp = async () => {
    const normalizedPhone = normalizeIndianPhone(phoneNumber.trim());
    if (!/^\d{10}$/.test(normalizedPhone)) {
      notify('warning', 'Invalid phone number', 'Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setPhoneOtpSending(true);
    try {
      const currentProfilePhone = normalizeIndianPhone((profile?.phone_number ?? '').trim());
      if (normalizedPhone !== currentProfilePhone) {
        await authApi.updateProfile({ phone_number: normalizedPhone || null });
        await refreshProfile();
      }

      const response = await dashboardsApi.phoneOTPRequest(normalizedPhone);
      setPhoneSessionId(response.session_id);
      setPhoneOtpCode('');
      setIsPhoneVerified(false);
      notify('success', 'OTP sent', `A verification code was sent to +91-XXXXXX${normalizedPhone.slice(-4)}.`);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not send OTP right now.';
      notify('warning', 'OTP send failed', message);
    } finally {
      setPhoneOtpSending(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    if (!phoneSessionId) {
      notify('warning', 'OTP session missing', 'Request OTP first.');
      return;
    }
    if (!/^\d{4,6}$/.test(phoneOtpCode.trim())) {
      notify('warning', 'Invalid OTP', 'Enter a valid OTP.');
      return;
    }

    setPhoneOtpVerifying(true);
    try {
      await dashboardsApi.phoneOTPVerify(phoneSessionId, phoneOtpCode.trim());
      setIsPhoneVerified(true);
      await refreshProfile();
      await loadReputation();
      notify('success', 'Phone verified', 'Phone number verified successfully. Payments are now enabled.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Phone verification failed.';
      notify('warning', 'Verification failed', message);
    } finally {
      setPhoneOtpVerifying(false);
    }
  };

  const handleConnectGoogle = async (credential: string) => {
    setGoogleConnectLoading(true);
    try {
      const response = await authApi.connectGoogle({ credential });
      await refreshProfile();
      notify('success', 'Google connected', response.message || 'Google account connected successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not connect Google account right now.';
      notify('warning', 'Connection failed', message);
      throw error;
    } finally {
      setGoogleConnectLoading(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    const confirmed = window.confirm(
      'Disconnect Google from this account? You can still sign in with email/password.',
    );
    if (!confirmed) return;

    setGoogleDisconnectLoading(true);
    try {
      const response = await authApi.disconnectGoogle();
      await refreshProfile();
      notify('success', 'Google disconnected', response.message || 'Google account disconnected successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not disconnect Google account right now.';
      notify('warning', 'Disconnection failed', message);
    } finally {
      setGoogleDisconnectLoading(false);
    }
  };

  const handleConnectFacebook = async (accessToken: string) => {
    setFbConnectLoading(true);
    try {
      const response = await authApi.connectFacebook({ access_token: accessToken });
      await refreshProfile();
      notify('success', 'Facebook connected', response.message || 'Facebook account connected successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not connect Facebook account right now.';
      notify('warning', 'Connection failed', message);
      throw error;
    } finally {
      setFbConnectLoading(false);
    }
  };

  const handleDisconnectFacebook = async () => {
    const confirmed = window.confirm(
      'Disconnect Facebook from this account? You can still sign in with email/password.',
    );
    if (!confirmed) return;

    setFbDisconnectLoading(true);
    try {
      const response = await authApi.disconnectFacebook();
      await refreshProfile();
      notify('success', 'Facebook disconnected', response.message || 'Facebook account disconnected successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not disconnect Facebook account right now.';
      notify('warning', 'Disconnection failed', message);
    } finally {
      setFbDisconnectLoading(false);
    }
  };

  const handleConnectDiscord = async (code: string, redirectUri: string) => {
    setDiscordConnectLoading(true);
    try {
      const response = await authApi.connectDiscord({ code, redirect_uri: redirectUri });
      await refreshProfile();
      notify('success', 'Discord connected', response.message || 'Discord account connected successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not connect Discord account right now.';
      notify('warning', 'Connection failed', message);
      throw error;
    } finally {
      setDiscordConnectLoading(false);
    }
  };

  const handleDisconnectDiscord = async () => {
    const confirmed = window.confirm(
      'Disconnect Discord from this account? You can still sign in with email/password.',
    );
    if (!confirmed) return;

    setDiscordDisconnectLoading(true);
    try {
      const response = await authApi.disconnectDiscord();
      await refreshProfile();
      notify('success', 'Discord disconnected', response.message || 'Discord account disconnected successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not disconnect Discord account right now.';
      notify('warning', 'Disconnection failed', message);
    } finally {
      setDiscordDisconnectLoading(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Profile</h1>
          <p className="text-slate-400 text-sm mt-1">Manage your account, reputation, and game identifiers</p>
        </div>

        <ReputationSection
          reputation={reputation}
          loading={reputationLoading}
          error={reputationError}
          onRetry={loadReputation}
        />

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <UserCircle2 size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Account Details</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            <Input
              label="Email"
              value={user?.email ?? ''}
              disabled
              hint="Email address cannot be changed from this panel."
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Enter username"
              />
              <Input
                label="Display Name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Enter display name"
              />
            </div>
            <Input
              label="Full Name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Your legal / real name"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Date of Birth"
                type="date"
                value={dob}
                onChange={(event) => setDob(event.target.value)}
                icon={<Calendar size={16} />}
                hint={dob ? `Age: ${new Date().getFullYear() - new Date(dob).getFullYear() - (new Date() < new Date(new Date(dob).setFullYear(new Date().getFullYear())) ? 1 : 0)} years` : undefined}
              />
              <Select
                label="Gender"
                value={gender}
                onChange={(event) => setGender(event.target.value as typeof gender)}
                options={[
                  { value: '', label: 'Prefer not to say' },
                  { value: 'male', label: 'Male' },
                  { value: 'female', label: 'Female' },
                  { value: 'other', label: 'Other' },
                ]}
              />
            </div>
            <Input
              label="Phone Number"
              value={phoneNumber}
              onChange={(event) => setPhoneNumber(event.target.value)}
              placeholder="+91XXXXXXXXXX"
              hint="Used for support and account security alerts."
            />
            <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Smartphone size={16} className="text-cyan-400" />
                    <p className="text-sm font-semibold text-white">Phone Verification for Payments</p>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Verify your phone to enable payment actions securely.
                  </p>
                </div>
                <span
                  className={`text-xs px-2 py-1 rounded border ${
                    isPhoneVerified
                      ? 'border-success-500/40 bg-success-500/10 text-success-300'
                      : 'border-warning-500/40 bg-warning-500/10 text-warning-300'
                  }`}
                >
                  {phoneVerificationLoading ? 'Checking...' : isPhoneVerified ? 'Verified' : 'Not Verified'}
                </span>
              </div>
              {(paymentPhoneMode === 'required' || paymentPhoneMode === 'verify') && (
                <p className="text-xs text-warning-300">
                  Complete phone verification to continue with payment.
                </p>
              )}
              <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleSendPhoneOtp}
                  loading={phoneOtpSending}
                  disabled={saving || phoneOtpVerifying}
                  className="normal-case tracking-normal whitespace-nowrap"
                >
                  Send OTP
                </Button>
                <div className="flex-1">
                  <input
                    value={phoneOtpCode}
                    onChange={(event) => setPhoneOtpCode(event.target.value)}
                    placeholder="Enter OTP"
                    aria-label="OTP"
                    className="arena-input h-9 px-3 text-sm"
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  icon={<ShieldCheck size={14} />}
                  onClick={handleVerifyPhoneOtp}
                  loading={phoneOtpVerifying}
                  disabled={!phoneSessionId || saving || phoneOtpSending}
                  className="normal-case tracking-normal whitespace-nowrap"
                >
                  Verify
                </Button>
              </div>
              {isPhoneVerified && nextAfterVerify && (
                <div className="text-xs text-slate-300">
                  Verification completed. <Link to={nextAfterVerify} className="text-cyan-300 hover:text-cyan-200">Continue to payment flow</Link>.
                </div>
              )}
            </div>
            <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">Google Login</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Connect Google once to allow sign in with Google and normal email/password login.
                  </p>
                </div>
                <span
                  className={`text-xs px-2 py-1 rounded border ${
                    profile?.google_connected
                      ? 'border-success-500/40 bg-success-500/10 text-success-300'
                      : 'border-warning-500/40 bg-warning-500/10 text-warning-300'
                  }`}
                >
                  {profile?.google_connected ? 'Connected' : 'Not Connected'}
                </span>
              </div>
              {!profile?.google_connected ? (
                <div className="pt-1">
                  <GoogleAuthButton
                    text="continue_with"
                    onCredential={handleConnectGoogle}
                    disabled={saving || googleConnectLoading}
                  />
                </div>
              ) : (
                <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Linked Google</p>
                    <p className="text-sm text-white truncate">{profile?.google_email || 'Connected account'}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleDisconnectGoogle}
                    loading={googleDisconnectLoading}
                    disabled={saving || googleConnectLoading || googleDisconnectLoading}
                    className="normal-case tracking-normal whitespace-nowrap"
                  >
                    Disconnect
                  </Button>
                </div>
              )}
            </div>
            {settings.facebook_auth_enabled && (
              <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white">Facebook Login</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Connect Facebook to allow sign in with Facebook on this account.
                    </p>
                  </div>
                  <span
                    className={`text-xs px-2 py-1 rounded border ${
                      profile?.facebook_connected
                        ? 'border-success-500/40 bg-success-500/10 text-success-300'
                        : 'border-warning-500/40 bg-warning-500/10 text-warning-300'
                    }`}
                  >
                    {profile?.facebook_connected ? 'Connected' : 'Not Connected'}
                  </span>
                </div>
                {!profile?.facebook_connected ? (
                  <div className="pt-1">
                    <FacebookAuthButton
                      label="Connect Facebook"
                      onAccessToken={handleConnectFacebook}
                      disabled={saving || fbConnectLoading}
                    />
                  </div>
                ) : (
                  <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Linked Facebook</p>
                      <p className="text-sm text-white truncate">{profile?.facebook_email || 'Connected account'}</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleDisconnectFacebook}
                      loading={fbDisconnectLoading}
                      disabled={saving || fbConnectLoading || fbDisconnectLoading}
                      className="normal-case tracking-normal whitespace-nowrap"
                    >
                      Disconnect
                    </Button>
                  </div>
                )}
              </div>
            )}
            {settings.discord_auth_enabled && (
              <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white">Discord Login</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Connect Discord to allow sign in with Discord on this account.
                    </p>
                  </div>
                  <span
                    className={`text-xs px-2 py-1 rounded border ${
                      profile?.discord_connected
                        ? 'border-success-500/40 bg-success-500/10 text-success-300'
                        : 'border-warning-500/40 bg-warning-500/10 text-warning-300'
                    }`}
                  >
                    {profile?.discord_connected ? 'Connected' : 'Not Connected'}
                  </span>
                </div>
                {!profile?.discord_connected ? (
                  <div className="pt-1">
                    <DiscordAuthButton
                      label="Connect Discord"
                      onCode={handleConnectDiscord}
                      disabled={saving || discordConnectLoading}
                    />
                  </div>
                ) : (
                  <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Linked Discord</p>
                      <p className="text-sm text-white truncate">{profile?.discord_email || 'Connected account'}</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleDisconnectDiscord}
                      loading={discordDisconnectLoading}
                      disabled={saving || discordConnectLoading || discordDisconnectLoading}
                      className="normal-case tracking-normal whitespace-nowrap"
                    >
                      Disconnect
                    </Button>
                  </div>
                )}
              </div>
            )}
            <ImageUploadField
              label="Avatar"
              value={avatarUrl}
              onChange={setAvatarUrl}
              folder="users/avatars"
              compact
              previewClassName="w-24 h-24 object-cover rounded-full border border-arena-border bg-arena-surface"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="BGMI UID"
                value={bgmiUid}
                onChange={(event) => setBgmiUid(event.target.value)}
                placeholder="Enter BGMI UID"
              />
              <Input
                label="Free Fire UID"
                value={ffUid}
                onChange={(event) => setFfUid(event.target.value)}
                placeholder="Enter Free Fire UID"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-slate-500">Role: <span className="text-slate-300 capitalize">{profile?.role ?? 'player'}</span></p>
              <Button icon={<Save size={16} />} onClick={handleSave} disabled={!hasChanges} loading={saving}>
                Save Changes
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
