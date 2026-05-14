import { useEffect, useMemo, useState } from 'react';
import { Bell, Send, Filter } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { Skeleton } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import {
  dashboardsApi,
  type AdminNotificationDispatchPayload,
  type AdminNotificationDispatchRecord,
  type AdminUserRecord,
} from '../../lib/api';
import type { Tournament } from '../../types/database';

type RecipientMode = 'all_players' | 'selected_player' | 'filtered_players' | 'tournament_participants';

const recipientModeOptions = [
  { value: 'all_players', label: 'All Players' },
  { value: 'selected_player', label: 'Selected Player' },
  { value: 'filtered_players', label: 'Filtered Group' },
  { value: 'tournament_participants', label: 'Tournament Participants' },
];

const notificationTypeOptions = [
  { value: 'tournament_update', label: 'Tournament Update' },
  { value: 'payment_update', label: 'Payment Update' },
  { value: 'withdrawal_update', label: 'Withdrawal Update' },
  { value: 'referral_reward', label: 'Referral Reward' },
  { value: 'general_announcement', label: 'General Announcement' },
  { value: 'promotional_offer', label: 'Promotional Offer' },
  { value: 'account_alert', label: 'Account Alert' },
];

function dispatchBadge(status: AdminNotificationDispatchRecord['status']): 'success' | 'warning' | 'danger' {
  if (status === 'sent') return 'success';
  if (status === 'partial') return 'warning';
  return 'danger';
}

export function AdminNotificationsPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const [players, setPlayers] = useState<AdminUserRecord[]>([]);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [history, setHistory] = useState<AdminNotificationDispatchRecord[]>([]);
  const [historyStatus, setHistoryStatus] = useState<'all' | 'sent' | 'partial' | 'failed'>('all');
  const [historyType, setHistoryType] = useState<
    | 'all'
    | 'tournament_update'
    | 'payment_update'
    | 'withdrawal_update'
    | 'referral_reward'
    | 'general_announcement'
    | 'promotional_offer'
    | 'account_alert'
  >('all');

  const [recipientMode, setRecipientMode] = useState<RecipientMode>('all_players');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedTournamentId, setSelectedTournamentId] = useState('');
  const [notificationType, setNotificationType] = useState<
    | 'tournament_update'
    | 'payment_update'
    | 'withdrawal_update'
    | 'referral_reward'
    | 'general_announcement'
    | 'promotional_offer'
    | 'account_alert'
  >('general_announcement');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');

  const [activeOnly, setActiveOnly] = useState(true);
  const [roleFilter, setRoleFilter] = useState<'all' | 'player' | 'captain'>('all');
  const [emailVerified, setEmailVerified] = useState<'any' | 'yes' | 'no'>('any');
  const [phoneVerified, setPhoneVerified] = useState<'any' | 'yes' | 'no'>('any');
  const [kycVerified, setKycVerified] = useState<'any' | 'yes' | 'no'>('any');

  const playerOptions = useMemo(
    () => players.map((player) => ({ value: player.id, label: `${player.username} (${player.email})` })),
    [players]
  );
  const tournamentOptions = useMemo(
    () => tournaments.map((tournament) => ({ value: tournament.id, label: tournament.title })),
    [tournaments]
  );

  const buildPayload = (): AdminNotificationDispatchPayload => {
    const payload: AdminNotificationDispatchPayload = {
      recipient_mode: recipientMode,
      notification_type: notificationType,
      title: title.trim(),
      message: message.trim(),
      filters: { active_only: activeOnly },
    };

    if (recipientMode === 'selected_player') payload.selected_user_id = selectedUserId || null;
    if (recipientMode === 'tournament_participants') payload.tournament_id = selectedTournamentId || null;
    if (recipientMode === 'filtered_players') {
      payload.filters = { active_only: activeOnly, role: roleFilter };
      if (emailVerified !== 'any') payload.filters.email_verified = emailVerified === 'yes';
      if (phoneVerified !== 'any') payload.filters.phone_verified = phoneVerified === 'yes';
      if (kycVerified !== 'any') payload.filters.kyc_verified = kycVerified === 'yes';
    }
    return payload;
  };

  const loadHistory = async () => {
    const response = await dashboardsApi.notificationDispatchHistory({
      status: historyStatus,
      notification_type: historyType,
      limit: 30,
    });
    setHistory(response.results);
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [usersResp, tournamentsResp, historyResp] = await Promise.all([
          dashboardsApi.adminUsers({ status: 'active' }),
          dashboardsApi.adminTournaments(),
          dashboardsApi.notificationDispatchHistory({ status: historyStatus, notification_type: historyType, limit: 30 }),
        ]);
        if (!active) return;
        const eligiblePlayers = usersResp.results.filter(
          (user) => (user.role === 'player' || user.role === 'captain') && user.email.trim().length > 0
        );
        setPlayers(eligiblePlayers);
        setTournaments(tournamentsResp.results);
        setHistory(historyResp.results);
        if (!selectedUserId && eligiblePlayers[0]) setSelectedUserId(eligiblePlayers[0].id);
        if (!selectedTournamentId && tournamentsResp.results[0]) setSelectedTournamentId(tournamentsResp.results[0].id);
      } catch (error) {
        notify('warning', 'Load failed', error instanceof Error ? error.message : 'Unable to load notification panel.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (loading) return;
    void loadHistory();
  }, [historyStatus, historyType]);

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) {
      notify('warning', 'Missing content', 'Notification title and message are required.');
      return;
    }
    if (recipientMode === 'selected_player' && !selectedUserId) {
      notify('warning', 'Select player', 'Select one player for selected player mode.');
      return;
    }
    if (recipientMode === 'tournament_participants' && !selectedTournamentId) {
      notify('warning', 'Select tournament', 'Select one tournament for tournament participant mode.');
      return;
    }

    setSending(true);
    try {
      const response = await dashboardsApi.sendAdminNotificationDispatch(buildPayload());
      notify(
        response.dispatch.failed_count > 0 ? 'warning' : 'success',
        'Notification sent',
        `${response.dispatch.sent_count}/${response.dispatch.total_recipients} notifications delivered.`
      );
      setTitle('');
      setMessage('');
      await loadHistory();
    } catch (error) {
      notify('warning', 'Send failed', error instanceof Error ? error.message : 'Unable to send notifications.');
    } finally {
      setSending(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Admin Notifications</h1>
          <p className="text-slate-400 text-sm mt-1">Send app notifications to players and track dispatch history.</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Bell size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Create Notification</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            {loading ? (
              <div className="space-y-3">
                <Skeleton height={42} />
                <Skeleton height={42} />
                <Skeleton height={42} />
                <Skeleton height={120} />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <Select label="Recipient Mode" value={recipientMode} onChange={(event) => setRecipientMode(event.target.value as RecipientMode)} options={recipientModeOptions} />
                  <Select label="Notification Type" value={notificationType} onChange={(event) => setNotificationType(event.target.value as typeof notificationType)} options={notificationTypeOptions} />
                  {recipientMode === 'selected_player' ? (
                    <Select
                      label="Player"
                      value={selectedUserId}
                      onChange={(event) => setSelectedUserId(event.target.value)}
                      options={playerOptions.length ? playerOptions : [{ value: '', label: 'No players found' }]}
                    />
                  ) : recipientMode === 'tournament_participants' ? (
                    <Select
                      label="Tournament"
                      value={selectedTournamentId}
                      onChange={(event) => setSelectedTournamentId(event.target.value)}
                      options={tournamentOptions.length ? tournamentOptions : [{ value: '', label: 'No tournaments found' }]}
                    />
                  ) : (
                    <label className="rounded-lg border border-arena-border/80 bg-arena-bg/50 px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer mt-[22px]">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-100 leading-5">Active users only</p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-4">Send only to active accounts.</p>
                      </div>
                      <span className="relative inline-flex h-5 w-10 shrink-0">
                        <input type="checkbox" checked={activeOnly} onChange={(event) => setActiveOnly(event.target.checked)} className="peer sr-only" />
                        <span className="absolute inset-0 rounded-full bg-slate-700/80 transition-colors peer-checked:bg-cyan-500/65" />
                        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
                      </span>
                    </label>
                  )}
                </div>

                {recipientMode === 'filtered_players' && (
                  <div className="rounded-xl border border-arena-border/80 bg-arena-bg/40 p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <Filter size={14} className="text-cyan-400" />
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Recipient Filters</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      <Select label="Role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as 'all' | 'player' | 'captain')} options={[
                        { value: 'all', label: 'All Roles' },
                        { value: 'player', label: 'Players Only' },
                        { value: 'captain', label: 'Captains Only' },
                      ]} />
                      <Select label="Email Verified" value={emailVerified} onChange={(event) => setEmailVerified(event.target.value as 'any' | 'yes' | 'no')} options={[
                        { value: 'any', label: 'Any' },
                        { value: 'yes', label: 'Verified' },
                        { value: 'no', label: 'Not Verified' },
                      ]} />
                      <Select label="Phone Verified" value={phoneVerified} onChange={(event) => setPhoneVerified(event.target.value as 'any' | 'yes' | 'no')} options={[
                        { value: 'any', label: 'Any' },
                        { value: 'yes', label: 'Verified' },
                        { value: 'no', label: 'Not Verified' },
                      ]} />
                      <Select label="KYC Verified" value={kycVerified} onChange={(event) => setKycVerified(event.target.value as 'any' | 'yes' | 'no')} options={[
                        { value: 'any', label: 'Any' },
                        { value: 'yes', label: 'Verified' },
                        { value: 'no', label: 'Not Verified' },
                      ]} />
                    </div>
                  </div>
                )}

                <Input label="Title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={150} />
                <Textarea label="Message" value={message} onChange={(event) => setMessage(event.target.value)} className="min-h-[140px]" />

                <div className="flex items-center gap-3">
                  <Button icon={<Send size={15} />} loading={sending} onClick={handleSend}>
                    Send Notification
                  </Button>
                </div>
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">Dispatch History</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 w-full max-w-xl">
              <Select value={historyStatus} onChange={(event) => setHistoryStatus(event.target.value as typeof historyStatus)} options={[
                { value: 'all', label: 'All Status' },
                { value: 'sent', label: 'Sent' },
                { value: 'partial', label: 'Partial' },
                { value: 'failed', label: 'Failed' },
              ]} />
              <Select value={historyType} onChange={(event) => setHistoryType(event.target.value as typeof historyType)} options={[
                { value: 'all', label: 'All Types' },
                ...notificationTypeOptions,
              ]} />
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            {loading ? (
              <div className="space-y-3">
                <Skeleton height={72} />
                <Skeleton height={72} />
              </div>
            ) : history.length === 0 ? (
              <p className="text-sm text-slate-500">No notification dispatch history yet.</p>
            ) : (
              history.map((entry) => (
                <div key={entry.id} className="rounded-lg border border-arena-border/80 bg-arena-bg/40 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{entry.title}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        {new Date(entry.created_at).toLocaleString()} · {entry.notification_type.replace(/_/g, ' ')}
                        {entry.target_tournament_title ? ` · ${entry.target_tournament_title}` : ''}
                      </p>
                    </div>
                    <Badge variant={dispatchBadge(entry.status)}>{entry.status}</Badge>
                  </div>
                  <p className="text-xs text-slate-400 mt-2 line-clamp-2">{entry.message}</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3 text-sm">
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Recipients</p>
                      <p className="text-white font-semibold">{entry.total_recipients}</p>
                    </div>
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Sent</p>
                      <p className="text-success-400 font-semibold">{entry.sent_count}</p>
                    </div>
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Failed</p>
                      <p className="text-danger-400 font-semibold">{entry.failed_count}</p>
                    </div>
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Mode</p>
                      <p className="text-slate-200 font-semibold">{entry.recipient_mode.replace(/_/g, ' ')}</p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
