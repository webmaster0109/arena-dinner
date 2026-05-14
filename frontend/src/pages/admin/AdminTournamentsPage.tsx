import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Pencil, Plus, Search, Trash2, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../../components/layout/PageShell';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import {
  dashboardsApi,
  tournamentsApi,
  type AdminTournamentDetailResponse,
  type AdminTournamentSummary,
  type AdminOrganizerOption,
  type AdminTenantRecord,
} from '../../lib/api';
import { formatCurrency, formatDate, getGameConfig, getStatusConfig } from '../../lib/utils';
import type { Tournament } from '../../types/database';

type TournamentForm = {
  organizer_id: string;
  tenant_id: string;
  title: string;
  game: 'bgmi' | 'freefire' | 'cod_mobile';
  team_size: 'solo' | 'duo' | 'squad';
  status: 'draft' | 'open' | 'ongoing' | 'completed' | 'cancelled';
  total_slots: string;
  entry_fee: string;
  prize_pool: string;
  prize_1st: string;
  prize_2nd: string;
  prize_3rd: string;
  mvp_prize: string;
  approval_mode: 'auto' | 'manual';
  banner_url: string;
  description: string;
  rules: string;
  registration_deadline: string;
  start_date: string;
};

const GAME_MATCH_PLAN: Record<TournamentForm['game'], string[]> = {
  bgmi: ['Erangel', 'Miramar', 'Rondo'],
  freefire: ['Bermuda', 'Purgatory', 'Kalahari', 'Alpine', 'Nexterra', 'Solara'],
  cod_mobile: ['Isolated', 'Blackout', 'Alcatraz'],
};

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const offset = date.getTimezoneOffset();
  const normalized = new Date(date.getTime() - offset * 60000);
  return normalized.toISOString().slice(0, 16);
}

function emptySummary(): AdminTournamentSummary {
  return { total: 0, draft: 0, open: 0, ongoing: 0, completed: 0, cancelled: 0 };
}

function emptyForm(defaultOrganizer = '', defaultTenant = ''): TournamentForm {
  return {
    organizer_id: defaultOrganizer,
    tenant_id: defaultTenant,
    title: '',
    game: 'bgmi',
    team_size: 'squad',
    status: 'draft',
    total_slots: '16',
    entry_fee: '0',
    prize_pool: '0',
    prize_1st: '0',
    prize_2nd: '0',
    prize_3rd: '0',
    mvp_prize: '0',
    approval_mode: 'manual',
    banner_url: '',
    description: '',
    rules: '',
    registration_deadline: '',
    start_date: '',
  };
}

function toForm(tournament: Tournament): TournamentForm {
  const prize = tournament.prize_distribution || {};
  return {
    organizer_id: tournament.organizer_id,
    tenant_id: tournament.tenant_id || '',
    title: tournament.title,
    game: tournament.game,
    team_size: tournament.team_size,
    status: tournament.status,
    total_slots: String(tournament.total_slots),
    entry_fee: String(Math.round((tournament.entry_fee || 0) / 100)),
    prize_pool: String(Math.round((tournament.prize_pool || 0) / 100)),
    prize_1st: String(Math.round((prize['1'] || 0) / 100)),
    prize_2nd: String(Math.round((prize['2'] || 0) / 100)),
    prize_3rd: String(Math.round((prize['3'] || 0) / 100)),
    mvp_prize: String(Math.round((tournament.mvp_prize || 0) / 100)),
    approval_mode: tournament.approval_mode,
    banner_url: tournament.banner_url || '',
    description: tournament.description || '',
    rules: tournament.rules || '',
    registration_deadline: toDatetimeLocal(tournament.registration_deadline),
    start_date: toDatetimeLocal(tournament.start_date),
  };
}

function toPayload(form: TournamentForm) {
  return {
    organizer_id: form.organizer_id || undefined,
    tenant: form.tenant_id || null,
    title: form.title.trim(),
    game: form.game,
    team_size: form.team_size,
    status: form.status,
    total_slots: Math.max(1, Number(form.total_slots) || 1),
    entry_fee: Math.max(0, Math.round(Number(form.entry_fee || 0) * 100)),
    prize_pool: Math.max(0, Math.round(Number(form.prize_pool || 0) * 100)),
    prize_distribution: {
      '1': Math.max(0, Math.round(Number(form.prize_1st || 0) * 100)),
      '2': Math.max(0, Math.round(Number(form.prize_2nd || 0) * 100)),
      '3': Math.max(0, Math.round(Number(form.prize_3rd || 0) * 100)),
    },
    mvp_prize: Math.max(0, Math.round(Number(form.mvp_prize || 0) * 100)),
    approval_mode: form.approval_mode,
    banner_url: form.banner_url.trim() || null,
    description: form.description.trim() || null,
    rules: form.rules.trim() || null,
    registration_deadline: form.registration_deadline || null,
    start_date: form.start_date || null,
  };
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString();
}

export function AdminTournamentsPage() {
  const { notify } = useNotification();
  const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';

  const [loading, setLoading] = useState(true);
  const [savingCreate, setSavingCreate] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [actionTournamentId, setActionTournamentId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [game, setGame] = useState('all');
  const [mode, setMode] = useState('all');

  const [summary, setSummary] = useState<AdminTournamentSummary>(emptySummary());
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [organizers, setOrganizers] = useState<AdminOrganizerOption[]>([]);
  const [tenants, setTenants] = useState<AdminTenantRecord[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<TournamentForm>(emptyForm());

  const [editOpen, setEditOpen] = useState(false);
  const [editTournamentId, setEditTournamentId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<TournamentForm | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<AdminTournamentDetailResponse | null>(null);
  const [registrationActionId, setRegistrationActionId] = useState<string | null>(null);

  const loadTournaments = useCallback(async () => {
    const response = await dashboardsApi.adminTournaments({ search, status, game, mode });
    setSummary(response.summary);
    setTournaments(response.results);
  }, [game, mode, search, status]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await dashboardsApi.adminTournaments({ search, status, game, mode });
        if (!active) return;
        setSummary(response.summary);
        setTournaments(response.results);
      } finally {
        if (active) setLoading(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [game, mode, search, status]);

  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      try {
        const [organizerOptions, tenantOptions] = await Promise.all([
          dashboardsApi.adminOrganizers(),
          dashboardsApi.adminTenants(),
        ]);
        if (!active) return;
        setOrganizers(organizerOptions);
        setTenants(tenantOptions);
        setCreateForm((prev) => ({
          ...prev,
          organizer_id: prev.organizer_id || organizerOptions[0]?.id || '',
          tenant_id: prev.tenant_id || tenantOptions[0]?.id || '',
        }));
      } catch {
        if (!active) return;
        setOrganizers([]);
        setTenants([]);
      }
    };
    void loadMeta();
    return () => {
      active = false;
    };
  }, []);

  const openCreate = () => {
    setCreateForm(emptyForm(organizers[0]?.id || '', tenants[0]?.id || ''));
    setCreateOpen(true);
  };

  const openEdit = (tournament: Tournament) => {
    setEditTournamentId(tournament.id);
    setEditForm(toForm(tournament));
    setEditOpen(true);
  };

  const openDetail = async (tournamentId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const response = await dashboardsApi.adminTournamentDetail(tournamentId);
      setDetail(response);
    } catch (error) {
      notify('warning', 'Load failed', error instanceof Error ? error.message : 'Unable to load details.');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const submitCreate = async () => {
    if (!createForm.title.trim()) {
      notify('warning', 'Missing title', 'Tournament name is required.');
      return;
    }
    setSavingCreate(true);
    try {
      await tournamentsApi.create(toPayload(createForm));
      notify('success', 'Tournament created', `${createForm.title} created successfully.`);
      setCreateOpen(false);
      await loadTournaments();
    } catch (error) {
      notify('warning', 'Create failed', error instanceof Error ? error.message : 'Unable to create tournament.');
    } finally {
      setSavingCreate(false);
    }
  };

  const submitEdit = async () => {
    if (!editTournamentId || !editForm) return;
    setSavingEdit(true);
    try {
      await tournamentsApi.update(editTournamentId, toPayload(editForm));
      notify('success', 'Tournament updated', `${editForm.title} updated successfully.`);
      setEditOpen(false);
      setEditForm(null);
      setEditTournamentId(null);
      await loadTournaments();
      if (detail?.tournament.id === editTournamentId) {
        const refreshed = await dashboardsApi.adminTournamentDetail(editTournamentId);
        setDetail(refreshed);
      }
    } catch (error) {
      notify('warning', 'Update failed', error instanceof Error ? error.message : 'Unable to update tournament.');
    } finally {
      setSavingEdit(false);
    }
  };

  const removeTournament = async (tournament: Tournament) => {
    const confirmed = window.confirm(`Delete tournament "${tournament.title}"?`);
    if (!confirmed) return;
    setActionTournamentId(tournament.id);
    try {
      await tournamentsApi.remove(tournament.id);
      notify('success', 'Tournament deleted', `${tournament.title} deleted.`);
      await loadTournaments();
      if (detail?.tournament.id === tournament.id) {
        setDetailOpen(false);
        setDetail(null);
      }
    } catch (error) {
      notify('warning', 'Delete failed', error instanceof Error ? error.message : 'Unable to delete tournament.');
    } finally {
      setActionTournamentId(null);
    }
  };

  const cancelTournament = async (tournament: Tournament) => {
    if (tournament.status === 'cancelled') return;
    const confirmed = window.confirm(`Cancel tournament "${tournament.title}"?`);
    if (!confirmed) return;
    setActionTournamentId(tournament.id);
    try {
      await tournamentsApi.update(tournament.id, { status: 'cancelled' });
      notify('success', 'Tournament cancelled', `${tournament.title} has been cancelled.`);
      await loadTournaments();
      if (detail?.tournament.id === tournament.id) {
        const refreshed = await dashboardsApi.adminTournamentDetail(tournament.id);
        setDetail(refreshed);
      }
    } catch (error) {
      notify('warning', 'Cancel failed', error instanceof Error ? error.message : 'Unable to cancel tournament.');
    } finally {
      setActionTournamentId(null);
    }
  };

  const decideRegistration = async (registrationId: string, approvalStatus: 'approved' | 'rejected') => {
    if (!detail) return;
    setRegistrationActionId(registrationId);
    try {
      await dashboardsApi.decideAdminTournamentRegistration(detail.tournament.id, registrationId, approvalStatus);
      notify('success', 'Registration updated', `Registration ${approvalStatus}.`);
      const refreshed = await dashboardsApi.adminTournamentDetail(detail.tournament.id);
      setDetail(refreshed);
      await loadTournaments();
    } catch (error) {
      notify('warning', 'Action failed', error instanceof Error ? error.message : 'Unable to update registration.');
    } finally {
      setRegistrationActionId(null);
    }
  };

  const organizerOptions = useMemo(
    () => organizers.map((organizer) => ({ value: organizer.id, label: `${organizer.username} (${organizer.email})` })),
    [organizers]
  );
  const tenantOptions = useMemo(
    () => [
      { value: '', label: 'No tenant' },
      ...tenants.map((tenant) => ({ value: tenant.id, label: `${tenant.name} (@${tenant.slug})` })),
    ],
    [tenants]
  );

  const selectedCreateMapRotation = GAME_MATCH_PLAN[createForm.game];
  const selectedEditMapRotation = editForm ? GAME_MATCH_PLAN[editForm.game] : [];

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Tournament Management</h1>
            <p className="text-slate-400 text-sm mt-1">Create, update, cancel, delete, and supervise registrations and winners</p>
          </div>
          <Button icon={<Plus size={16} />} onClick={openCreate}>
            Create Tournament
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {[
            { label: 'Total', value: summary.total },
            { label: 'Draft', value: summary.draft },
            { label: 'Open', value: summary.open },
            { label: 'Ongoing', value: summary.ongoing },
            { label: 'Completed', value: summary.completed },
            { label: 'Cancelled', value: summary.cancelled },
          ].map((item) => (
            <Card key={item.label}>
              <CardBody>
                <p className="text-lg font-bold text-white">{item.value}</p>
                <p className="text-2xs uppercase tracking-wider text-slate-500">{item.label}</p>
              </CardBody>
            </Card>
          ))}
        </div>

        <Card>
          <CardBody className="grid grid-cols-1 lg:grid-cols-4 gap-3">
            <Input
              label="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="name, organizer, tenant"
              icon={<Search size={16} />}
            />
            <Select
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              options={[
                { value: 'all', label: 'All status' },
                { value: 'draft', label: 'Draft' },
                { value: 'open', label: 'Open' },
                { value: 'ongoing', label: 'Ongoing' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
            <Select
              label="Game"
              value={game}
              onChange={(event) => setGame(event.target.value)}
              options={[
                { value: 'all', label: 'All games' },
                { value: 'bgmi', label: 'BGMI' },
                { value: 'freefire', label: 'Free Fire' },
                { value: 'cod_mobile', label: 'COD Mobile' },
              ]}
            />
            <Select
              label="Mode"
              value={mode}
              onChange={(event) => setMode(event.target.value)}
              options={[
                { value: 'all', label: 'All modes' },
                { value: 'squad', label: 'Squad' },
                { value: 'duo', label: 'Duo' },
                { value: 'solo', label: 'Solo' },
              ]}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">All Tournaments</h2>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <tbody>
                    <SkeletonTableRows rows={7} cols={10} />
                  </tbody>
                </table>
              </div>
            ) : tournaments.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No tournaments found.</div>
            ) : (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Tournament</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Game / Mode</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Slots</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Entry</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Prize</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Start</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Registration</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tournaments.map((tournament) => {
                      const statusConfig = getStatusConfig(tournament.status);
                      const gameConfig = getGameConfig(tournament.game);
                      return (
                        <tr key={tournament.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3">
                              <img
                                src={tournament.banner_url || fallbackBanner}
                                alt={tournament.title}
                                className="w-10 h-10 rounded-lg object-cover"
                                onError={(event) => {
                                  event.currentTarget.src = fallbackBanner;
                                }}
                              />
                              <div>
                                <p className="text-sm font-semibold text-white">{tournament.title}</p>
                                <p className="text-2xs text-slate-500">Organizer: {tournament.organizer_username || '—'}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            <Badge variant={gameConfig.variant} size="sm">{gameConfig.label}</Badge>
                            <p className="text-2xs text-slate-500 mt-1 uppercase">{tournament.team_size}</p>
                          </td>
                          <td className="px-5 py-3">
                            <Badge variant={statusConfig.variant} dot={statusConfig.dot} size="sm">
                              {statusConfig.label}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-right text-sm text-slate-300">{tournament.filled_slots}/{tournament.total_slots}</td>
                          <td className="px-5 py-3 text-right text-sm text-slate-300">{formatCurrency(tournament.entry_fee)}</td>
                          <td className="px-5 py-3 text-right text-sm font-semibold text-gold-300">{formatCurrency(tournament.prize_pool)}</td>
                          <td className="px-5 py-3 text-right text-sm text-slate-400">{formatDate(tournament.start_date)}</td>
                          <td className="px-5 py-3 text-right text-sm text-slate-400">{tournament.approval_mode === 'manual' ? 'Manual' : 'Auto'}</td>
                          <td className="px-5 py-3">
                            <div className="flex items-center justify-end gap-2">
                              <Button size="xs" variant="ghost" icon={<Eye size={12} />} onClick={() => { void openDetail(tournament.id); }}>
                                View
                              </Button>
                              <Button size="xs" variant="ghost" icon={<Pencil size={12} />} onClick={() => openEdit(tournament)}>
                                Edit
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                icon={<XCircle size={12} />}
                                loading={actionTournamentId === tournament.id}
                                onClick={() => { void cancelTournament(tournament); }}
                              >
                                Cancel
                              </Button>
                              <Button
                                size="xs"
                                variant="ghost"
                                icon={<Trash2 size={12} />}
                                loading={actionTournamentId === tournament.id}
                                onClick={() => { void removeTournament(tournament); }}
                              >
                                Delete
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Create Tournament" size="xl">
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input label="Tournament Name" value={createForm.title} onChange={(e) => setCreateForm((prev) => ({ ...prev, title: e.target.value }))} />
            <Select
              label="Organizer"
              value={createForm.organizer_id}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, organizer_id: e.target.value }))}
              options={organizerOptions.length > 0 ? organizerOptions : [{ value: '', label: 'No organizer found' }]}
            />
            <Select
              label="Tenant"
              value={createForm.tenant_id}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, tenant_id: e.target.value }))}
              options={tenantOptions}
            />
            <Select
              label="Game Type"
              value={createForm.game}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, game: e.target.value as TournamentForm['game'] }))}
              options={[
                { value: 'bgmi', label: 'BGMI' },
                { value: 'freefire', label: 'Free Fire' },
                { value: 'cod_mobile', label: 'COD Mobile' },
              ]}
            />
            <Select
              label="Mode"
              value={createForm.team_size}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, team_size: e.target.value as TournamentForm['team_size'] }))}
              options={[
                { value: 'squad', label: 'Squad' },
                { value: 'duo', label: 'Duo' },
                { value: 'solo', label: 'Solo' },
              ]}
            />
            <Select
              label="Tournament Status"
              value={createForm.status}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, status: e.target.value as TournamentForm['status'] }))}
              options={[
                { value: 'draft', label: 'Draft' },
                { value: 'open', label: 'Open' },
                { value: 'ongoing', label: 'Ongoing' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
            <Input label="Max Slots" type="number" min="1" value={createForm.total_slots} onChange={(e) => setCreateForm((prev) => ({ ...prev, total_slots: e.target.value }))} />
            <Input label="Entry Fee (₹)" type="number" min="0" value={createForm.entry_fee} onChange={(e) => setCreateForm((prev) => ({ ...prev, entry_fee: e.target.value }))} />
            <Input label="Prize Pool (₹)" type="number" min="0" value={createForm.prize_pool} onChange={(e) => setCreateForm((prev) => ({ ...prev, prize_pool: e.target.value }))} />
            <Input label="1st Prize (₹)" type="number" min="0" value={createForm.prize_1st} onChange={(e) => setCreateForm((prev) => ({ ...prev, prize_1st: e.target.value }))} />
            <Input label="2nd Prize (₹)" type="number" min="0" value={createForm.prize_2nd} onChange={(e) => setCreateForm((prev) => ({ ...prev, prize_2nd: e.target.value }))} />
            <Input label="3rd Prize (₹)" type="number" min="0" value={createForm.prize_3rd} onChange={(e) => setCreateForm((prev) => ({ ...prev, prize_3rd: e.target.value }))} />
            <Input label="MVP Prize (₹)" type="number" min="0" value={createForm.mvp_prize} onChange={(e) => setCreateForm((prev) => ({ ...prev, mvp_prize: e.target.value }))} />
            <Input label="Registration Deadline" type="datetime-local" value={createForm.registration_deadline} onChange={(e) => setCreateForm((prev) => ({ ...prev, registration_deadline: e.target.value }))} />
            <Input label="Start Date/Time" type="datetime-local" value={createForm.start_date} onChange={(e) => setCreateForm((prev) => ({ ...prev, start_date: e.target.value }))} />
            <Select
              label="Registration Approval"
              value={createForm.approval_mode}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, approval_mode: e.target.value as TournamentForm['approval_mode'] }))}
              options={[
                { value: 'manual', label: 'Manual approve/reject' },
                { value: 'auto', label: 'Auto approve' },
              ]}
            />
            <Input label="Image/Banner URL" value={createForm.banner_url} onChange={(e) => setCreateForm((prev) => ({ ...prev, banner_url: e.target.value }))} />
          </div>
          <Textarea label="Rules" rows={4} value={createForm.rules} onChange={(e) => setCreateForm((prev) => ({ ...prev, rules: e.target.value }))} />
          <Textarea label="Description" rows={3} value={createForm.description} onChange={(e) => setCreateForm((prev) => ({ ...prev, description: e.target.value }))} />

          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3">
            <p className="text-cyan-300 text-xs uppercase tracking-[0.16em] font-semibold">Auto Match Count</p>
            <p className="text-sm text-slate-200 mt-1">
              {createForm.game === 'freefire' ? 'Free Fire = 6 matches' : 'BGMI/COD Mobile = 3 matches'}
            </p>
            <p className="text-2xs text-slate-400 mt-1">Maps: {selectedCreateMapRotation.join(' • ')}</p>
          </div>

          <div className="flex justify-end">
            <Button onClick={() => { void submitCreate(); }} loading={savingCreate}>
              Create Tournament
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={editOpen} onClose={() => setEditOpen(false)} title="Edit Tournament" size="xl">
        {!editForm ? null : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input label="Tournament Name" value={editForm.title} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, title: e.target.value } : prev))} />
              <Select
                label="Organizer"
                value={editForm.organizer_id}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, organizer_id: e.target.value } : prev))}
                options={organizerOptions.length > 0 ? organizerOptions : [{ value: '', label: 'No organizer found' }]}
              />
              <Select
                label="Tenant"
                value={editForm.tenant_id}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, tenant_id: e.target.value } : prev))}
                options={tenantOptions}
              />
              <Select
                label="Game Type"
                value={editForm.game}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, game: e.target.value as TournamentForm['game'] } : prev))}
                options={[
                  { value: 'bgmi', label: 'BGMI' },
                  { value: 'freefire', label: 'Free Fire' },
                  { value: 'cod_mobile', label: 'COD Mobile' },
                ]}
              />
              <Select
                label="Mode"
                value={editForm.team_size}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, team_size: e.target.value as TournamentForm['team_size'] } : prev))}
                options={[
                  { value: 'squad', label: 'Squad' },
                  { value: 'duo', label: 'Duo' },
                  { value: 'solo', label: 'Solo' },
                ]}
              />
              <Select
                label="Tournament Status"
                value={editForm.status}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, status: e.target.value as TournamentForm['status'] } : prev))}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'open', label: 'Open' },
                  { value: 'ongoing', label: 'Ongoing' },
                  { value: 'completed', label: 'Completed' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
              <Input label="Max Slots" type="number" min="1" value={editForm.total_slots} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, total_slots: e.target.value } : prev))} />
              <Input label="Entry Fee (₹)" type="number" min="0" value={editForm.entry_fee} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, entry_fee: e.target.value } : prev))} />
              <Input label="Prize Pool (₹)" type="number" min="0" value={editForm.prize_pool} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, prize_pool: e.target.value } : prev))} />
              <Input label="1st Prize (₹)" type="number" min="0" value={editForm.prize_1st} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, prize_1st: e.target.value } : prev))} />
              <Input label="2nd Prize (₹)" type="number" min="0" value={editForm.prize_2nd} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, prize_2nd: e.target.value } : prev))} />
              <Input label="3rd Prize (₹)" type="number" min="0" value={editForm.prize_3rd} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, prize_3rd: e.target.value } : prev))} />
              <Input label="MVP Prize (₹)" type="number" min="0" value={editForm.mvp_prize} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, mvp_prize: e.target.value } : prev))} />
              <Input label="Registration Deadline" type="datetime-local" value={editForm.registration_deadline} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, registration_deadline: e.target.value } : prev))} />
              <Input label="Start Date/Time" type="datetime-local" value={editForm.start_date} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, start_date: e.target.value } : prev))} />
              <Select
                label="Registration Approval"
                value={editForm.approval_mode}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, approval_mode: e.target.value as TournamentForm['approval_mode'] } : prev))}
                options={[
                  { value: 'manual', label: 'Manual approve/reject' },
                  { value: 'auto', label: 'Auto approve' },
                ]}
              />
              <Input label="Image/Banner URL" value={editForm.banner_url} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, banner_url: e.target.value } : prev))} />
            </div>
            <Textarea label="Rules" rows={4} value={editForm.rules} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, rules: e.target.value } : prev))} />
            <Textarea label="Description" rows={3} value={editForm.description} onChange={(e) => setEditForm((prev) => (prev ? { ...prev, description: e.target.value } : prev))} />

            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3">
              <p className="text-cyan-300 text-xs uppercase tracking-[0.16em] font-semibold">Auto Match Count</p>
              <p className="text-sm text-slate-200 mt-1">
                {editForm.game === 'freefire' ? 'Free Fire = 6 matches' : 'BGMI/COD Mobile = 3 matches'}
              </p>
              <p className="text-2xs text-slate-400 mt-1">Maps: {selectedEditMapRotation.join(' • ')}</p>
            </div>

            <div className="flex justify-end">
              <Button onClick={() => { void submitEdit(); }} loading={savingEdit}>
                Save Tournament
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={detailOpen} onClose={() => setDetailOpen(false)} title="Tournament Details" size="xl">
        {detailLoading || !detail ? (
          <p className="text-sm text-slate-400">Loading tournament details...</p>
        ) : (
          <div className="space-y-5">
            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-4">
              <p className="text-white font-semibold">{detail.tournament.title}</p>
              <p className="text-xs text-slate-400 mt-1">
                {getGameConfig(detail.tournament.game).label} • {detail.tournament.team_size.toUpperCase()} • {detail.required_match_count} matches
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Start: {formatDateTime(detail.tournament.start_date)} • Deadline: {formatDateTime(detail.tournament.registration_deadline)}
              </p>
              <p className="text-xs text-slate-500 mt-1">Maps: {detail.map_rotation.join(' • ')}</p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Registered</p>
                <p className="text-lg font-bold text-white mt-1">{detail.registration_summary.total}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Approved</p>
                <p className="text-lg font-bold text-success-400 mt-1">{detail.registration_summary.approved}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Pending</p>
                <p className="text-lg font-bold text-warning-400 mt-1">{detail.registration_summary.pending}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Rejected</p>
                <p className="text-lg font-bold text-danger-400 mt-1">{detail.registration_summary.rejected}</p>
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold text-white mb-2">Registered Teams / Players</p>
              {detail.registrations.length === 0 ? (
                <p className="text-xs text-slate-500">No registrations yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {detail.registrations.map((registration) => (
                    <div key={registration.id} className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-white">
                            Slot {registration.slot_number ?? '—'} • {registration.team.name}
                          </p>
                          <p className="text-2xs text-slate-400">
                            Captain: {registration.team.captain_username} • Members: {registration.team.member_count}
                          </p>
                          <p className="text-2xs text-slate-500 mt-1">
                            Payment: {registration.payment_status} • Approval: {registration.approval_status}
                          </p>
                          <div className="mt-1 space-y-0.5">
                            {registration.players.map((player) => (
                              <p key={player.user_id} className="text-2xs text-slate-500">
                                {player.username} ({player.in_game_name}) • {player.email}
                              </p>
                            ))}
                          </div>
                        </div>
                        {registration.approval_status === 'pending' && detail.tournament.approval_mode === 'manual' && (
                          <div className="flex items-center gap-1">
                            <Button
                              size="xs"
                              variant="secondary"
                              loading={registrationActionId === registration.id}
                              onClick={() => { void decideRegistration(registration.id, 'approved'); }}
                            >
                              Approve
                            </Button>
                            <Button
                              size="xs"
                              variant="danger"
                              loading={registrationActionId === registration.id}
                              onClick={() => { void decideRegistration(registration.id, 'rejected'); }}
                            >
                              Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="text-sm font-semibold text-white mb-2">Match Schedule</p>
              <div className="space-y-2">
                {detail.match_schedule.map((match) => (
                  <div key={match.match_id} className="rounded-lg border border-arena-border bg-arena-bg/60 p-2.5 text-xs text-slate-300">
                    Match {match.match_number}: {match.map} • {match.status} • {formatDateTime(match.scheduled_at)}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold text-white mb-2">Results & Winners</p>
              {detail.winners.length === 0 ? (
                <p className="text-xs text-slate-500">No winners yet. Complete matches and submit results.</p>
              ) : (
                <div className="space-y-2">
                  {detail.winners.map((winner) => (
                    <div key={winner.team_id} className="rounded-lg border border-arena-border bg-arena-bg/60 p-3 text-xs">
                      <p className="text-white font-semibold">
                        #{winner.position} {winner.team_name} • {formatCurrency(winner.prize_amount)}
                      </p>
                      <p className="text-slate-500 mt-1">
                        Total: {winner.total_points} • Kills: {winner.kills} • Place Pts: {winner.placement_points}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Link to={`/org/tournaments/${detail.tournament.id}/live`}>
                <Button variant="secondary">Manage Live Results</Button>
              </Link>
            </div>
          </div>
        )}
      </Modal>
    </PageShell>
  );
}
