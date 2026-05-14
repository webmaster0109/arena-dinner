import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RefreshCcw, Save, TicketPercent, Trash2, XCircle } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import {
  dashboardsApi,
  type AdminPromoCode,
  type AdminPromoCodePayload,
  type AdminPromoRedemption,
} from '../../lib/api';
import { formatCurrency } from '../../lib/utils';

type PromoFormState = Omit<AdminPromoCodePayload, 'is_active'> & {
  is_active: boolean;
};

const campaignOptions = [
  { value: 'entry_fee', label: 'Entry Fee' },
  { value: 'wallet_topup', label: 'Wallet Top-up' },
  { value: 'first_topup_bonus', label: 'First Top-up Bonus' },
  { value: 'referral_campaign', label: 'Referral Campaign' },
  { value: 'seasonal', label: 'Seasonal Promo' },
];

const discountOptions = [
  { value: 'percentage', label: 'Percentage' },
  { value: 'fixed', label: 'Fixed Amount' },
];

const activeOptions = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

const emptyForm: PromoFormState = {
  code: '',
  title: '',
  campaign_type: 'entry_fee',
  discount_type: 'percentage',
  discount_value: 10,
  max_discount_amount: 0,
  min_order_amount: 0,
  bonus_amount: 0,
  total_usage_limit: 0,
  per_user_limit: 1,
  starts_at: null,
  ends_at: null,
  is_active: true,
};

function formatDateTime(value: string | null) {
  if (!value) return 'Open';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Open' : date.toLocaleString('en-IN');
}

function formatDateTimeLocal(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function toApiDateTime(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function statusVariant(active: boolean): 'success' | 'danger' {
  return active ? 'success' : 'danger';
}

function buildPayload(form: PromoFormState): AdminPromoCodePayload {
  return {
    ...form,
    code: form.code.trim().toUpperCase(),
    title: form.title.trim(),
    discount_value: Number(form.discount_value) || 0,
    max_discount_amount: Number(form.max_discount_amount) || 0,
    min_order_amount: Number(form.min_order_amount) || 0,
    bonus_amount: Number(form.bonus_amount) || 0,
    total_usage_limit: Number(form.total_usage_limit) || 0,
    per_user_limit: Number(form.per_user_limit) || 0,
  };
}

function formatPromoLedgerAmount(redemption: AdminPromoRedemption, amount: number) {
  return formatCurrency(redemption.metadata?.promo_amount_unit === 'rupees' ? amount * 100 : amount);
}

export function AdminPromoCodesPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [promos, setPromos] = useState<AdminPromoCode[]>([]);
  const [redemptions, setRedemptions] = useState<AdminPromoRedemption[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PromoFormState>(emptyForm);
  const [filterCampaign, setFilterCampaign] = useState('all');

  const filteredPromos = useMemo(
    () => (filterCampaign === 'all' ? promos : promos.filter((promo) => promo.campaign_type === filterCampaign)),
    [filterCampaign, promos]
  );

  const loadPromos = useCallback(async (activeRef?: { active: boolean }) => {
    const [promoResponse, redemptionResponse] = await Promise.all([
      dashboardsApi.adminPromoCodes(),
      dashboardsApi.adminPromoRedemptions(),
    ]);
    if (!activeRef || activeRef.active) {
      setPromos(promoResponse);
      setRedemptions(redemptionResponse);
    }
  }, []);

  useEffect(() => {
    const activeRef = { active: true };
    const load = async () => {
      try {
        await loadPromos(activeRef);
      } catch (error) {
        notify('warning', 'Promo loading failed', error instanceof Error ? error.message : 'Unable to load promo codes.');
      } finally {
        if (activeRef.active) setLoading(false);
      }
    };
    load();
    return () => {
      activeRef.active = false;
    };
  }, [loadPromos, notify]);

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm);
  };

  const editPromo = (promo: AdminPromoCode) => {
    setEditingId(promo.id);
    setForm({
      code: promo.code,
      title: promo.title,
      campaign_type: promo.campaign_type,
      discount_type: promo.discount_type,
      discount_value: promo.discount_value,
      max_discount_amount: promo.max_discount_amount,
      min_order_amount: promo.min_order_amount,
      bonus_amount: promo.bonus_amount,
      total_usage_limit: promo.total_usage_limit,
      per_user_limit: promo.per_user_limit,
      starts_at: formatDateTimeLocal(promo.starts_at),
      ends_at: formatDateTimeLocal(promo.ends_at),
      is_active: promo.is_active,
    });
  };

  const handleSave = async () => {
    const payload = buildPayload({
      ...form,
      starts_at: toApiDateTime(String(form.starts_at ?? '')),
      ends_at: toApiDateTime(String(form.ends_at ?? '')),
    });
    if (!payload.code || !/^[A-Z0-9_-]{3,32}$/.test(payload.code)) {
      notify('warning', 'Invalid code', 'Use 3-32 uppercase letters, numbers, dashes, or underscores.');
      return;
    }
    if (!payload.title) {
      notify('warning', 'Missing title', 'Enter a campaign title.');
      return;
    }
    if (payload.discount_value <= 0 && payload.bonus_amount <= 0) {
      notify('warning', 'No benefit configured', 'Set a discount or wallet bonus amount.');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await dashboardsApi.updateAdminPromoCode(editingId, payload);
        notify('success', 'Promo updated', `${payload.code} is ready.`);
      } else {
        await dashboardsApi.createAdminPromoCode(payload);
        notify('success', 'Promo created', `${payload.code} is ready.`);
      }
      resetForm();
      await loadPromos();
    } catch (error) {
      notify('warning', 'Save failed', error instanceof Error ? error.message : 'Unable to save promo code.');
    } finally {
      setSaving(false);
    }
  };

  const togglePromo = async (promo: AdminPromoCode) => {
    setActionId(promo.id);
    try {
      await dashboardsApi.updateAdminPromoCode(promo.id, { is_active: !promo.is_active });
      await loadPromos();
    } catch (error) {
      notify('warning', 'Update failed', error instanceof Error ? error.message : 'Unable to update promo status.');
    } finally {
      setActionId(null);
    }
  };

  const deletePromo = async (promo: AdminPromoCode) => {
    setActionId(promo.id);
    try {
      await dashboardsApi.deleteAdminPromoCode(promo.id);
      notify('success', 'Promo removed', `${promo.code} has been removed or deactivated.`);
      if (editingId === promo.id) resetForm();
      await loadPromos();
    } catch (error) {
      notify('warning', 'Delete failed', error instanceof Error ? error.message : 'Unable to remove promo code.');
    } finally {
      setActionId(null);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Promo Codes</h1>
            <p className="text-slate-400 text-sm mt-1">Entry discounts, wallet top-up bonuses, referral campaigns, and seasonal offers</p>
          </div>
          <Button type="button" variant="secondary" icon={<RefreshCcw size={15} />} onClick={() => loadPromos()}>
            Refresh
          </Button>
        </div>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">{editingId ? 'Edit Promo' : 'Create Promo'}</h2>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Input
                label="Code"
                value={form.code}
                onChange={(event) => setForm((prev) => ({ ...prev, code: event.target.value.toUpperCase() }))}
                placeholder="SEASON25"
                icon={<TicketPercent size={16} />}
              />
              <Input
                label="Title"
                value={form.title}
                onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
                placeholder="Season launch offer"
              />
              <Select
                label="Campaign"
                value={form.campaign_type}
                onChange={(event) => setForm((prev) => ({ ...prev, campaign_type: event.target.value as PromoFormState['campaign_type'] }))}
                options={campaignOptions}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <Select
                label="Discount Type"
                value={form.discount_type}
                onChange={(event) => setForm((prev) => ({ ...prev, discount_type: event.target.value as PromoFormState['discount_type'] }))}
                options={discountOptions}
              />
              <Input
                label="Discount Value"
                type="number"
                min={0}
                value={form.discount_value}
                onChange={(event) => setForm((prev) => ({ ...prev, discount_value: Number(event.target.value) }))}
                hint={form.discount_type === 'percentage' ? 'Percent off' : 'Rupees off'}
              />
              <Input
                label="Max Discount (₹)"
                type="number"
                min={0}
                value={form.max_discount_amount}
                onChange={(event) => setForm((prev) => ({ ...prev, max_discount_amount: Number(event.target.value) }))}
              />
              <Input
                label="Wallet Bonus (₹)"
                type="number"
                min={0}
                value={form.bonus_amount}
                onChange={(event) => setForm((prev) => ({ ...prev, bonus_amount: Number(event.target.value) }))}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <Input
                label="Minimum Order (₹)"
                type="number"
                min={0}
                value={form.min_order_amount}
                onChange={(event) => setForm((prev) => ({ ...prev, min_order_amount: Number(event.target.value) }))}
              />
              <Input
                label="Total Uses"
                type="number"
                min={0}
                value={form.total_usage_limit}
                onChange={(event) => setForm((prev) => ({ ...prev, total_usage_limit: Number(event.target.value) }))}
                hint="0 means unlimited"
              />
              <Input
                label="Per User Uses"
                type="number"
                min={0}
                value={form.per_user_limit}
                onChange={(event) => setForm((prev) => ({ ...prev, per_user_limit: Number(event.target.value) }))}
                hint="0 means unlimited"
              />
              <Select
                label="Status"
                value={String(form.is_active)}
                onChange={(event) => setForm((prev) => ({ ...prev, is_active: event.target.value === 'true' }))}
                options={activeOptions}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                label="Starts At"
                type="datetime-local"
                value={String(form.starts_at ?? '')}
                onChange={(event) => setForm((prev) => ({ ...prev, starts_at: event.target.value }))}
              />
              <Input
                label="Ends At"
                type="datetime-local"
                value={String(form.ends_at ?? '')}
                onChange={(event) => setForm((prev) => ({ ...prev, ends_at: event.target.value }))}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" icon={<Save size={15} />} loading={saving} onClick={handleSave}>
                {editingId ? 'Update Promo' : 'Create Promo'}
              </Button>
              {editingId && (
                <Button type="button" variant="ghost" onClick={resetForm}>
                  Cancel Edit
                </Button>
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="font-display text-lg font-bold text-white">Active Campaigns</h2>
              <div className="w-full sm:w-56">
                <Select
                  label="Campaign Filter"
                  value={filterCampaign}
                  onChange={(event) => setFilterCampaign(event.target.value)}
                  options={[{ value: 'all', label: 'All Campaigns' }, ...campaignOptions]}
                />
              </div>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full min-w-[920px]">
                  <tbody>
                    <SkeletonTableRows rows={6} cols={8} />
                  </tbody>
                </table>
              </div>
            ) : filteredPromos.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No promo codes found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px]">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Promo</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Campaign</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Benefit</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Limits</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Window</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Used</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPromos.map((promo) => (
                      <tr key={promo.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => editPromo(promo)}
                            className="text-left"
                          >
                            <p className="font-mono text-sm font-bold text-gold-300">{promo.code}</p>
                            <p className="text-2xs text-slate-500 mt-0.5">{promo.title}</p>
                          </button>
                        </td>
                        <td className="px-5 py-3 text-sm text-slate-300 capitalize">{promo.campaign_type.replace(/_/g, ' ')}</td>
                        <td className="px-5 py-3 text-right text-sm text-slate-300">
                          <p>
                            {promo.discount_type === 'percentage'
                              ? `${promo.discount_value}%`
                              : formatCurrency(promo.discount_value * 100)}
                          </p>
                          {promo.bonus_amount > 0 && <p className="text-2xs text-success-400">Bonus {formatCurrency(promo.bonus_amount * 100)}</p>}
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-400">
                          <p>Total {promo.total_usage_limit || '∞'}</p>
                          <p className="text-2xs text-slate-500">User {promo.per_user_limit || '∞'}</p>
                        </td>
                        <td className="px-5 py-3 text-right text-2xs text-slate-500">
                          <p>{formatDateTime(promo.starts_at)}</p>
                          <p>{formatDateTime(promo.ends_at)}</p>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Badge variant={statusVariant(promo.is_active)}>{promo.is_active ? 'Active' : 'Inactive'}</Badge>
                        </td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-white">{promo.redemption_count}</td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex gap-2">
                            <Button
                              type="button"
                              size="xs"
                              variant="secondary"
                              icon={promo.is_active ? <XCircle size={12} /> : <CheckCircle2 size={12} />}
                              loading={actionId === promo.id}
                              onClick={() => togglePromo(promo)}
                            >
                              {promo.is_active ? 'Disable' : 'Enable'}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="danger"
                              icon={<Trash2 size={12} />}
                              loading={actionId === promo.id}
                              onClick={() => deletePromo(promo)}
                            >
                              Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Recent Redemptions</h2>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full min-w-[760px]">
                  <tbody>
                    <SkeletonTableRows rows={5} cols={6} />
                  </tbody>
                </table>
              </div>
            ) : redemptions.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No promo redemptions yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px]">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Code</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Player</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Discount</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Bonus</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Redeemed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {redemptions.map((redemption) => (
                      <tr key={redemption.id} className="border-b border-arena-border/50 last:border-0">
                        <td className="px-5 py-3">
                          <p className="font-mono text-sm font-bold text-gold-300">{redemption.code}</p>
                          <p className="text-2xs text-slate-500 capitalize">{redemption.campaign_type.replace(/_/g, ' ')}</p>
                        </td>
                        <td className="px-5 py-3">
                          <p className="text-sm text-white">{redemption.username}</p>
                          <p className="text-2xs text-slate-500">{redemption.user_email}</p>
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-success-400">{formatPromoLedgerAmount(redemption, redemption.discount_amount)}</td>
                        <td className="px-5 py-3 text-right text-sm text-cyan-300">{formatPromoLedgerAmount(redemption, redemption.bonus_amount)}</td>
                        <td className="px-5 py-3 text-right text-sm capitalize text-slate-300">{redemption.transaction_status ?? '—'}</td>
                        <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(redemption.redeemed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
