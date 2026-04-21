import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Clock3,
  Loader2,
  MessageSquareText,
  Paperclip,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react';

import { PageShell } from '../../components/layout/PageShell';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { useNotification } from '../../context/NotificationContext';
import {
  ApiError,
  getStoredAccessToken,
  supportApi,
  type SupportAttachmentUploadResponse,
  type SupportTicketDetail,
  type SupportTicketSummary,
} from '../../lib/api';

const allowedAttachmentTypes = ['image/jpeg', 'image/png', 'application/pdf'];

const statusFilterOptions = [
  { value: 'all', label: 'All Status' },
  { value: 'open', label: 'Open' },
  { value: 'in_review', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const categoryFilterOptions = [
  { value: 'all', label: 'All Categories' },
  { value: 'payment_not_credited', label: 'Payment Not Credited' },
  { value: 'withdrawal_not_received', label: 'Withdrawal Not Received' },
  { value: 'tournament_entry_issue', label: 'Tournament Entry Issue' },
];

const orderingOptions = [
  { value: '-updated_at', label: 'Latest Updated' },
  { value: '-created_at', label: 'Latest Created' },
  { value: 'updated_at', label: 'Oldest Updated' },
  { value: 'created_at', label: 'Oldest Created' },
  { value: 'user__username', label: 'Player A-Z' },
  { value: '-user__username', label: 'Player Z-A' },
] as const;

function statusBadgeVariant(status: string): 'danger' | 'warning' | 'success' | 'neutral' {
  if (status === 'open') return 'danger';
  if (status === 'in_review') return 'warning';
  if (status === 'resolved') return 'success';
  return 'neutral';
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

function formatCountdown(target: string) {
  const dueAt = new Date(target).getTime();
  if (Number.isNaN(dueAt)) return '—';
  const diff = dueAt - Date.now();
  if (diff <= 0) return 'Breached';
  const hours = Math.floor(diff / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  return `${hours}h ${minutes}m`;
}

function isImage(contentType: string) {
  return contentType.startsWith('image/');
}

export function AdminSupportTicketsPage() {
  const { notify } = useNotification();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [playerFilter, setPlayerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_review' | 'resolved' | 'closed'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'payment_not_credited' | 'withdrawal_not_received' | 'tournament_entry_issue'>('all');
  const [ordering, setOrdering] = useState<(typeof orderingOptions)[number]['value']>('-updated_at');

  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketDetail, setTicketDetail] = useState<SupportTicketDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [replyMessage, setReplyMessage] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachmentUploadResponse[]>([]);
  const [uploading, setUploading] = useState(false);
  const [postingReply, setPostingReply] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoadingList(true);
    try {
      const result = await supportApi.listTickets({
        status: statusFilter,
        category: categoryFilter,
        search: search.trim() || undefined,
        player: playerFilter.trim() || undefined,
        ordering,
      });
      setTickets(result);
      setSelectedTicketId((current) => {
        if (result.length === 0) return null;
        if (current && result.some((ticket) => ticket.id === current)) return current;
        return result[0].id;
      });
      if (result.length === 0) setTicketDetail(null);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Failed to load support tickets.';
      notify('warning', 'Support tickets unavailable', message);
    } finally {
      setLoadingList(false);
    }
  }, [categoryFilter, notify, ordering, playerFilter, search, statusFilter]);

  const loadTicketDetail = useCallback(async (ticketId: string) => {
    setLoadingDetail(true);
    try {
      const detail = await supportApi.ticketDetail(ticketId);
      setTicketDetail(detail);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Failed to load ticket detail.';
      notify('warning', 'Ticket unavailable', message);
      setTicketDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [notify]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTickets();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [loadTickets]);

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

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { ticket?: SupportTicketSummary };
        if (!payload.ticket) return;
        void loadTickets();
        if (selectedTicketId && payload.ticket.id === selectedTicketId) {
          void loadTicketDetail(selectedTicketId);
        }
      } catch {
        // Ignore malformed payloads.
      }
    };

    return () => socket.close();
  }, [loadTicketDetail, loadTickets, selectedTicketId]);

  const ticketStats = useMemo(() => {
    const open = tickets.filter((ticket) => ticket.status === 'open').length;
    const inProgress = tickets.filter((ticket) => ticket.status === 'in_review').length;
    const resolved = tickets.filter((ticket) => ticket.status === 'resolved').length;
    return { open, inProgress, resolved, total: tickets.length };
  }, [tickets]);

  const validateAttachment = (file: File) => {
    if (!allowedAttachmentTypes.includes(file.type)) {
      return 'Only JPG, PNG and PDF files are supported.';
    }
    if (file.size > 5 * 1024 * 1024) {
      return 'Attachment must be under 5MB.';
    }
    return null;
  };

  const handleReplyUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded: SupportAttachmentUploadResponse[] = [];
      for (const file of Array.from(files)) {
        const error = validateAttachment(file);
        if (error) {
          notify('warning', 'Attachment rejected', error);
          continue;
        }
        uploaded.push(await supportApi.uploadAttachment(file));
      }
      setReplyAttachments((prev) => [...prev, ...uploaded]);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Attachment upload failed.';
      notify('warning', 'Upload failed', message);
    } finally {
      setUploading(false);
    }
  };

  const handlePostReply = async () => {
    if (!ticketDetail) return;
    if (!replyMessage.trim() && replyAttachments.length === 0) {
      notify('warning', 'Reply required', 'Add a reply message or attachment before sending.');
      return;
    }

    setPostingReply(true);
    try {
      const updated = await supportApi.addMessage(ticketDetail.id, {
        message: replyMessage.trim(),
        attachments: replyAttachments,
      });
      setTicketDetail(updated);
      setReplyMessage('');
      setReplyAttachments([]);
      notify('success', 'Reply sent', `Reply posted on ${updated.ticket_number}.`);
      await loadTickets();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not send reply.';
      notify('warning', 'Reply failed', message);
    } finally {
      setPostingReply(false);
    }
  };

  const handleStatusUpdate = async (nextStatus: 'open' | 'in_review' | 'resolved' | 'closed') => {
    if (!ticketDetail) return;
    setUpdatingStatus(true);
    try {
      const updated = await supportApi.manageTicket(ticketDetail.id, {
        status: nextStatus,
        note: statusNote.trim() || undefined,
      });
      setTicketDetail(updated);
      setStatusNote('');
      notify('success', 'Status updated', `${updated.ticket_number} moved to ${updated.status_label}.`);
      await loadTickets();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not update status.';
      notify('warning', 'Status update failed', message);
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Support Tickets</h1>
          <p className="text-slate-400 text-sm mt-1">Review player issues, reply in thread, and update ticket statuses.</p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Open</p>
              <p className="text-2xl font-display font-bold text-danger-400 mt-1">{ticketStats.open}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">In Progress</p>
              <p className="text-2xl font-display font-bold text-warning-400 mt-1">{ticketStats.inProgress}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Resolved</p>
              <p className="text-2xl font-display font-bold text-success-400 mt-1">{ticketStats.resolved}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Total</p>
              <p className="text-2xl font-display font-bold text-white mt-1">{ticketStats.total}</p>
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardBody className="grid grid-cols-1 xl:grid-cols-5 gap-3">
            <Input
              label="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Ticket no / subject / reference"
              icon={<Search size={16} />}
            />
            <Input
              label="Player"
              value={playerFilter}
              onChange={(event) => setPlayerFilter(event.target.value)}
              placeholder="Username or email"
            />
            <Select
              label="Status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
              options={statusFilterOptions}
            />
            <Select
              label="Category"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value as typeof categoryFilter)}
              options={categoryFilterOptions}
            />
            <Select
              label="Sort By Date"
              value={ordering}
              onChange={(event) => setOrdering(event.target.value as typeof ordering)}
              options={orderingOptions.map((option) => ({ value: option.value, label: option.label }))}
            />
          </CardBody>
        </Card>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-1">
            <Card>
              <CardHeader>
                <h2 className="font-display text-lg font-bold text-white">Ticket Queue</h2>
              </CardHeader>
              <CardBody className="space-y-3 max-h-[70vh] overflow-y-auto">
                {loadingList ? (
                  <div className="h-28 bg-arena-surface rounded-lg animate-pulse" />
                ) : tickets.length === 0 ? (
                  <p className="text-sm text-slate-500">No tickets found for current filters.</p>
                ) : (
                  tickets.map((ticket) => (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedTicketId(ticket.id)}
                      className={`w-full text-left arena-card p-3 transition-colors ${
                        selectedTicketId === ticket.id ? 'border-gold-500/40 bg-gold-500/5' : 'hover:border-arena-border/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-white truncate">{ticket.ticket_number}</p>
                        <Badge variant={statusBadgeVariant(ticket.status)} size="sm">{ticket.status_label}</Badge>
                      </div>
                      <p className="text-xs text-slate-300 mt-1 truncate">{ticket.subject}</p>
                      <p className="text-2xs text-slate-500 mt-1 truncate">{ticket.user_name} • {ticket.category_label}</p>
                      <div className="mt-2 text-2xs text-slate-500 flex items-center justify-between">
                        <span>{formatDateTime(ticket.updated_at)}</span>
                        <span className={ticket.is_sla_breached ? 'text-danger-400' : ''}>{formatCountdown(ticket.sla_due_at)}</span>
                      </div>
                    </button>
                  ))
                )}
              </CardBody>
            </Card>
          </div>

          <div className="xl:col-span-2">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldAlert size={16} className="text-gold-400" />
                    <h2 className="font-display text-lg font-bold text-white">Ticket Thread</h2>
                  </div>
                  {ticketDetail && (
                    <Badge variant={statusBadgeVariant(ticketDetail.status)} size="sm">{ticketDetail.status_label}</Badge>
                  )}
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                {loadingDetail ? (
                  <div className="h-64 bg-arena-surface rounded-lg animate-pulse" />
                ) : !ticketDetail ? (
                  <p className="text-sm text-slate-500">Select a ticket to view details and reply.</p>
                ) : (
                  <>
                    <div className="arena-card p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-white">{ticketDetail.subject}</p>
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <Clock3 size={12} />
                          SLA: <span className={ticketDetail.is_sla_breached ? 'text-danger-400' : 'text-slate-300'}>{formatCountdown(ticketDetail.sla_due_at)}</span>
                        </div>
                      </div>
                      <p className="text-sm text-slate-400">{ticketDetail.description}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-500">
                        <p>Player: <span className="text-slate-300">{ticketDetail.user_name} ({ticketDetail.user_email})</span></p>
                        <p>Category: <span className="text-slate-300">{ticketDetail.category_label}</span></p>
                        <p>Created: <span className="text-slate-300">{formatDateTime(ticketDetail.created_at)}</span></p>
                        <p>Updated: <span className="text-slate-300">{formatDateTime(ticketDetail.updated_at)}</span></p>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-white flex items-center gap-2">
                        <MessageSquareText size={14} className="text-cyan-400" />
                        Conversation
                      </p>
                      {ticketDetail.messages.map((message) => (
                        <div
                          key={message.id}
                          className={`rounded-xl p-3 border ${
                            message.sender_role === 'player'
                              ? 'border-cyan-500/25 bg-cyan-500/5'
                              : message.sender_role === 'agent'
                              ? 'border-gold-500/25 bg-gold-500/5'
                              : 'border-arena-border bg-arena-surface'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>{message.sender_username || 'System'} • {message.sender_role}</span>
                            <span>{formatDateTime(message.created_at)}</span>
                          </div>
                          {message.message && (
                            <p className="text-sm text-slate-200 mt-2 whitespace-pre-wrap">{message.message}</p>
                          )}
                          {message.attachments.length > 0 && (
                            <div className="mt-3 space-y-2">
                              {message.attachments.map((attachment) => (
                                <div key={attachment.id}>
                                  {isImage(attachment.content_type) ? (
                                    <a href={attachment.file_url} target="_blank" rel="noreferrer">
                                      <img
                                        src={attachment.file_url}
                                        alt={attachment.file_name}
                                        className="max-h-44 rounded-lg border border-arena-border object-cover"
                                      />
                                    </a>
                                  ) : (
                                    <a
                                      href={attachment.file_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 text-xs"
                                    >
                                      <Paperclip size={12} />
                                      {attachment.file_name}
                                    </a>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-3">
                        <p className="text-sm font-semibold text-white">Reply to Player</p>
                        <Textarea
                          value={replyMessage}
                          onChange={(event) => setReplyMessage(event.target.value)}
                          placeholder="Type your reply..."
                          label="Reply Message"
                        />
                        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-arena-border text-sm text-slate-300 hover:border-gold-500/40 cursor-pointer">
                          <Upload size={14} />
                          Attach files
                          <input
                            type="file"
                            className="hidden"
                            accept=".jpg,.jpeg,.png,.pdf"
                            multiple
                            onChange={(event) => {
                              void handleReplyUpload(event.target.files);
                              event.currentTarget.value = '';
                            }}
                          />
                        </label>
                        {uploading && (
                          <p className="text-xs text-slate-500 flex items-center gap-1">
                            <Loader2 size={12} className="animate-spin" />
                            Uploading attachments...
                          </p>
                        )}
                        {replyAttachments.length > 0 && (
                          <div className="space-y-1">
                            {replyAttachments.map((attachment) => (
                              <div key={attachment.file_id} className="flex items-center justify-between text-xs text-slate-400 bg-arena-surface rounded-lg px-3 py-2">
                                <span className="truncate">{attachment.file_name}</span>
                                <button
                                  type="button"
                                  className="text-danger-400 hover:text-danger-300"
                                  onClick={() => setReplyAttachments((prev) => prev.filter((item) => item.file_id !== attachment.file_id))}
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        <Button
                          icon={<MessageSquareText size={14} />}
                          variant="cyan"
                          loading={postingReply}
                          onClick={() => {
                            void handlePostReply();
                          }}
                        >
                          Send Reply
                        </Button>
                      </div>

                      <div className="space-y-3">
                        <p className="text-sm font-semibold text-white">Status Management</p>
                        <Textarea
                          value={statusNote}
                          onChange={(event) => setStatusNote(event.target.value)}
                          placeholder="Optional status note visible to player"
                          label="Status Note"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            size="sm"
                            variant={ticketDetail.status === 'open' ? 'secondary' : 'outline'}
                            disabled={ticketDetail.status === 'open'}
                            loading={updatingStatus}
                            onClick={() => {
                              void handleStatusUpdate('open');
                            }}
                          >
                            Mark Open
                          </Button>
                          <Button
                            size="sm"
                            variant={ticketDetail.status === 'in_review' ? 'secondary' : 'outline'}
                            disabled={ticketDetail.status === 'in_review'}
                            loading={updatingStatus}
                            onClick={() => {
                              void handleStatusUpdate('in_review');
                            }}
                          >
                            Mark In Progress
                          </Button>
                          <Button
                            size="sm"
                            variant={ticketDetail.status === 'resolved' ? 'secondary' : 'outline'}
                            disabled={ticketDetail.status === 'resolved'}
                            loading={updatingStatus}
                            onClick={() => {
                              void handleStatusUpdate('resolved');
                            }}
                          >
                            Mark Resolved
                          </Button>
                          <Button
                            size="sm"
                            variant={ticketDetail.status === 'closed' ? 'secondary' : 'outline'}
                            disabled={ticketDetail.status === 'closed'}
                            loading={updatingStatus}
                            onClick={() => {
                              void handleStatusUpdate('closed');
                            }}
                          >
                            Mark Closed
                          </Button>
                        </div>
                      </div>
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
