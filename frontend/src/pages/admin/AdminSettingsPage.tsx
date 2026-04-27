import { useEffect, useMemo, useState } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { Skeleton } from '../../components/ui/Skeleton';
import { dashboardsApi } from '../../lib/api';
import { useNotification } from '../../context/NotificationContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';

export function AdminSettingsPage() {
  const { notify } = useNotification();
  const { refresh: refreshSiteSettings } = useSiteSettings();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [websiteName, setWebsiteName] = useState('');
  const [websiteLogo, setWebsiteLogo] = useState('');
  const [faviconIcon, setFaviconIcon] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [registrationsEnabled, setRegistrationsEnabled] = useState(true);
  const [tournamentsVisible, setTournamentsVisible] = useState(true);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstPercentage, setGstPercentage] = useState('18');
  const [kycEnabled, setKycEnabled] = useState(false);
  const [withdrawalAdminUpi, setWithdrawalAdminUpi] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const settings = await dashboardsApi.adminSettings();
        if (!active) return;
        setWebsiteName(settings.website_name ?? 'ArenaDinner');
        setWebsiteLogo(settings.website_logo ?? '');
        setFaviconIcon(settings.favicon_icon ?? '');
        setSupportEmail(settings.support_email ?? '');
        setMaintenanceMode(settings.maintenance_mode);
        setRegistrationsEnabled(settings.registrations_enabled);
        setTournamentsVisible(settings.tournaments_visible);
        setGstEnabled(settings.gst_enabled);
        setGstPercentage(String(settings.gst_percentage ?? 18));
        setKycEnabled(settings.kyc_enabled ?? false);
        setWithdrawalAdminUpi(settings.withdrawal_admin_upi ?? '');
        setUpdatedAt(settings.updated_at);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const canSave = useMemo(() => {
    const parsedGst = Number.parseFloat(gstPercentage);
    const gstIsValid = Number.isFinite(parsedGst) && parsedGst >= 0 && parsedGst <= 100;
    return websiteName.trim().length > 0 && gstIsValid;
  }, [websiteName, gstPercentage]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await dashboardsApi.updateAdminSettings({
        website_name: websiteName.trim(),
        website_logo: websiteLogo.trim() || null,
        favicon_icon: faviconIcon.trim() || null,
        support_email: supportEmail.trim() || null,
        maintenance_mode: maintenanceMode,
        registrations_enabled: registrationsEnabled,
        tournaments_visible: tournamentsVisible,
        gst_enabled: gstEnabled,
        gst_percentage: Number.parseFloat(gstPercentage) || 0,
        kyc_enabled: kycEnabled,
        withdrawal_admin_upi: withdrawalAdminUpi.trim() || null,
      });
      setUpdatedAt(updated.updated_at);
      await refreshSiteSettings();
      notify('success', 'Settings updated', 'Platform settings saved successfully.');
    } catch (error) {
      notify('warning', 'Save failed', error instanceof Error ? error.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="max-w-3xl space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Settings</h1>
          <p className="text-slate-400 text-sm mt-1">Configure platform-wide admin controls</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Platform Configuration</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            {loading ? (
              <div className="space-y-4" aria-busy="true">
                <Skeleton height={44} className="w-full" />
                <Skeleton height={96} width={320} className="max-w-full" />
                <Skeleton height={80} width={80} />
                <Skeleton height={44} className="w-full" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} height={46} className="w-full" />
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Skeleton height={46} className="w-full" />
                  <Skeleton height={44} className="w-full" />
                </div>
              </div>
            ) : (
              <>
                <Input
                  label="Website Name"
                  value={websiteName}
                  onChange={(event) => setWebsiteName(event.target.value)}
                />
                <ImageUploadField
                  label="Website Logo"
                  value={websiteLogo}
                  onChange={setWebsiteLogo}
                  folder="platform/branding"
                  previewClassName="w-full max-w-xs h-24 object-contain rounded-xl border border-arena-border bg-arena-surface p-2"
                />
                <ImageUploadField
                  label="Favicon"
                  value={faviconIcon}
                  onChange={setFaviconIcon}
                  folder="platform/branding"
                  previewClassName="w-20 h-20 object-contain rounded-xl border border-arena-border bg-arena-surface p-2"
                />
                <Input
                  label="Support Email"
                  type="email"
                  value={supportEmail}
                  onChange={(event) => setSupportEmail(event.target.value)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="arena-card p-3 flex items-center gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={maintenanceMode}
                      onChange={(event) => setMaintenanceMode(event.target.checked)}
                      className="rounded border-arena-border bg-arena-surface"
                    />
                    Maintenance Mode
                  </label>
                  <label className="arena-card p-3 flex items-center gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={registrationsEnabled}
                      onChange={(event) => setRegistrationsEnabled(event.target.checked)}
                      className="rounded border-arena-border bg-arena-surface"
                    />
                    Registrations Enabled
                  </label>
                  <label className="arena-card p-3 flex items-center gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={tournamentsVisible}
                      onChange={(event) => setTournamentsVisible(event.target.checked)}
                      className="rounded border-arena-border bg-arena-surface"
                    />
                    Tournaments Visible
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="arena-card p-3 flex items-center gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={gstEnabled}
                      onChange={(event) => setGstEnabled(event.target.checked)}
                      className="rounded border-arena-border bg-arena-surface"
                    />
                    Enable GST / Service Fee
                  </label>
                  <Input
                    label="GST Percentage"
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    value={gstPercentage}
                    onChange={(event) => setGstPercentage(event.target.value)}
                    placeholder="18"
                  />
                </div>

                <div className="rounded-xl border border-arena-border bg-arena-bg/40 p-4 space-y-3">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Withdrawal / KYC Settings</p>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={kycEnabled}
                      onChange={(event) => setKycEnabled(event.target.checked)}
                      className="rounded border-arena-border bg-arena-surface w-4 h-4"
                    />
                    <span className="text-sm text-slate-300">
                      Require full KYC (PAN + Aadhaar) before withdrawal
                    </span>
                  </label>
                  <p className="text-2xs text-slate-500 ml-7">
                    {kycEnabled
                      ? 'Players must complete PAN and Aadhaar verification before they can withdraw winnings.'
                      : 'Players verify their phone number via OTP and request withdrawal to the admin UPI below. Admin transfers manually.'}
                  </p>
                  {!kycEnabled && (
                    <Input
                      label="Admin UPI ID (shown to players when KYC is OFF)"
                      placeholder="adminname@bank"
                      value={withdrawalAdminUpi}
                      onChange={(event) => setWithdrawalAdminUpi(event.target.value)}
                      hint="Players will be shown this UPI ID to send their winning balance to. You transfer manually after reviewing the request."
                    />
                  )}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <p className="text-xs text-slate-500">
                    Last updated: {updatedAt ? new Date(updatedAt).toLocaleString() : '—'}
                  </p>
                  <Button icon={<Save size={16} />} onClick={handleSave} loading={saving} disabled={!canSave}>
                    Save Settings
                  </Button>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
