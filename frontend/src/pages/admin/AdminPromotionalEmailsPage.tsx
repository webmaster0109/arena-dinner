import { useEffect, useMemo, useState } from 'react';
import { Mail, Send, Eye, RefreshCcw, Filter } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { Skeleton } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import {
  dashboardsApi,
  type AdminUserRecord,
  type PromotionalEmailCampaignRecord,
  type PromotionalEmailRequestPayload,
} from '../../lib/api';

type RecipientMode = 'all_players' | 'selected_player' | 'filtered_players';

const recipientModeOptions = [
  { value: 'all_players', label: 'All Players' },
  { value: 'selected_player', label: 'Selected Player' },
  { value: 'filtered_players', label: 'Filtered Group' },
];

const campaignStatusOptions = [
  { value: 'all', label: 'All Status' },
  { value: 'sent', label: 'Sent' },
  { value: 'partial', label: 'Partial' },
  { value: 'failed', label: 'Failed' },
];

const roleOptions = [
  { value: 'all', label: 'All Roles' },
  { value: 'player', label: 'Players Only' },
  { value: 'captain', label: 'Captains Only' },
];

function statusBadgeVariant(status: PromotionalEmailCampaignRecord['status']): 'success' | 'warning' | 'danger' {
  if (status === 'sent') return 'success';
  if (status === 'partial') return 'warning';
  return 'danger';
}

export function AdminPromotionalEmailsPage() {
  const { notify } = useNotification();

  const [loading, setLoading] = useState(true);
  const [players, setPlayers] = useState<AdminUserRecord[]>([]);
  const [history, setHistory] = useState<PromotionalEmailCampaignRecord[]>([]);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'sent' | 'partial' | 'failed'>('all');

  const [recipientMode, setRecipientMode] = useState<RecipientMode>('all_players');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [roleFilter, setRoleFilter] = useState<'all' | 'player' | 'captain'>('all');
  const [emailVerified, setEmailVerified] = useState<'any' | 'yes' | 'no'>('any');
  const [phoneVerified, setPhoneVerified] = useState<'any' | 'yes' | 'no'>('any');
  const [kycVerified, setKycVerified] = useState<'any' | 'yes' | 'no'>('any');

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewRecipientCount, setPreviewRecipientCount] = useState(0);
  const [sendLoading, setSendLoading] = useState(false);
  const [resendCampaignId, setResendCampaignId] = useState<string | null>(null);

  const selectedPlayerOptions = useMemo(
    () =>
      players.map((player) => ({
        value: player.id,
        label: `${player.username} (${player.email})`,
      })),
    [players]
  );

  const buildPayload = (): PromotionalEmailRequestPayload => {
    const payload: PromotionalEmailRequestPayload = {
      recipient_mode: recipientMode,
      subject: subject.trim(),
      body: body.trim(),
    };

    if (recipientMode === 'selected_player') {
      payload.selected_user_id = selectedUserId || null;
    }

    if (recipientMode === 'filtered_players') {
      payload.filters = {
        active_only: activeOnly,
        role: roleFilter,
      };
      if (emailVerified !== 'any') payload.filters.email_verified = emailVerified === 'yes';
      if (phoneVerified !== 'any') payload.filters.phone_verified = phoneVerified === 'yes';
      if (kycVerified !== 'any') payload.filters.kyc_verified = kycVerified === 'yes';
    }

    if (recipientMode !== 'filtered_players') {
      payload.filters = { active_only: activeOnly };
    }
    return payload;
  };

  const loadInitial = async () => {
    setLoading(true);
    try {
      const [usersResponse, historyResponse] = await Promise.all([
        dashboardsApi.adminUsers({ status: 'active' }),
        dashboardsApi.promotionalEmailHistory({ status: historyFilter, limit: 25 }),
      ]);
      const eligibleUsers = usersResponse.results.filter(
        (user) =>
          (user.role === 'player' || user.role === 'captain') &&
          typeof user.email === 'string' &&
          user.email.trim().length > 0
      );
      setPlayers(eligibleUsers);
      setHistory(historyResponse.results);
      if (!selectedUserId && eligibleUsers.length > 0) {
        setSelectedUserId(eligibleUsers[0].id);
      }
    } catch (error) {
      notify('warning', 'Failed to load data', error instanceof Error ? error.message : 'Unable to load email panel data.');
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async (statusValue: 'all' | 'sent' | 'partial' | 'failed') => {
    try {
      const historyResponse = await dashboardsApi.promotionalEmailHistory({ status: statusValue, limit: 25 });
      setHistory(historyResponse.results);
    } catch (error) {
      notify('warning', 'Failed to load history', error instanceof Error ? error.message : 'Unable to load campaign history.');
    }
  };

  useEffect(() => {
    void loadInitial();
  }, []);

  useEffect(() => {
    void loadHistory(historyFilter);
  }, [historyFilter]);

  const handlePreview = async () => {
    if (!subject.trim() || !body.trim()) {
      notify('warning', 'Missing content', 'Subject and message are required before preview.');
      return;
    }
    if (recipientMode === 'selected_player' && !selectedUserId) {
      notify('warning', 'Select player', 'Choose one player for selected-player mode.');
      return;
    }

    setPreviewLoading(true);
    try {
      const response = await dashboardsApi.promotionalEmailPreview(buildPayload());
      setPreviewHtml(response.preview.html);
      setPreviewRecipientCount(response.recipient_summary.total);
      notify('info', 'Preview generated', `Preview ready for ${response.recipient_summary.total} recipients.`);
    } catch (error) {
      notify('warning', 'Preview failed', error instanceof Error ? error.message : 'Unable to generate preview.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSend = async () => {
    if (!subject.trim() || !body.trim()) {
      notify('warning', 'Missing content', 'Subject and message are required before sending.');
      return;
    }
    if (recipientMode === 'selected_player' && !selectedUserId) {
      notify('warning', 'Select player', 'Choose one player for selected-player mode.');
      return;
    }

    setSendLoading(true);
    try {
      const response = await dashboardsApi.sendPromotionalEmails(buildPayload());
      notify(
        response.campaign.failed_count > 0 ? 'warning' : 'success',
        'Campaign processed',
        `${response.campaign.sent_count}/${response.campaign.total_recipients} emails delivered.`
      );
      setSubject('');
      setBody('');
      setPreviewHtml('');
      setPreviewRecipientCount(0);
      await loadHistory(historyFilter);
    } catch (error) {
      notify('warning', 'Send failed', error instanceof Error ? error.message : 'Unable to send promotional emails.');
    } finally {
      setSendLoading(false);
    }
  };

  const handleResendFailed = async (campaignId: string) => {
    setResendCampaignId(campaignId);
    try {
      const response = await dashboardsApi.resendFailedPromotionalEmails(campaignId);
      notify(
        response.resend_summary.failed > 0 ? 'warning' : 'success',
        'Resend completed',
        `Sent: ${response.resend_summary.sent}, Failed: ${response.resend_summary.failed}`
      );
      await loadHistory(historyFilter);
    } catch (error) {
      notify('warning', 'Resend failed', error instanceof Error ? error.message : 'Unable to resend failed deliveries.');
    } finally {
      setResendCampaignId(null);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Promotional Emails</h1>
          <p className="text-slate-400 text-sm mt-1">Send announcements and campaign updates to player groups with delivery tracking.</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Mail size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Compose Campaign</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            {loading ? (
              <div className="space-y-3">
                <Skeleton height={42} />
                <Skeleton height={42} />
                <Skeleton height={110} />
                <Skeleton height={42} />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Select
                    label="Recipient Mode"
                    value={recipientMode}
                    onChange={(event) => setRecipientMode(event.target.value as RecipientMode)}
                    options={recipientModeOptions}
                  />
                  {recipientMode === 'selected_player' ? (
                    <Select
                      label="Player"
                      value={selectedUserId}
                      onChange={(event) => setSelectedUserId(event.target.value)}
                      options={
                        selectedPlayerOptions.length > 0
                          ? selectedPlayerOptions
                          : [{ value: '', label: 'No eligible players' }]
                      }
                    />
                  ) : (
                    <label className="rounded-lg border border-arena-border/80 bg-arena-bg/50 px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer mt-[22px]">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-100 leading-5">Active users only</p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-4">Disable only if you intentionally want inactive accounts included.</p>
                      </div>
                      <span className="relative inline-flex h-5 w-10 shrink-0">
                        <input
                          type="checkbox"
                          checked={activeOnly}
                          onChange={(event) => setActiveOnly(event.target.checked)}
                          className="peer sr-only"
                        />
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
                      <Select label="Role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as 'all' | 'player' | 'captain')} options={roleOptions} />
                      <Select
                        label="Email Verified"
                        value={emailVerified}
                        onChange={(event) => setEmailVerified(event.target.value as 'any' | 'yes' | 'no')}
                        options={[
                          { value: 'any', label: 'Any' },
                          { value: 'yes', label: 'Verified' },
                          { value: 'no', label: 'Not Verified' },
                        ]}
                      />
                      <Select
                        label="Phone Verified"
                        value={phoneVerified}
                        onChange={(event) => setPhoneVerified(event.target.value as 'any' | 'yes' | 'no')}
                        options={[
                          { value: 'any', label: 'Any' },
                          { value: 'yes', label: 'Verified' },
                          { value: 'no', label: 'Not Verified' },
                        ]}
                      />
                      <Select
                        label="KYC Verified"
                        value={kycVerified}
                        onChange={(event) => setKycVerified(event.target.value as 'any' | 'yes' | 'no')}
                        options={[
                          { value: 'any', label: 'Any' },
                          { value: 'yes', label: 'Verified' },
                          { value: 'no', label: 'Not Verified' },
                        ]}
                      />
                    </div>
                  </div>
                )}

                <Input
                  label="Email Subject"
                  value={subject}
                  maxLength={200}
                  onChange={(event) => setSubject(event.target.value)}
                  placeholder="e.g. BGMI Weekend Tournament is now live"
                />
                <Textarea
                  label="Message"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder="Write your campaign message..."
                  className="min-h-[180px]"
                  hint="This message is sent as rich branded email with the platform template."
                />

                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" icon={<Eye size={15} />} onClick={handlePreview} loading={previewLoading}>
                    Preview
                  </Button>
                  <Button icon={<Send size={15} />} onClick={handleSend} loading={sendLoading}>
                    Send Campaign
                  </Button>
                  {previewRecipientCount > 0 && (
                    <Badge variant="cyan">{previewRecipientCount} recipients in preview</Badge>
                  )}
                </div>

                {previewHtml && (
                  <div className="rounded-xl border border-arena-border/80 bg-arena-bg/40 p-4">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Email Preview</p>
                    <iframe
                      title="Promotional email preview"
                      srcDoc={previewHtml}
                      className="w-full h-[420px] rounded-lg border border-arena-border bg-white"
                    />
                  </div>
                )}
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-white">Campaign History</h2>
            </div>
            <div className="w-[180px]">
              <Select
                value={historyFilter}
                onChange={(event) => setHistoryFilter(event.target.value as 'all' | 'sent' | 'partial' | 'failed')}
                options={campaignStatusOptions}
              />
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            {loading ? (
              <div className="space-y-3">
                <Skeleton height={72} />
                <Skeleton height={72} />
              </div>
            ) : history.length === 0 ? (
              <p className="text-sm text-slate-500">No promotional campaigns found.</p>
            ) : (
              history.map((campaign) => (
                <div key={campaign.id} className="rounded-lg border border-arena-border/80 bg-arena-bg/40 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{campaign.subject}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        {new Date(campaign.created_at).toLocaleString()} · Mode: {campaign.recipient_mode}
                        {campaign.created_by_username ? ` · By: ${campaign.created_by_username}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={statusBadgeVariant(campaign.status)}>{campaign.status}</Badge>
                      {(campaign.status === 'failed' || campaign.status === 'partial') && (
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<RefreshCcw size={14} />}
                          loading={resendCampaignId === campaign.id}
                          onClick={() => handleResendFailed(campaign.id)}
                        >
                          Resend Failed
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Recipients</p>
                      <p className="text-white font-semibold">{campaign.total_recipients}</p>
                    </div>
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Sent</p>
                      <p className="text-success-400 font-semibold">{campaign.sent_count}</p>
                    </div>
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Failed</p>
                      <p className="text-danger-400 font-semibold">{campaign.failed_count}</p>
                    </div>
                    <div>
                      <p className="text-2xs uppercase tracking-wider text-slate-500">Last Sent</p>
                      <p className="text-slate-200 font-semibold">{campaign.sent_at ? new Date(campaign.sent_at).toLocaleString() : '—'}</p>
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
