import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Clock3,
  LifeBuoy,
  Loader2,
  MessageSquare,
  Paperclip,
  RefreshCcw,
  Send,
  ShieldAlert,
  Ticket,
  Upload,
} from 'lucide-react';

import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import {
  ApiError,
  getStoredAccessToken,
  supportApi,
  type SupportAttachmentUploadResponse,
  type SupportTicketCategory,
  type SupportTicketDetail,
  type SupportTicketSummary,
} from '../../lib/api';

type TicketStatusFilter = 'all' | 'open' | 'in_review' | 'resolved' | 'closed';

interface CategoryConfig {
  label: string;
  priority: 'High' | 'Medium';
  slaHours: number;
  fields: Array<{ key: string; label: string; placeholder?: string; type?: 'text' | 'number' | 'datetime-local' | 'date' }>;
}

const categoryConfig: Record<SupportTicketCategory, CategoryConfig> = {
  payment_not_credited: {
    label: 'Payment Deducted but Not Credited',
    priority: 'High',
    slaHours: 24,
    fields: [
      { key: 'transaction_id', label: 'Transaction ID', placeholder: 'UPI/Bank transaction reference' },
      { key: 'bank_name', label: 'Bank Name', placeholder: 'Enter bank name' },
      { key: 'amount', label: 'Amount (₹)', type: 'number', placeholder: 'Enter amount' },
      { key: 'transaction_time', label: 'Date & Time', type: 'datetime-local' },
      { key: 'instrument_last4', label: 'UPI/Card Last 4 Digits', placeholder: '1234' },
    ],
  },
  withdrawal_not_received: {
    label: 'Withdrawal Processed but Not Received',
    priority: 'High',
    slaHours: 48,
    fields: [
      { key: 'withdrawal_id', label: 'Withdrawal ID', placeholder: 'Enter withdrawal id' },
      { key: 'amount', label: 'Amount (₹)', type: 'number', placeholder: 'Enter amount' },
      { key: 'bank_last4', label: 'Bank Account Last 4 Digits', placeholder: '1234' },
      { key: 'ifsc', label: 'IFSC', placeholder: 'ABCD0123456' },
      { key: 'transaction_time', label: 'Date & Time', type: 'datetime-local' },
      { key: 'expected_arrival_date', label: 'Expected Arrival Date', type: 'date' },
    ],
  },
  tournament_entry_issue: {
    label: 'Tournament Entry Paid but Unable to Join',
    priority: 'Medium',
    slaHours: 4,
    fields: [
      { key: 'tournament_identifier', label: 'Tournament Name / ID', placeholder: 'Tournament title or ID' },
      { key: 'payment_reference_id', label: 'Payment Reference ID', placeholder: 'UPI/Cashfree reference' },
      { key: 'amount', label: 'Amount Paid (₹)', type: 'number', placeholder: 'Enter amount' },
      { key: 'transaction_time', label: 'Date & Time', type: 'datetime-local' },
      { key: 'error_message', label: 'Error Message', placeholder: 'Optional app error message' },
    ],
  },
};

const categoryOptions = Object.entries(categoryConfig).map(([value, config]) => ({
  value,
  label: config.label,
}));

const statusOptions: Array<{ value: TicketStatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'in_review', label: 'In Review' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const allowedAttachmentTypes = ['image/jpeg', 'image/png', 'application/pdf'];

function statusBadgeVariant(status: string): 'danger' | 'warning' | 'success' | 'neutral' {
  if (status === 'open') return 'danger';
  if (status === 'in_review') return 'warning';
  if (status === 'resolved') return 'success';
  return 'neutral';
}

function formatCountDown(target: string, nowMs: number = Date.now()) {
  const due = new Date(target).getTime();
  if (Number.isNaN(due)) return 'N/A';

  const diff = due - nowMs;
  if (diff <= 0) return 'SLA breached';

  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${minutes}m`;
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isImageAttachment(contentType: string) {
  return contentType.startsWith('image/');
}

export function HelpCenterPage() {
  const { user, profile } = useAuth();
  const { notify } = useNotification();
  const [searchParams] = useSearchParams();

  const [category, setCategory] = useState<SupportTicketCategory>('payment_not_credited');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [details, setDetails] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<SupportAttachmentUploadResponse[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<TicketStatusFilter>('all');
  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketDetail, setTicketDetail] = useState<SupportTicketDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [followUpMessage, setFollowUpMessage] = useState('');
  const [followUpAttachments, setFollowUpAttachments] = useState<SupportAttachmentUploadResponse[]>([]);
  const [postingFollowUp, setPostingFollowUp] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [clockTick, setClockTick] = useState(Date.now());

  const socketRef = useRef<WebSocket | null>(null);

  const currentCategoryConfig = categoryConfig[category];

  const resetForm = () => {
    setSubject('');
    setDescription('');
    setDetails({});
    setAttachments([]);
  };

  const loadTickets = useCallback(async (filter: TicketStatusFilter) => {
    setLoadingTickets(true);
    try {
      const results = await supportApi.listTickets({ status: filter });
      setTickets(results);
      setSelectedTicketId((previous) => {
        if (results.length === 0) return null;
        if (previous && results.some((ticket) => ticket.id === previous)) return previous;
        return results[0].id;
      });
      if (results.length === 0) setTicketDetail(null);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not load tickets.';
      notify('warning', 'Tickets unavailable', message);
    } finally {
      setLoadingTickets(false);
    }
  }, [notify]);

  const loadTicketDetail = useCallback(async (ticketId: string) => {
    setLoadingDetail(true);
    try {
      const detail = await supportApi.ticketDetail(ticketId);
      setTicketDetail(detail);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not load ticket details.';
      notify('warning', 'Ticket unavailable', message);
      setTicketDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadTickets(statusFilter);
  }, [loadTickets, statusFilter]);

  useEffect(() => {
    const selectedFromUrl = searchParams.get('ticket');
    if (selectedFromUrl) {
      setSelectedTicketId(selectedFromUrl);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!selectedTicketId) return;
    void loadTicketDetail(selectedTicketId);
  }, [loadTicketDetail, selectedTicketId]);

  useEffect(() => {
    const token = getStoredAccessToken();
    if (!token) return;

    const apiBase = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000/api').replace(/\/$/, '');
    const wsBase = apiBase.replace(/^http/, 'ws').replace(/\/api$/, '');
    const socketUrl = `${wsBase}/ws/support/tickets/?token=${encodeURIComponent(token)}`;

    const socket = new WebSocket(socketUrl);
    socketRef.current = socket;

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { event?: string; ticket?: SupportTicketSummary };
        if (!payload.ticket) return;

        void loadTickets(statusFilter);
        if (selectedTicketId && payload.ticket.id === selectedTicketId) {
          void loadTicketDetail(selectedTicketId);
        }
        notify('info', 'Support update', `Ticket ${payload.ticket.ticket_number} was updated.`);
      } catch {
        // Ignore malformed websocket payloads.
      }
    };

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [loadTicketDetail, loadTickets, notify, selectedTicketId, statusFilter]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockTick(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleDynamicDetailChange = (field: string, value: string) => {
    setDetails((prev) => ({ ...prev, [field]: value }));
  };

  const validateFile = (file: File) => {
    if (!allowedAttachmentTypes.includes(file.type)) {
      return 'Only JPG, PNG and PDF files are allowed.';
    }
    if (file.size > 5 * 1024 * 1024) {
      return 'File must be under 5MB.';
    }
    return null;
  };

  const handleUploadFiles = async (files: FileList | null, target: 'ticket' | 'followup') => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded: SupportAttachmentUploadResponse[] = [];
      for (const file of Array.from(files)) {
        const error = validateFile(file);
        if (error) {
          notify('warning', 'Attachment rejected', error);
          continue;
        }
        const response = await supportApi.uploadAttachment(file);
        uploaded.push(response);
      }
      if (target === 'ticket') {
        setAttachments((prev) => [...prev, ...uploaded]);
      } else {
        setFollowUpAttachments((prev) => [...prev, ...uploaded]);
      }
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not upload attachment.';
      notify('warning', 'Upload failed', message);
    } finally {
      setUploading(false);
    }
  };

  const handleCreateTicket = async () => {
    if (!description.trim()) {
      notify('warning', 'Description required', 'Please describe your issue.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        category,
        subject: subject.trim() || currentCategoryConfig.label,
        description: description.trim(),
        details,
        attachments,
      };
      const created = await supportApi.createTicket(payload);
      notify('success', 'Ticket created', `${created.ticket_number} has been raised successfully.`);
      resetForm();
      setStatusFilter('all');
      await loadTickets('all');
      setSelectedTicketId(created.id);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not create ticket.';
      notify('warning', 'Submission failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFollowUp = async () => {
    if (!ticketDetail) return;
    if (!followUpMessage.trim() && followUpAttachments.length === 0) {
      notify('warning', 'Message required', 'Please type a message or upload an attachment.');
      return;
    }

    setPostingFollowUp(true);
    try {
      const detail = await supportApi.addMessage(ticketDetail.id, {
        message: followUpMessage.trim(),
        attachments: followUpAttachments,
      });
      setTicketDetail(detail);
      setFollowUpMessage('');
      setFollowUpAttachments([]);
      notify('success', 'Follow-up added', 'Support team has been notified.');
      await loadTickets(statusFilter);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not post follow-up.';
      notify('warning', 'Message failed', message);
    } finally {
      setPostingFollowUp(false);
    }
  };

  const handleReopen = async () => {
    if (!ticketDetail) return;
    setReopening(true);
    try {
      const detail = await supportApi.reopenTicket(ticketDetail.id, followUpMessage.trim());
      setTicketDetail(detail);
      setFollowUpMessage('');
      notify('success', 'Ticket reopened', `${detail.ticket_number} moved back to Open.`);
      await loadTickets(statusFilter);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not reopen ticket.';
      notify('warning', 'Reopen failed', message);
    } finally {
      setReopening(false);
    }
  };

  const estimatedResolutionText = useMemo(
    () => `${currentCategoryConfig.slaHours}h target`,
    [currentCategoryConfig.slaHours]
  );

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Help Center</h1>
          <p className="text-slate-400 text-sm mt-1">
            Raise support tickets for payment, withdrawal, and tournament access issues.
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-1 space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Ticket size={17} className="text-gold-400" />
                  <h2 className="font-display text-lg font-bold text-white">Raise New Ticket</h2>
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                <Select
                  label="Issue Category"
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value as SupportTicketCategory);
                    setDetails({});
                  }}
                  options={categoryOptions}
                />

                <div className="grid grid-cols-2 gap-3">
                  <div className="arena-card p-3">
                    <p className="text-2xs text-slate-500 uppercase tracking-wider">Priority</p>
                    <p className="text-sm font-semibold text-white mt-1">{currentCategoryConfig.priority}</p>
                  </div>
                  <div className="arena-card p-3">
                    <p className="text-2xs text-slate-500 uppercase tracking-wider">Estimated Resolution</p>
                    <p className="text-sm font-semibold text-white mt-1">{estimatedResolutionText}</p>
                  </div>
                </div>

                <Input
                  label="Subject"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  placeholder={currentCategoryConfig.label}
                />

                {currentCategoryConfig.fields.map((field) => (
                  <Input
                    key={field.key}
                    label={field.label}
                    value={details[field.key] ?? ''}
                    onChange={(event) => handleDynamicDetailChange(field.key, event.target.value)}
                    placeholder={field.placeholder}
                    type={field.type ?? 'text'}
                  />
                ))}

                <Textarea
                  label="Description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value.slice(0, 500))}
                  placeholder="Describe your issue in detail..."
                  hint={`${description.length}/500 characters`}
                />

                <div className="space-y-2">
                  <label className="arena-label">Attachments (JPG, PNG, PDF up to 5MB)</label>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-arena-border text-sm text-slate-300 hover:border-gold-500/40 cursor-pointer">
                    <Upload size={14} />
                    Upload files
                    <input
                      type="file"
                      className="hidden"
                      multiple
                      accept=".jpg,.jpeg,.png,.pdf"
                      onChange={(event) => {
                        void handleUploadFiles(event.target.files, 'ticket');
                        event.currentTarget.value = '';
                      }}
                    />
                  </label>
                  {uploading && (
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Loader2 size={12} className="animate-spin" /> Uploading...
                    </p>
                  )}
                  {attachments.length > 0 && (
                    <div className="space-y-1">
                      {attachments.map((attachment) => (
                        <div key={attachment.file_id} className="flex items-center justify-between text-xs text-slate-400 bg-arena-surface rounded-lg px-3 py-2">
                          <span className="truncate">{attachment.file_name}</span>
                          <button
                            type="button"
                            className="text-danger-400 hover:text-danger-300"
                            onClick={() => setAttachments((prev) => prev.filter((item) => item.file_id !== attachment.file_id))}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="arena-card p-3 text-xs text-slate-400">
                  <p><span className="text-slate-500">Name:</span> {profile?.display_name || profile?.username || '—'}</p>
                  <p><span className="text-slate-500">Player ID:</span> {profile?.id || '—'}</p>
                  <p><span className="text-slate-500">Email:</span> {user?.email || '—'}</p>
                  <p><span className="text-slate-500">Phone:</span> {profile?.phone_number || 'Not set'}</p>
                </div>

                <Button
                  fullWidth
                  loading={submitting}
                  onClick={handleCreateTicket}
                  icon={<Send size={15} />}
                >
                  Submit Ticket
                </Button>
              </CardBody>
            </Card>
          </div>

          <div className="xl:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <MessageSquare size={17} className="text-cyan-400" />
                    <h2 className="font-display text-lg font-bold text-white">My Tickets</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    {statusOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setStatusFilter(option.value)}
                        className={`px-2.5 py-1 rounded-md text-xs border ${
                          statusFilter === option.value
                            ? 'border-gold-500/50 text-gold-400 bg-gold-500/10'
                            : 'border-arena-border text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardBody className="space-y-3">
                {loadingTickets ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((row) => (
                      <div key={row} className="h-16 rounded-lg bg-arena-surface animate-pulse" />
                    ))}
                  </div>
                ) : tickets.length === 0 ? (
                  <div className="text-center py-10">
                    <LifeBuoy className="mx-auto text-slate-600" size={36} />
                    <p className="text-slate-300 mt-3 font-medium">No tickets yet</p>
                    <p className="text-slate-500 text-sm">Raise your first ticket and support will help you quickly.</p>
                  </div>
                ) : (
                  tickets.map((ticket) => (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedTicketId(ticket.id)}
                      className={`w-full text-left arena-card p-4 transition-colors ${
                        selectedTicketId === ticket.id ? 'border-gold-500/40 bg-gold-500/5' : 'hover:border-arena-border/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{ticket.subject}</p>
                          <p className="text-2xs text-slate-500 mt-1">{ticket.ticket_number} • {ticket.category_label}</p>
                        </div>
                        <Badge variant={statusBadgeVariant(ticket.status)} size="sm">
                          {ticket.status_label}
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-2xs text-slate-500">
                        <p>Created: <span className="text-slate-300">{formatDateTime(ticket.created_at)}</span></p>
                        <p>Updated: <span className="text-slate-300">{formatDateTime(ticket.updated_at)}</span></p>
                        <p>SLA: <span className={ticket.is_sla_breached ? 'text-danger-400' : 'text-slate-300'}>{formatCountDown(ticket.sla_due_at, clockTick)}</span></p>
                        <p>Priority: <span className="text-slate-300">{ticket.priority_label}</span></p>
                      </div>
                    </button>
                  ))
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldAlert size={17} className="text-warning-400" />
                    <h3 className="font-display text-lg font-bold text-white">Ticket Detail</h3>
                  </div>
                  {ticketDetail && (
                    <Badge variant={statusBadgeVariant(ticketDetail.status)} size="sm">
                      {ticketDetail.status_label}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                {loadingDetail ? (
                  <div className="h-44 bg-arena-surface rounded-lg animate-pulse" />
                ) : !ticketDetail ? (
                  <p className="text-sm text-slate-500">Select a ticket to view conversation and timeline.</p>
                ) : (
                  <>
                    <div className="arena-card p-4 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-semibold text-white">{ticketDetail.subject}</p>
                        <p className="text-xs text-slate-400">ETA: {ticketDetail.estimated_resolution_hours}h</p>
                      </div>
                      <p className="text-sm text-slate-400">{ticketDetail.description}</p>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <p className="text-slate-500">Created: <span className="text-slate-300">{formatDateTime(ticketDetail.created_at)}</span></p>
                        <p className="text-slate-500">Last Update: <span className="text-slate-300">{formatDateTime(ticketDetail.updated_at)}</span></p>
                        <p className="text-slate-500">SLA Countdown: <span className={ticketDetail.is_sla_breached ? 'text-danger-400' : 'text-slate-300'}>{formatCountDown(ticketDetail.sla_due_at, clockTick)}</span></p>
                        <p className="text-slate-500">Status: <span className="text-slate-300">{ticketDetail.status_label}</span></p>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-white">Conversation</p>
                      {ticketDetail.messages.length === 0 ? (
                        <p className="text-sm text-slate-500">No conversation yet.</p>
                      ) : (
                        ticketDetail.messages.map((message) => (
                          <div
                            key={message.id}
                            className={`rounded-xl p-3 border ${
                              message.sender_role === 'player'
                                ? 'border-cyan-500/20 bg-cyan-500/5'
                                : message.sender_role === 'agent'
                                ? 'border-gold-500/20 bg-gold-500/5'
                                : 'border-arena-border bg-arena-surface'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span>{message.sender_username || 'System'} • {message.sender_role}</span>
                              <span>{formatDateTime(message.created_at)}</span>
                            </div>
                            {message.message && <p className="text-sm text-slate-200 mt-2 whitespace-pre-wrap">{message.message}</p>}
                            {message.attachments.length > 0 && (
                              <div className="mt-3 space-y-2">
                                {message.attachments.map((attachment) => (
                                  <div key={attachment.id} className="text-xs text-slate-400">
                                    {isImageAttachment(attachment.content_type) ? (
                                      <a href={attachment.file_url} target="_blank" rel="noreferrer" className="block">
                                        <img
                                          src={attachment.file_url}
                                          alt={attachment.file_name}
                                          className="max-h-44 rounded-lg border border-arena-border object-cover"
                                        />
                                      </a>
                                    ) : (
                                      <a href={attachment.file_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200">
                                        <Paperclip size={12} /> {attachment.file_name}
                                      </a>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-white">Status Timeline</p>
                      <div className="space-y-2">
                        {ticketDetail.status_timeline.map((event) => (
                          <div key={event.id} className="arena-card p-3 text-xs text-slate-400">
                            <p>
                              {event.from_status ? `${event.from_status} → ${event.to_status}` : `Created → ${event.to_status}`}
                              {' '}by {event.changed_by_username || 'System'}
                            </p>
                            {event.note && <p className="mt-1 text-slate-500">{event.note}</p>}
                            <p className="mt-1 text-slate-600">{formatDateTime(event.created_at)}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <Textarea
                        label="Add Follow-up"
                        value={followUpMessage}
                        onChange={(event) => setFollowUpMessage(event.target.value)}
                        placeholder="Share additional details with support..."
                        disabled={ticketDetail.status === 'closed'}
                      />
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-arena-border text-sm text-slate-300 hover:border-gold-500/40 cursor-pointer">
                        <Upload size={14} />
                        Attach files
                        <input
                          type="file"
                          className="hidden"
                          multiple
                          accept=".jpg,.jpeg,.png,.pdf"
                          onChange={(event) => {
                            void handleUploadFiles(event.target.files, 'followup');
                            event.currentTarget.value = '';
                          }}
                        />
                      </label>
                      {followUpAttachments.length > 0 && (
                        <div className="space-y-1">
                          {followUpAttachments.map((attachment) => (
                            <div key={attachment.file_id} className="flex items-center justify-between text-xs text-slate-400 bg-arena-surface rounded-lg px-3 py-2">
                              <span className="truncate">{attachment.file_name}</span>
                              <button
                                type="button"
                                className="text-danger-400 hover:text-danger-300"
                                onClick={() => setFollowUpAttachments((prev) => prev.filter((item) => item.file_id !== attachment.file_id))}
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <Button
                          variant="cyan"
                          icon={<Send size={14} />}
                          loading={postingFollowUp}
                          disabled={ticketDetail.status === 'closed' || (ticketDetail.status !== 'open' && ticketDetail.status !== 'in_review')}
                          onClick={handleFollowUp}
                        >
                          Post Follow-up
                        </Button>
                        {ticketDetail.status === 'resolved' && ticketDetail.is_reopen_allowed && (
                          <Button
                            variant="outline"
                            icon={<RefreshCcw size={14} />}
                            loading={reopening}
                            onClick={handleReopen}
                          >
                            Reopen Ticket
                          </Button>
                        )}
                        {ticketDetail.status === 'resolved' && !ticketDetail.is_reopen_allowed && (
                          <span className="text-xs text-slate-500 flex items-center gap-1">
                            <AlertCircle size={12} />
                            Reopen window expired
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </CardBody>
            </Card>
          </div>
        </div>

        <Card>
          <CardBody className="text-xs text-slate-500 flex items-center gap-2">
            <Clock3 size={13} />
            SLA targets: Payment issues 24h, Withdrawal issues 48h, Tournament access 4h.
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
