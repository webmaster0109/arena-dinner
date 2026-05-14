import { Fragment, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, ChevronRight, ChevronLeft, Trophy, Settings, IndianRupee, Shield, Eye } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { dashboardsApi, tournamentsApi, type TournamentTemplate, type TournamentTemplatePreset } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';

const STEPS = [
  { id: 1, label: 'Basics', icon: <Trophy size={16} /> },
  { id: 2, label: 'Format', icon: <Settings size={16} /> },
  { id: 3, label: 'Prizing', icon: <IndianRupee size={16} /> },
  { id: 4, label: 'Rules', icon: <Shield size={16} /> },
  { id: 5, label: 'Review', icon: <Eye size={16} /> },
];

const GAME_MATCH_PLAN: Record<'bgmi' | 'freefire' | 'cod_mobile', string[]> = {
  bgmi: ['Erangel', 'Miramar', 'Rondo'],
  freefire: ['Bermuda', 'Purgatory', 'Kalahari', 'Alpine', 'Nexterra', 'Solara'],
  cod_mobile: ['Isolated', 'Blackout', 'Alcatraz'],
};

interface FormData {
  tenant_id: string;
  title: string;
  game: 'bgmi' | 'freefire' | 'cod_mobile';
  description: string;
  banner_url: string;
  team_size: 'solo' | 'duo' | 'squad';
  total_slots: string;
  approval_mode: 'auto' | 'manual';
  entry_fee: string;
  prize_pool: string;
  prize_1st: string;
  prize_2nd: string;
  prize_3rd: string;
  mvp_prize: string;
  rules: string;
  registration_deadline: string;
  start_date: string;
}

const INITIAL: FormData = {
  tenant_id: '',
  title: '',
  game: 'bgmi',
  description: '',
  banner_url: '',
  team_size: 'squad',
  total_slots: '32',
  approval_mode: 'auto',
  entry_fee: '0',
  prize_pool: '0',
  prize_1st: '0',
  prize_2nd: '0',
  prize_3rd: '0',
  mvp_prize: '0',
  rules: '',
  registration_deadline: '',
  start_date: '',
};

function paiseToRupeeString(value: number | null | undefined): string {
  return String(((value ?? 0) / 100).toFixed(2));
}

function applyTemplateToForm(
  previous: FormData,
  template: Pick<TournamentTemplate, 'game' | 'team_size' | 'total_slots' | 'approval_mode' | 'entry_fee' | 'prize_pool' | 'mvp_prize' | 'rules' | 'description' | 'prize_distribution'>,
): FormData {
  const split = template.prize_distribution ?? {};
  return {
    ...previous,
    game: template.game,
    team_size: template.team_size,
    total_slots: String(template.total_slots),
    approval_mode: template.approval_mode,
    entry_fee: paiseToRupeeString(template.entry_fee),
    prize_pool: paiseToRupeeString(template.prize_pool),
    prize_1st: paiseToRupeeString(split['1']),
    prize_2nd: paiseToRupeeString(split['2']),
    prize_3rd: paiseToRupeeString(split['3']),
    mvp_prize: paiseToRupeeString(template.mvp_prize),
    rules: template.rules ?? previous.rules,
    description: template.description ?? previous.description,
  };
}

function applyPresetToForm(previous: FormData, preset: TournamentTemplatePreset): FormData {
  const split = preset.prize_distribution;
  return {
    ...previous,
    game: preset.game,
    team_size: preset.team_size,
    total_slots: String(preset.total_slots),
    approval_mode: preset.approval_mode,
    entry_fee: paiseToRupeeString(preset.entry_fee),
    prize_pool: paiseToRupeeString(preset.prize_pool),
    prize_1st: paiseToRupeeString(split['1']),
    prize_2nd: paiseToRupeeString(split['2']),
    prize_3rd: paiseToRupeeString(split['3']),
    mvp_prize: paiseToRupeeString(preset.mvp_prize),
  };
}

export function CreateTournamentPage() {
  const { user } = useAuth();
  const { notify } = useNotification();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(INITIAL);
  const [saving, setSaving] = useState(false);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [tenantOptions, setTenantOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [templateOptions, setTemplateOptions] = useState<TournamentTemplate[]>([]);
  const [presetOptions, setPresetOptions] = useState<TournamentTemplatePreset[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedPresetKey, setSelectedPresetKey] = useState<TournamentTemplatePreset['preset_key'] | ''>('');
  const selectedGameMaps = GAME_MATCH_PLAN[form.game];

  const update = (key: keyof FormData, val: string) => setForm((f) => ({ ...f, [key]: val }));

  useEffect(() => {
    let active = true;
    const loadTenants = async () => {
      try {
        const [tenants, presets] = await Promise.all([
          dashboardsApi.organizerTenants(),
          tournamentsApi.templatePresets(),
        ]);
        if (!active) return;
        const options = tenants.map((tenant) => ({
          value: tenant.id,
          label: tenant.name,
        }));
        setTenantOptions(options);
        setPresetOptions(presets);
        setForm((prev) => ({
          ...prev,
          tenant_id: prev.tenant_id || options[0]?.value || '',
        }));
      } catch {
        if (!active) return;
        setTenantOptions([]);
      }
    };

    loadTenants();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!form.tenant_id) {
      setTemplateOptions([]);
      setSelectedTemplateId('');
      return;
    }
    let active = true;
    setLoadingTemplates(true);
    tournamentsApi
      .listTemplates({ tenant_id: form.tenant_id })
      .then((templates) => {
        if (!active) return;
        setTemplateOptions(templates);
      })
      .catch(() => {
        if (!active) return;
        setTemplateOptions([]);
      })
      .finally(() => {
        if (active) setLoadingTemplates(false);
      });
    return () => {
      active = false;
    };
  }, [form.tenant_id]);

  const handleApplyTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) return;
    const template = templateOptions.find((item) => item.id === templateId);
    if (!template) return;
    setForm((prev) => applyTemplateToForm(prev, template));
    notify('success', 'Template applied', `${template.name} values loaded.`);
  };

  const handleCreateFromPreset = async () => {
    if (!selectedPresetKey) {
      notify('warning', 'Select preset', 'Choose a preset before applying.');
      return;
    }
    if (!form.tenant_id) {
      notify('warning', 'Tenant required', 'Select tenant before creating preset template.');
      return;
    }
    try {
      const created = await tournamentsApi.createTemplateFromPreset({
        preset_key: selectedPresetKey,
        tenant_id: form.tenant_id,
      });
      const preset = presetOptions.find((item) => item.preset_key === selectedPresetKey);
      if (preset) {
        setForm((prev) => applyPresetToForm(prev, preset));
      }
      setTemplateOptions((prev) => [created, ...prev]);
      setSelectedTemplateId(created.id);
      notify('success', 'Preset template created', created.name);
    } catch (error) {
      notify('warning', 'Preset failed', error instanceof Error ? error.message : 'Could not create preset template.');
    }
  };

  const handlePublish = async (asDraft = false) => {
    if (!user) return;
    if (!form.tenant_id) {
      notify('warning', 'Tenant required', 'Create/select an organizer tenant before creating tournaments.');
      return;
    }
    setSaving(true);
    const tournamentStatus: 'draft' | 'open' = asDraft ? 'draft' : 'open';
    const tournamentInsert = {
      tenant_id: form.tenant_id,
      title: form.title,
      description: form.description,
      banner_url: form.banner_url || null,
      game: form.game,
      status: tournamentStatus,
      team_size: form.team_size,
      total_slots: parseInt(form.total_slots),
      entry_fee: Math.round(parseFloat(form.entry_fee || '0') * 100),
      prize_pool: Math.round(parseFloat(form.prize_pool || '0') * 100),
      prize_distribution: {
        '1': Math.round(parseFloat(form.prize_1st || '0') * 100),
        '2': Math.round(parseFloat(form.prize_2nd || '0') * 100),
        '3': Math.round(parseFloat(form.prize_3rd || '0') * 100),
      },
      mvp_prize: Math.round(parseFloat(form.mvp_prize || '0') * 100),
      rules: form.rules,
      registration_deadline: form.registration_deadline || null,
      start_date: form.start_date || null,
      approval_mode: form.approval_mode,
      template_id: selectedTemplateId || undefined,
    };

    try {
      await tournamentsApi.create(tournamentInsert);
      notify('success', asDraft ? 'Draft saved!' : 'Tournament published!', form.title);
      navigate('/org/tournaments');
    } catch (error) {
      notify('warning', 'Error', error instanceof Error ? error.message : 'Failed to create tournament.');
    }
    setSaving(false);
  };

  return (
    <PageShell variant="dashboard">
      <div className="max-w-2xl mx-auto">
        <div className="mb-8">
          <h1 className="font-display text-3xl font-bold text-white mb-1">Create Tournament</h1>
          <p className="text-slate-400 text-sm">Set up your tournament in 5 simple steps</p>
        </div>

        <div className="flex items-center gap-0 mb-8 overflow-x-auto">
          {STEPS.map((s, i) => (
            <Fragment key={s.id}>
              <button
                onClick={() => step > s.id && setStep(s.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors flex-shrink-0
                  ${step === s.id ? 'bg-gold-500/15 text-gold-400' : step > s.id ? 'text-success-400 cursor-pointer' : 'text-slate-500 cursor-default'}
                `}
              >
                {step > s.id ? <CheckCircle size={16} /> : s.icon}
                {s.label}
              </button>
              {i < STEPS.length - 1 && (
                <ChevronRight size={14} className={`text-arena-border flex-shrink-0 ${step > s.id ? 'text-success-500/30' : ''}`} />
              )}
            </Fragment>
          ))}
        </div>

        <div className="arena-card p-6 space-y-5">
          {step === 1 && (
            <>
              <h2 className="font-display text-xl font-bold text-white">Tournament Basics</h2>
              <Input
                label="Tournament Title"
                placeholder="e.g. BGMI Pro League Season 5"
                value={form.title}
                onChange={(e) => update('title', e.target.value)}
                required
              />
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
                hint={tenantOptions.length === 0 ? 'Ask admin to create a tenant for your organizer account.' : undefined}
              />
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
                <Select
                  label="Reusable Template"
                  value={selectedTemplateId}
                  onChange={(e) => handleApplyTemplate(e.target.value)}
                  options={[
                    { value: '', label: loadingTemplates ? 'Loading templates...' : 'No template (manual setup)' },
                    ...templateOptions.map((template) => ({
                      value: template.id,
                      label: `${template.name} • ${template.game.toUpperCase()}`,
                    })),
                  ]}
                />
                <div className="flex items-end gap-2">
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
              </div>
              <Select
                label="Game"
                value={form.game}
                onChange={(e) => update('game', e.target.value)}
                options={[
                  { value: 'bgmi', label: 'BGMI (Battlegrounds Mobile India)' },
                  { value: 'freefire', label: 'Free Fire' },
                  { value: 'cod_mobile', label: 'COD Mobile' },
                ]}
              />
              <ImageUploadField
                label="Banner Image"
                value={form.banner_url}
                onChange={(url) => update('banner_url', url)}
                folder="tournaments/banners"
                hint="Use a 16:9 landscape image for best results."
                previewClassName="w-full h-40 object-cover rounded-xl border border-arena-border bg-arena-surface"
              />
              <Textarea
                label="Description"
                placeholder="Describe your tournament..."
                value={form.description}
                onChange={(e) => update('description', e.target.value)}
                rows={4}
              />
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="font-display text-xl font-bold text-white">Format & Slots</h2>
              <div className="grid grid-cols-2 gap-4">
                <Select
                  label="Team Format"
                  value={form.team_size}
                  onChange={(e) => update('team_size', e.target.value)}
                  options={[
                    { value: 'solo', label: 'Solo (1 player)' },
                    { value: 'duo', label: 'Duo (2 players)' },
                    { value: 'squad', label: 'Squad (4 players)' },
                  ]}
                />
                <Select
                  label="Total Slots"
                  value={form.total_slots}
                  onChange={(e) => update('total_slots', e.target.value)}
                  options={[
                    { value: '16', label: '16 Teams' },
                    { value: '32', label: '32 Teams' },
                    { value: '64', label: '64 Teams' },
                    { value: '128', label: '128 Teams' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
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
                label="Team Approval Mode"
                value={form.approval_mode}
                onChange={(e) => update('approval_mode', e.target.value)}
                options={[
                  { value: 'auto', label: 'Auto — Approve all registrations instantly' },
                  { value: 'manual', label: 'Manual — Review and approve each team' },
                ]}
              />

              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 space-y-2">
                <p className="text-cyan-300 text-xs uppercase tracking-[0.16em] font-semibold">Auto Match Plan</p>
                <p className="text-sm text-white">
                  {form.game === 'bgmi'
                    ? 'BGMI tournaments auto-generate 3 matches.'
                    : form.game === 'freefire'
                      ? 'Free Fire tournaments auto-generate 6 matches.'
                      : 'COD Mobile tournaments auto-generate 3 matches.'}
                </p>
                <p className="text-xs text-slate-400">Map rotation (round-robin):</p>
                <div className="flex flex-wrap gap-2">
                  {selectedGameMaps.map((mapName, index) => (
                    <span key={mapName} className="inline-flex items-center rounded-md border border-arena-border bg-arena-surface px-2.5 py-1 text-2xs text-slate-200">
                      Match {index + 1}: {mapName}
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="font-display text-xl font-bold text-white">Entry Fee & Prizes</h2>
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label="Entry Fee (₹)"
                  type="number"
                  min="0"
                  placeholder="0 for free"
                  value={form.entry_fee}
                  onChange={(e) => update('entry_fee', e.target.value)}
                  hint="Set to 0 for free entry"
                />
                <Input
                  label="Total Prize Pool (₹)"
                  type="number"
                  min="0"
                  placeholder="100000"
                  value={form.prize_pool}
                  onChange={(e) => update('prize_pool', e.target.value)}
                />
              </div>
              <div className="border-t border-arena-border pt-4">
                <p className="arena-label mb-3">Prize Distribution</p>
                <div className="space-y-3">
                  {[
                    { key: 'prize_1st' as const, label: '1st Place 🥇' },
                    { key: 'prize_2nd' as const, label: '2nd Place 🥈' },
                    { key: 'prize_3rd' as const, label: '3rd Place 🥉' },
                  ].map(({ key, label }) => (
                    <div key={key} className="flex items-center gap-4">
                      <span className="text-sm font-semibold text-slate-300 w-28">{label}</span>
                      <Input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={form[key]}
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </div>
              <Input
                label="MVP Prize (₹)"
                type="number"
                min="0"
                placeholder="0"
                value={form.mvp_prize}
                onChange={(e) => update('mvp_prize', e.target.value)}
                hint="Most Valuable Player reward. Set to 0 to disable."
              />
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="font-display text-xl font-bold text-white">Rules & Guidelines</h2>
              <Textarea
                label="Tournament Rules"
                placeholder="1. No hacking or use of mods
2. No teaming with other squads
3. Custom room password will be shared 30 mins before match
4. Organizer decisions are final..."
                value={form.rules}
                onChange={(e) => update('rules', e.target.value)}
                rows={10}
              />
              <p className="text-xs text-slate-500">
                Be clear and specific. Players will see these rules before registering.
              </p>
            </>
          )}

          {step === 5 && (
            <>
              <h2 className="font-display text-xl font-bold text-white">Review & Publish</h2>
              <div className="space-y-4">
                {[
                  {
                    section: 'Basics',
                    items: [
                      { label: 'Title', value: form.title || 'Not set' },
                      {
                        label: 'Game',
                        value:
                          form.game === 'bgmi'
                            ? 'BGMI'
                            : form.game === 'freefire'
                              ? 'Free Fire'
                              : 'COD Mobile',
                      },
                    ],
                  },
                  {
                    section: 'Format',
                    items: [
                      { label: 'Team Size', value: form.team_size },
                      { label: 'Total Slots', value: form.total_slots },
                      { label: 'Approval', value: form.approval_mode },
                    ],
                  },
                  {
                    section: 'Prizing',
                    items: [
                      { label: 'Entry Fee', value: form.entry_fee === '0' ? 'FREE' : `₹${parseInt(form.entry_fee).toLocaleString()}` },
                      { label: 'Prize Pool', value: `₹${parseInt(form.prize_pool || '0').toLocaleString()}` },
                      { label: '1st Place', value: `₹${parseInt(form.prize_1st || '0').toLocaleString()}` },
                      { label: 'MVP Prize', value: form.mvp_prize === '0' ? 'None' : `₹${form.mvp_prize}` },
                    ],
                  },
                ].map((section) => (
                  <div key={section.section} className="bg-arena-surface rounded-xl p-4 border border-arena-border">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">{section.section}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {section.items.map((item) => (
                        <div key={item.label}>
                          <p className="text-2xs text-slate-600">{item.label}</p>
                          <p className="text-sm font-semibold text-white">{item.value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between mt-6">
          <Button
            variant="secondary"
            icon={<ChevronLeft size={16} />}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1}
          >
            Previous
          </Button>

          {step < 5 ? (
            <Button
              icon={<ChevronRight size={16} />}
              iconPosition="right"
              onClick={() => setStep((s) => Math.min(5, s + 1))}
              disabled={step === 1 && !form.title}
            >
              Continue
            </Button>
          ) : (
            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => handlePublish(true)} loading={saving}>
                Save as Draft
              </Button>
              <Button onClick={() => handlePublish(false)} loading={saving}>
                Publish Tournament
              </Button>
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
