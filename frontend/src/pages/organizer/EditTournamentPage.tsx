import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { Skeleton, SkeletonText } from '../../components/ui/Skeleton';
import { dashboardsApi, tournamentsApi } from '../../lib/api';
import { useNotification } from '../../context/NotificationContext';
import type { Tournament } from '../../types/database';

interface FormState {
  tenant_id: string;
  title: string;
  description: string;
  game: 'bgmi' | 'freefire';
  status: 'draft' | 'open' | 'ongoing' | 'completed' | 'cancelled';
  team_size: 'solo' | 'duo' | 'squad';
  total_slots: string;
  banner_url: string;
  entry_fee: string;
  prize_pool: string;
  mvp_prize: string;
  approval_mode: 'auto' | 'manual';
  registration_deadline: string;
  start_date: string;
  rules: string;
}

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const offset = date.getTimezoneOffset();
  const normalized = new Date(date.getTime() - offset * 60000);
  return normalized.toISOString().slice(0, 16);
}

function fromTournament(tournament: Tournament): FormState {
  return {
    tenant_id: String((tournament as Tournament & { tenant?: string | null }).tenant_id ?? (tournament as Tournament & { tenant?: string | null }).tenant ?? ''),
    title: tournament.title,
    description: tournament.description ?? '',
    game: tournament.game,
    status: tournament.status,
    team_size: tournament.team_size,
    total_slots: String(tournament.total_slots),
    banner_url: tournament.banner_url ?? '',
    entry_fee: String(Math.round(tournament.entry_fee / 100)),
    prize_pool: String(Math.round(tournament.prize_pool / 100)),
    mvp_prize: String(Math.round(tournament.mvp_prize / 100)),
    approval_mode: tournament.approval_mode,
    registration_deadline: toDatetimeLocal(tournament.registration_deadline),
    start_date: toDatetimeLocal(tournament.start_date),
    rules: tournament.rules ?? '',
  };
}

export function EditTournamentPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { notify } = useNotification();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [tenantOptions, setTenantOptions] = useState<Array<{ value: string; label: string }>>([]);

  useEffect(() => {
    if (!id) return;

    let active = true;
    const load = async () => {
      try {
        const [data, tenants] = await Promise.all([
          tournamentsApi.detail(id),
          dashboardsApi.organizerTenants(),
        ]);
        if (!active) return;
        const options = tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }));
        setTenantOptions(options);
        setTournament(data);
        const nextForm = fromTournament(data);
        if (!nextForm.tenant_id && options[0]) {
          nextForm.tenant_id = options[0].value;
        }
        setForm(nextForm);
      } catch (error) {
        if (!active) return;
        notify('warning', 'Unable to load tournament', error instanceof Error ? error.message : 'Request failed');
        navigate('/org/tournaments');
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [id, navigate, notify]);

  const canSave = useMemo(() => {
    if (!form) return false;
    return form.title.trim().length > 0 && Number(form.total_slots) > 0;
  }, [form]);

  const hasStarted = useMemo(() => {
    if (!tournament) return false;
    if (tournament.status === 'ongoing' || tournament.status === 'completed') return true;
    if (!tournament.start_date) return false;
    return new Date(tournament.start_date).getTime() <= Date.now();
  }, [tournament]);

  const statusOptions = useMemo(() => {
    const options: Array<{ value: FormState['status']; label: string }> = [
      { value: 'draft', label: 'Draft' },
      { value: 'open', label: 'Open' },
      { value: 'ongoing', label: 'Ongoing' },
      { value: 'completed', label: 'Completed' },
      { value: 'cancelled', label: 'Cancelled' },
    ];

    if (!hasStarted) return options;
    return options.filter(
      (option) => option.value === form?.status || (option.value !== 'draft' && option.value !== 'cancelled')
    );
  }, [hasStarted, form?.status]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleSave = async () => {
    if (!id || !form) return;
    if (!form.tenant_id) {
      notify('warning', 'Tenant required', 'Select your organizer tenant to update this tournament.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        tenant_id: form.tenant_id,
        title: form.title,
        description: form.description || null,
        game: form.game,
        status: form.status,
        team_size: form.team_size,
        total_slots: Number(form.total_slots),
        banner_url: form.banner_url || null,
        entry_fee: Math.round(Number(form.entry_fee || 0) * 100),
        prize_pool: Math.round(Number(form.prize_pool || 0) * 100),
        mvp_prize: Math.round(Number(form.mvp_prize || 0) * 100),
        approval_mode: form.approval_mode,
        registration_deadline: form.registration_deadline || null,
        start_date: form.start_date || null,
        rules: form.rules || null,
      };

      const updated = await tournamentsApi.update(id, payload);
      setTournament(updated);
      setForm(fromTournament(updated));
      notify('success', 'Tournament updated', 'Changes have been saved.');
    } catch (error) {
      notify('warning', 'Update failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !form || !tournament) {
    return (
      <PageShell variant="dashboard">
        <div className="max-w-3xl mx-auto space-y-6" aria-busy="true">
          <div className="space-y-3">
            <Skeleton height={16} width={140} />
            <Skeleton height={34} width={260} />
            <Skeleton height={14} width={200} />
          </div>
          <div className="arena-card p-5 space-y-4">
            <Skeleton height={44} className="w-full" />
            <Skeleton height={96} className="w-full" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Skeleton height={44} className="w-full" />
              <Skeleton height={44} className="w-full" />
            </div>
            <Skeleton height={180} className="w-full" />
            <SkeletonText lines={4} />
          </div>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell variant="dashboard">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Link to="/org/tournaments" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white mb-3">
              <ArrowLeft size={14} />
              Back to tournaments
            </Link>
            <h1 className="font-display text-3xl font-bold text-white">Edit Tournament</h1>
            <p className="text-slate-400 text-sm mt-1">{tournament.title}</p>
          </div>
          <Link to={`/org/tournaments/${tournament.id}/live`}>
            <Button variant="secondary">Open Live View</Button>
          </Link>
        </div>

        <div className="arena-card p-6 space-y-4">
          <Input label="Title" value={form.title} onChange={(e) => update('title', e.target.value)} required />
          <Textarea label="Description" value={form.description} onChange={(e) => update('description', e.target.value)} rows={4} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Organizer Tenant"
              value={form.tenant_id}
              onChange={(e) => update('tenant_id', e.target.value)}
              options={
                tenantOptions.length > 0
                  ? tenantOptions
                  : [{ value: '', label: 'No tenant available' }]
              }
              disabled={tenantOptions.length === 0}
            />
            <Select
              label="Game"
              value={form.game}
              onChange={(e) => update('game', e.target.value as FormState['game'])}
              options={[
                { value: 'bgmi', label: 'BGMI' },
                { value: 'freefire', label: 'Free Fire' },
              ]}
            />
            <Select
              label="Status"
              value={form.status}
              onChange={(e) => update('status', e.target.value as FormState['status'])}
              options={statusOptions}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Team Size"
              value={form.team_size}
              onChange={(e) => update('team_size', e.target.value as FormState['team_size'])}
              options={[
                { value: 'solo', label: 'Solo' },
                { value: 'duo', label: 'Duo' },
                { value: 'squad', label: 'Squad' },
              ]}
            />
            <Input
              label="Total Slots"
              type="number"
              min="1"
              value={form.total_slots}
              onChange={(e) => update('total_slots', e.target.value)}
            />
          </div>

          <ImageUploadField
            label="Banner Image"
            value={form.banner_url}
            onChange={(url) => update('banner_url', url)}
            folder="tournaments/banners"
            previewClassName="w-full h-40 object-cover rounded-xl border border-arena-border bg-arena-surface"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input label="Entry Fee (INR)" type="number" min="0" value={form.entry_fee} onChange={(e) => update('entry_fee', e.target.value)} />
            <Input label="Prize Pool (INR)" type="number" min="0" value={form.prize_pool} onChange={(e) => update('prize_pool', e.target.value)} />
            <Input label="MVP Prize (INR)" type="number" min="0" value={form.mvp_prize} onChange={(e) => update('mvp_prize', e.target.value)} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Registration Deadline"
              type="datetime-local"
              value={form.registration_deadline}
              onChange={(e) => update('registration_deadline', e.target.value)}
            />
            <Input
              label="Start Date"
              type="datetime-local"
              value={form.start_date}
              onChange={(e) => update('start_date', e.target.value)}
            />
          </div>

          <Select
            label="Approval Mode"
            value={form.approval_mode}
            onChange={(e) => update('approval_mode', e.target.value as FormState['approval_mode'])}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'manual', label: 'Manual' },
            ]}
          />

          <Textarea label="Rules" value={form.rules} onChange={(e) => update('rules', e.target.value)} rows={6} />
        </div>

        <div className="flex justify-end">
          <Button onClick={handleSave} icon={<Save size={16} />} disabled={!canSave} loading={saving}>
            Save Changes
          </Button>
        </div>
      </div>
    </PageShell>
  );
}
