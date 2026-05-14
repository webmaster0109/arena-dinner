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

interface SettingToggleProps {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function SettingToggle({ title, description, checked, onChange }: SettingToggleProps) {
  return (
    <label className="rounded-lg border border-arena-border/80 bg-arena-bg/50 px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-100 leading-5">{title}</p>
        <p className="text-xs text-slate-500 mt-0.5 leading-4">{description}</p>
      </div>
      <span className="relative inline-flex h-5 w-10 shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="peer sr-only"
        />
        <span className="absolute inset-0 rounded-full bg-slate-700/80 transition-colors peer-checked:bg-cyan-500/65" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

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
  const [facebookAuthEnabled, setFacebookAuthEnabled] = useState(false);
  const [discordAuthEnabled, setDiscordAuthEnabled] = useState(false);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstPercentage, setGstPercentage] = useState('18');
  const [kycEnabled, setKycEnabled] = useState(false);
  const [withdrawalAdminUpi, setWithdrawalAdminUpi] = useState('');
  const [withdrawalOtpVerificationEnabled, setWithdrawalOtpVerificationEnabled] = useState(false);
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
        setFacebookAuthEnabled(settings.facebook_auth_enabled ?? false);
        setDiscordAuthEnabled(settings.discord_auth_enabled ?? false);
        setGstEnabled(settings.gst_enabled);
        setGstPercentage(String(settings.gst_percentage ?? 18));
        setKycEnabled(settings.kyc_enabled ?? false);
        setWithdrawalAdminUpi(settings.withdrawal_admin_upi ?? '');
        setWithdrawalOtpVerificationEnabled(settings.withdrawal_otp_verification_enabled ?? false);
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
        facebook_auth_enabled: facebookAuthEnabled,
        discord_auth_enabled: discordAuthEnabled,
        gst_enabled: gstEnabled,
        gst_percentage: Number.parseFloat(gstPercentage) || 0,
        kyc_enabled: kycEnabled,
        withdrawal_admin_upi: withdrawalAdminUpi.trim() || null,
        withdrawal_otp_verification_enabled: withdrawalOtpVerificationEnabled,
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} height={72} className="w-full" />
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Skeleton height={132} className="w-full" />
                  <Skeleton height={132} className="w-full" />
                </div>
              </div>
            ) : (
              <>
                <Input
                  label="Website Name"
                  value={websiteName}
                  onChange={(event) => setWebsiteName(event.target.value)}
                />
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Brand Assets</p>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <ImageUploadField
                      label="Website Logo"
                      value={websiteLogo}
                      onChange={setWebsiteLogo}
                      folder="platform/branding"
                      compact
                      compactStackActions
                      previewClassName="w-full max-w-[240px] h-20 object-contain rounded-lg border border-arena-border bg-arena-surface p-2"
                    />
                    <ImageUploadField
                      label="Favicon"
                      value={faviconIcon}
                      onChange={setFaviconIcon}
                      folder="platform/branding"
                      compact
                      previewClassName="w-16 h-16 object-contain rounded-lg border border-arena-border bg-arena-surface p-2"
                    />
                  </div>
                </div>
                <Input
                  label="Support Email"
                  type="email"
                  value={supportEmail}
                  onChange={(event) => setSupportEmail(event.target.value)}
                />

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Feature Toggles</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SettingToggle
                      title="Maintenance Mode"
                      description="Temporarily hide gameplay and freeze user operations."
                      checked={maintenanceMode}
                      onChange={setMaintenanceMode}
                    />
                    <SettingToggle
                      title="Registrations"
                      description="Allow players and organizers to create new accounts."
                      checked={registrationsEnabled}
                      onChange={setRegistrationsEnabled}
                    />
                    <SettingToggle
                      title="Tournaments Visible"
                      description="Show tournaments and discovery pages to public users."
                      checked={tournamentsVisible}
                      onChange={setTournamentsVisible}
                    />
                    <SettingToggle
                      title="Facebook Login"
                      description="Expose Facebook auth on player login and registration."
                      checked={facebookAuthEnabled}
                      onChange={setFacebookAuthEnabled}
                    />
                    <SettingToggle
                      title="Discord Login"
                      description="Expose Discord auth on player login and registration."
                      checked={discordAuthEnabled}
                      onChange={setDiscordAuthEnabled}
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-arena-border/80 bg-arena-bg/40 p-4 space-y-4">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">GST / Service Fee</p>
                  <SettingToggle
                    title="Enable GST"
                    description="Apply platform-level GST/service fee on eligible payments."
                    checked={gstEnabled}
                    onChange={setGstEnabled}
                  />
                  <Input
                    label="GST Percentage"
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    value={gstPercentage}
                    onChange={(event) => setGstPercentage(event.target.value)}
                    placeholder="18"
                    disabled={!gstEnabled}
                    hint={!gstEnabled ? 'Enable GST to apply this percentage in billing flows.' : undefined}
                  />
                </div>

                <div className="rounded-xl border border-arena-border/80 bg-arena-bg/40 p-4 space-y-4">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Withdrawal / KYC Settings</p>
                  <SettingToggle
                    title="Require Full KYC"
                    description="Require PAN + Aadhaar verification before withdrawals."
                    checked={kycEnabled}
                    onChange={setKycEnabled}
                  />
                  <p className="text-xs text-slate-500">
                    {kycEnabled
                      ? 'Players must complete PAN and Aadhaar verification before they can withdraw winnings.'
                      : withdrawalOtpVerificationEnabled
                        ? 'Players verify their phone number via OTP and request withdrawal to the admin UPI below. Admin transfers manually.'
                        : 'Players can request withdrawal directly to the admin UPI flow without OTP verification.'}
                  </p>
                  {!kycEnabled && (
                    <SettingToggle
                      title="Require Withdrawal OTP"
                      description="When enabled, players must verify phone OTP before withdrawal."
                      checked={withdrawalOtpVerificationEnabled}
                      onChange={setWithdrawalOtpVerificationEnabled}
                    />
                  )}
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
