import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { Skeleton, SkeletonText } from '../../components/ui/Skeleton';
import {
  dashboardsApi,
  tournamentsApi,
  type TournamentBrandingKitRecord,
  type TournamentSponsorSlotRecord,
  type TournamentTemplate,
  type TournamentTemplatePreset,
} from '../../lib/api';
import { useNotification } from '../../context/NotificationContext';
import type { Tournament } from '../../types/database';

interface FormState {
  tenant_id: string;
  title: string;
  description: string;
  game: 'bgmi' | 'freefire' | 'cod_mobile';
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

interface SponsorDraftForm {
  sponsor_name: string;
  slot_name: string;
  placement: TournamentSponsorSlotRecord['placement'];
  image_url: string;
  click_url: string;
  priority: string;
}

const GAME_MATCH_PLAN: Record<FormState['game'], string[]> = {
  bgmi: ['Erangel', 'Miramar', 'Rondo'],
  freefire: ['Bermuda', 'Purgatory', 'Kalahari', 'Alpine', 'Nexterra', 'Solara'],
  cod_mobile: ['Isolated', 'Blackout', 'Alcatraz'],
};

function paiseToRupeeString(value: number | null | undefined): string {
  return String(((value ?? 0) / 100).toFixed(2));
}

function applyTemplateToForm(
  previous: FormState,
  template: Pick<TournamentTemplate, 'game' | 'team_size' | 'total_slots' | 'approval_mode' | 'entry_fee' | 'prize_pool' | 'mvp_prize' | 'rules' | 'description'>,
): FormState {
  return {
    ...previous,
    game: template.game,
    team_size: template.team_size,
    total_slots: String(template.total_slots),
    approval_mode: template.approval_mode,
    entry_fee: paiseToRupeeString(template.entry_fee),
    prize_pool: paiseToRupeeString(template.prize_pool),
    mvp_prize: paiseToRupeeString(template.mvp_prize),
    rules: template.rules ?? previous.rules,
    description: template.description ?? previous.description,
  };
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
  const [templateOptions, setTemplateOptions] = useState<TournamentTemplate[]>([]);
  const [presetOptions, setPresetOptions] = useState<TournamentTemplatePreset[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedPresetKey, setSelectedPresetKey] = useState<TournamentTemplatePreset['preset_key'] | ''>('');
  const [brandingKit, setBrandingKit] = useState<TournamentBrandingKitRecord | null>(null);
  const [sponsorSlots, setSponsorSlots] = useState<TournamentSponsorSlotRecord[]>([]);
  const [savingBranding, setSavingBranding] = useState(false);
  const [savingSponsor, setSavingSponsor] = useState(false);
  const [sponsorDraft, setSponsorDraft] = useState<SponsorDraftForm>({
    sponsor_name: '',
    slot_name: '',
    placement: 'sidebar',
    image_url: '',
    click_url: '',
    priority: '100',
  });
  const selectedGameMaps = form ? GAME_MATCH_PLAN[form.game] : [];

  useEffect(() => {
    if (!id) return;

    let active = true;
    const load = async () => {
      try {
        const [data, tenants, presets, branding, sponsors] = await Promise.all([
          tournamentsApi.detail(id),
          dashboardsApi.organizerTenants(),
          tournamentsApi.templatePresets(),
          tournamentsApi.brandingKit(id),
          tournamentsApi.listSponsors(id),
        ]);
        if (!active) return;
        const options = tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }));
        setTenantOptions(options);
        setPresetOptions(presets);
        setTournament(data);
        const nextForm = fromTournament(data);
        if (!nextForm.tenant_id && options[0]) {
          nextForm.tenant_id = options[0].value;
        }
        const tenantId = nextForm.tenant_id || options[0]?.value || '';
        const templates = tenantId ? await tournamentsApi.listTemplates({ tenant_id: tenantId }) : [];
        if (!active) return;
        setTemplateOptions(templates);
        setSelectedTemplateId((data as Tournament & { applied_template_id?: string | null }).applied_template_id ?? '');
        setBrandingKit(branding);
        setSponsorSlots(sponsors);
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

  useEffect(() => {
    if (!form?.tenant_id) {
      setTemplateOptions([]);
      setSelectedTemplateId('');
      return;
    }
    let active = true;
    tournamentsApi
      .listTemplates({ tenant_id: form.tenant_id })
      .then((templates) => {
        if (!active) return;
        setTemplateOptions(templates);
      })
      .catch(() => {
        if (!active) return;
        setTemplateOptions([]);
      });
    return () => {
      active = false;
    };
  }, [form?.tenant_id]);

  const handleApplyTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!form || !templateId) return;
    const template = templateOptions.find((item) => item.id === templateId);
    if (!template) return;
    setForm(applyTemplateToForm(form, template));
    notify('success', 'Template applied', `${template.name} values loaded.`);
  };

  const handleCreateFromPreset = async () => {
    if (!form?.tenant_id) {
      notify('warning', 'Tenant required', 'Select tenant before creating preset template.');
      return;
    }
    if (!selectedPresetKey) {
      notify('warning', 'Select preset', 'Choose a preset before applying.');
      return;
    }
    try {
      const created = await tournamentsApi.createTemplateFromPreset({
        preset_key: selectedPresetKey,
        tenant_id: form.tenant_id,
      });
      setTemplateOptions((prev) => [created, ...prev]);
      setSelectedTemplateId(created.id);
      setForm((prev) => (prev ? applyTemplateToForm(prev, created) : prev));
      notify('success', 'Preset template created', created.name);
    } catch (error) {
      notify('warning', 'Preset failed', error instanceof Error ? error.message : 'Could not create preset template.');
    }
  };

  const updateBrandingField = <K extends keyof TournamentBrandingKitRecord>(
    key: K,
    value: TournamentBrandingKitRecord[K],
  ) => {
    setBrandingKit((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleSaveBranding = async () => {
    if (!id || !brandingKit) return;
    setSavingBranding(true);
    try {
      const updated = await tournamentsApi.updateBrandingKit(id, {
        primary_color: brandingKit.primary_color,
        secondary_color: brandingKit.secondary_color,
        accent_color: brandingKit.accent_color,
        logo_url: brandingKit.logo_url || null,
        header_text: brandingKit.header_text || null,
        footer_text: brandingKit.footer_text || null,
        is_enabled: brandingKit.is_enabled,
      });
      setBrandingKit(updated);
      notify('success', 'Branding updated', 'Branding kit has been saved.');
    } catch (error) {
      notify('warning', 'Branding update failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleCreateSponsorSlot = async () => {
    if (!id) return;
    if (!sponsorDraft.sponsor_name.trim() || !sponsorDraft.slot_name.trim() || !sponsorDraft.image_url.trim()) {
      notify('warning', 'Missing sponsor fields', 'Sponsor name, slot name, and image URL are required.');
      return;
    }
    setSavingSponsor(true);
    try {
      const created = await tournamentsApi.createSponsorSlot(id, {
        sponsor_name: sponsorDraft.sponsor_name.trim(),
        slot_name: sponsorDraft.slot_name.trim(),
        placement: sponsorDraft.placement,
        image_url: sponsorDraft.image_url.trim(),
        click_url: sponsorDraft.click_url.trim() || null,
        priority: Number(sponsorDraft.priority || 100),
        is_active: true,
      });
      setSponsorSlots((prev) => [created, ...prev].sort((a, b) => a.priority - b.priority));
      setSponsorDraft({
        sponsor_name: '',
        slot_name: '',
        placement: 'sidebar',
        image_url: '',
        click_url: '',
        priority: '100',
      });
      notify('success', 'Sponsor added', `${created.sponsor_name} has been added.`);
    } catch (error) {
      notify('warning', 'Sponsor create failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSavingSponsor(false);
    }
  };

  const handleToggleSponsorSlot = async (slot: TournamentSponsorSlotRecord) => {
    if (!id) return;
    setSavingSponsor(true);
    try {
      const updated = await tournamentsApi.updateSponsorSlot(id, slot.id, { is_active: !slot.is_active });
      setSponsorSlots((prev) => prev.map((item) => (item.id === slot.id ? updated : item)));
      notify('success', 'Sponsor updated', `${updated.slot_name} is now ${updated.is_active ? 'active' : 'inactive'}.`);
    } catch (error) {
      notify('warning', 'Sponsor update failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSavingSponsor(false);
    }
  };

  const handleDeleteSponsorSlot = async (slot: TournamentSponsorSlotRecord) => {
    if (!id) return;
    setSavingSponsor(true);
    try {
      await tournamentsApi.deleteSponsorSlot(id, slot.id);
      setSponsorSlots((prev) => prev.filter((item) => item.id !== slot.id));
      notify('success', 'Sponsor removed', `${slot.slot_name} deleted.`);
    } catch (error) {
      notify('warning', 'Sponsor delete failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSavingSponsor(false);
    }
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
        template_id: selectedTemplateId || undefined,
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
                { value: 'cod_mobile', label: 'COD Mobile' },
              ]}
            />
            <Select
              label="Status"
              value={form.status}
              onChange={(e) => update('status', e.target.value as FormState['status'])}
              options={statusOptions}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
            <Select
              label="Reusable Template"
              value={selectedTemplateId}
              onChange={(e) => handleApplyTemplate(e.target.value)}
              options={[
                { value: '', label: 'No template override' },
                ...templateOptions.map((template) => ({
                  value: template.id,
                  label: `${template.name} • ${template.game.toUpperCase()}`,
                })),
              ]}
            />
            <Select
              label="Quick Preset"
              value={selectedPresetKey}
              onChange={(e) => setSelectedPresetKey(e.target.value as TournamentTemplatePreset['preset_key'])}
              options={[
                { value: '', label: 'Select preset' },
                ...presetOptions.map((preset) => ({
                  value: preset.preset_key,
                  label: preset.name,
                })),
              ]}
            />
            <Button variant="secondary" onClick={handleCreateFromPreset} className="h-[42px]">
              Use Preset
            </Button>
          </div>

          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 space-y-2">
            <p className="text-cyan-300 text-xs uppercase tracking-[0.16em] font-semibold">Auto Match Plan</p>
            <p className="text-sm text-white">
              {form.game === 'bgmi'
                ? 'BGMI tournaments always run 3 matches.'
                : form.game === 'freefire'
                  ? 'Free Fire tournaments always run 6 matches.'
                  : 'COD Mobile tournaments always run 3 matches.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {selectedGameMaps.map((mapName, index) => (
                <span key={mapName} className="inline-flex items-center rounded-md border border-arena-border bg-arena-surface px-2.5 py-1 text-2xs text-slate-200">
                  Match {index + 1}: {mapName}
                </span>
              ))}
            </div>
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

        {brandingKit && (
          <div className="arena-card p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white">Branding Kit</h2>
              <p className="text-slate-400 text-xs mt-1">Customize tournament look and partner surfaces.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Primary Color" value={brandingKit.primary_color} onChange={(e) => updateBrandingField('primary_color', e.target.value)} />
              <Input label="Secondary Color" value={brandingKit.secondary_color} onChange={(e) => updateBrandingField('secondary_color', e.target.value)} />
              <Input label="Accent Color" value={brandingKit.accent_color} onChange={(e) => updateBrandingField('accent_color', e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Logo URL" value={brandingKit.logo_url ?? ''} onChange={(e) => updateBrandingField('logo_url', e.target.value || null)} />
              <Select
                label="Branding Status"
                value={brandingKit.is_enabled ? 'enabled' : 'disabled'}
                onChange={(e) => updateBrandingField('is_enabled', e.target.value === 'enabled')}
                options={[
                  { value: 'enabled', label: 'Enabled' },
                  { value: 'disabled', label: 'Disabled' },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Header Text" value={brandingKit.header_text ?? ''} onChange={(e) => updateBrandingField('header_text', e.target.value || null)} />
              <Input label="Footer Text" value={brandingKit.footer_text ?? ''} onChange={(e) => updateBrandingField('footer_text', e.target.value || null)} />
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={handleSaveBranding} loading={savingBranding}>
                Save Branding
              </Button>
            </div>
          </div>
        )}

        <div className="arena-card p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Sponsorship Slots</h2>
            <p className="text-slate-400 text-xs mt-1">Configure sponsor placements and tracked visibility slots.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Sponsor Name"
              value={sponsorDraft.sponsor_name}
              onChange={(e) => setSponsorDraft((prev) => ({ ...prev, sponsor_name: e.target.value }))}
            />
            <Input
              label="Slot Name"
              value={sponsorDraft.slot_name}
              onChange={(e) => setSponsorDraft((prev) => ({ ...prev, slot_name: e.target.value }))}
            />
            <Select
              label="Placement"
              value={sponsorDraft.placement}
              onChange={(e) => setSponsorDraft((prev) => ({ ...prev, placement: e.target.value as SponsorDraftForm['placement'] }))}
              options={[
                { value: 'hero', label: 'Hero' },
                { value: 'sidebar', label: 'Sidebar' },
                { value: 'footer', label: 'Footer' },
                { value: 'bracket', label: 'Bracket' },
                { value: 'stream', label: 'Stream' },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Image URL"
              value={sponsorDraft.image_url}
              onChange={(e) => setSponsorDraft((prev) => ({ ...prev, image_url: e.target.value }))}
            />
            <Input
              label="Click URL"
              value={sponsorDraft.click_url}
              onChange={(e) => setSponsorDraft((prev) => ({ ...prev, click_url: e.target.value }))}
            />
            <Input
              label="Priority"
              type="number"
              min="1"
              value={sponsorDraft.priority}
              onChange={(e) => setSponsorDraft((prev) => ({ ...prev, priority: e.target.value }))}
            />
          </div>
          <div className="flex justify-end">
            <Button variant="secondary" onClick={handleCreateSponsorSlot} loading={savingSponsor}>
              Add Sponsor Slot
            </Button>
          </div>

          <div className="space-y-2">
            {sponsorSlots.length === 0 ? (
              <p className="text-sm text-slate-500">No sponsor slots configured.</p>
            ) : (
              sponsorSlots
                .slice()
                .sort((a, b) => a.priority - b.priority)
                .map((slot) => (
                  <div key={slot.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-arena-border bg-arena-surface/40 px-3 py-2">
                    <img src={slot.image_url} alt={slot.sponsor_name} className="h-8 w-8 rounded object-cover border border-arena-border/70" loading="lazy" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-white truncate">{slot.sponsor_name} • {slot.slot_name}</p>
                      <p className="text-2xs text-slate-500 capitalize">{slot.placement} • Priority {slot.priority} • {slot.impressions_count} impressions</p>
                    </div>
                    <Button size="xs" variant={slot.is_active ? 'secondary' : 'outline'} onClick={() => handleToggleSponsorSlot(slot)} loading={savingSponsor}>
                      {slot.is_active ? 'Active' : 'Inactive'}
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => handleDeleteSponsorSlot(slot)} loading={savingSponsor}>
                      Remove
                    </Button>
                  </div>
                ))
            )}
          </div>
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
