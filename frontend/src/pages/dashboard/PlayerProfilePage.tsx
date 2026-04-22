import { useEffect, useMemo, useState } from 'react';
import { Save, ShieldCheck, Smartphone, UserCircle2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { ApiError, authApi, dashboardsApi } from '../../lib/api';

function normalizeIndianPhone(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits;
}

export function PlayerProfilePage() {
  const { user, profile, refreshProfile } = useAuth();
  const { notify } = useNotification();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bgmiUid, setBgmiUid] = useState('');
  const [ffUid, setFfUid] = useState('');
  const [saving, setSaving] = useState(false);
  const [phoneVerificationLoading, setPhoneVerificationLoading] = useState(false);
  const [phoneOtpSending, setPhoneOtpSending] = useState(false);
  const [phoneOtpVerifying, setPhoneOtpVerifying] = useState(false);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneSessionId, setPhoneSessionId] = useState<string | null>(null);
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);

  const nextAfterVerifyRaw = searchParams.get('next') || '';
  const nextAfterVerify = nextAfterVerifyRaw.startsWith('/') ? nextAfterVerifyRaw : '';
  const paymentPhoneMode = searchParams.get('payment_phone') || '';

  useEffect(() => {
    setUsername(profile?.username ?? '');
    setDisplayName(profile?.display_name ?? '');
    setPhoneNumber(profile?.phone_number ?? '');
    setAvatarUrl(profile?.avatar_url ?? '');
    setBgmiUid(profile?.bgmi_uid ?? '');
    setFfUid(profile?.ff_uid ?? '');
  }, [profile]);

  useEffect(() => {
    let active = true;
    const loadPhoneStatus = async () => {
      setPhoneVerificationLoading(true);
      try {
        const status = await dashboardsApi.phoneVerificationStatus();
        if (!active) return;
        setIsPhoneVerified(status.verified);
        setPhoneSessionId(status.session?.id ?? null);
      } catch {
        if (!active) return;
        setIsPhoneVerified(false);
        setPhoneSessionId(null);
      } finally {
        if (active) setPhoneVerificationLoading(false);
      }
    };
    loadPhoneStatus();
    return () => {
      active = false;
    };
  }, []);

  const hasChanges = useMemo(() => {
    return (
      username !== (profile?.username ?? '') ||
      displayName !== (profile?.display_name ?? '') ||
      phoneNumber !== (profile?.phone_number ?? '') ||
      avatarUrl !== (profile?.avatar_url ?? '') ||
      bgmiUid !== (profile?.bgmi_uid ?? '') ||
      ffUid !== (profile?.ff_uid ?? '')
    );
  }, [avatarUrl, bgmiUid, displayName, ffUid, phoneNumber, profile, username]);

  const handleSave = async () => {
    const normalizedUsername = username.trim();
    if (!normalizedUsername) {
      notify('warning', 'Username required', 'Please enter a username before saving.');
      return;
    }

    setSaving(true);
    try {
      await authApi.updateProfile({
        username: normalizedUsername,
        display_name: displayName.trim() || null,
        phone_number: phoneNumber.trim() || null,
        avatar_url: avatarUrl.trim() || null,
        bgmi_uid: bgmiUid.trim() || null,
        ff_uid: ffUid.trim() || null,
      });
      await refreshProfile();
      notify('success', 'Profile updated', 'Your profile details were saved successfully.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not update profile.';
      notify('warning', 'Update failed', message);
    } finally {
      setSaving(false);
    }
  };

  const handleSendPhoneOtp = async () => {
    const normalizedPhone = normalizeIndianPhone(phoneNumber.trim());
    if (!/^\d{10}$/.test(normalizedPhone)) {
      notify('warning', 'Invalid phone number', 'Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setPhoneOtpSending(true);
    try {
      const currentProfilePhone = normalizeIndianPhone((profile?.phone_number ?? '').trim());
      if (normalizedPhone !== currentProfilePhone) {
        await authApi.updateProfile({ phone_number: normalizedPhone || null });
        await refreshProfile();
      }

      const response = await dashboardsApi.phoneOTPRequest(normalizedPhone);
      setPhoneSessionId(response.session_id);
      setPhoneOtpCode('');
      setIsPhoneVerified(false);
      notify('success', 'OTP sent', `A verification code was sent to +91-XXXXXX${normalizedPhone.slice(-4)}.`);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not send OTP right now.';
      notify('warning', 'OTP send failed', message);
    } finally {
      setPhoneOtpSending(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    if (!phoneSessionId) {
      notify('warning', 'OTP session missing', 'Request OTP first.');
      return;
    }
    if (!/^\d{4,6}$/.test(phoneOtpCode.trim())) {
      notify('warning', 'Invalid OTP', 'Enter a valid OTP.');
      return;
    }

    setPhoneOtpVerifying(true);
    try {
      await dashboardsApi.phoneOTPVerify(phoneSessionId, phoneOtpCode.trim());
      setIsPhoneVerified(true);
      await refreshProfile();
      notify('success', 'Phone verified', 'Phone number verified successfully. Payments are now enabled.');
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Phone verification failed.';
      notify('warning', 'Verification failed', message);
    } finally {
      setPhoneOtpVerifying(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Profile</h1>
          <p className="text-slate-400 text-sm mt-1">Manage your account and game identifiers</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <UserCircle2 size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Account Details</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            <Input
              label="Email"
              value={user?.email ?? ''}
              disabled
              hint="Email address cannot be changed from this panel."
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Enter username"
              />
              <Input
                label="Display Name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Enter display name"
              />
            </div>
            <Input
              label="Phone Number"
              value={phoneNumber}
              onChange={(event) => setPhoneNumber(event.target.value)}
              placeholder="+91XXXXXXXXXX"
              hint="Used for support and account security alerts."
            />
            <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone size={16} className="text-cyan-400" />
                  <p className="text-sm font-semibold text-white">Phone Verification for Payments</p>
                </div>
                <span
                  className={`text-xs px-2 py-1 rounded border ${
                    isPhoneVerified
                      ? 'border-success-500/40 bg-success-500/10 text-success-300'
                      : 'border-warning-500/40 bg-warning-500/10 text-warning-300'
                  }`}
                >
                  {phoneVerificationLoading ? 'Checking...' : isPhoneVerified ? 'Verified' : 'Not Verified'}
                </span>
              </div>
              {(paymentPhoneMode === 'required' || paymentPhoneMode === 'verify') && (
                <p className="text-xs text-warning-300">
                  Complete phone verification to continue with payment.
                </p>
              )}
              <div className="flex flex-col md:flex-row gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleSendPhoneOtp}
                  loading={phoneOtpSending}
                  disabled={saving}
                >
                  Send OTP
                </Button>
                <Input
                  label="OTP"
                  value={phoneOtpCode}
                  onChange={(event) => setPhoneOtpCode(event.target.value)}
                  placeholder="Enter OTP"
                />
                <Button
                  type="button"
                  variant="primary"
                  icon={<ShieldCheck size={14} />}
                  onClick={handleVerifyPhoneOtp}
                  loading={phoneOtpVerifying}
                  disabled={!phoneSessionId}
                >
                  Verify
                </Button>
              </div>
              {isPhoneVerified && nextAfterVerify && (
                <div className="text-xs text-slate-300">
                  Verification completed. <Link to={nextAfterVerify} className="text-cyan-300 hover:text-cyan-200">Continue to payment flow</Link>.
                </div>
              )}
            </div>
            <ImageUploadField
              label="Avatar"
              value={avatarUrl}
              onChange={setAvatarUrl}
              folder="users/avatars"
              previewClassName="w-24 h-24 object-cover rounded-full border border-arena-border bg-arena-surface"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="BGMI UID"
                value={bgmiUid}
                onChange={(event) => setBgmiUid(event.target.value)}
                placeholder="Enter BGMI UID"
              />
              <Input
                label="Free Fire UID"
                value={ffUid}
                onChange={(event) => setFfUid(event.target.value)}
                placeholder="Enter Free Fire UID"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-slate-500">Role: <span className="text-slate-300 capitalize">{profile?.role ?? 'player'}</span></p>
              <Button icon={<Save size={16} />} onClick={handleSave} disabled={!hasChanges} loading={saving}>
                Save Changes
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
