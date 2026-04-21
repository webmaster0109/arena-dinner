import { useEffect, useMemo, useState } from 'react';
import { Save, UserCircle2 } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { ApiError, authApi } from '../../lib/api';

export function PlayerProfilePage() {
  const { user, profile, refreshProfile } = useAuth();
  const { notify } = useNotification();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bgmiUid, setBgmiUid] = useState('');
  const [ffUid, setFfUid] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUsername(profile?.username ?? '');
    setDisplayName(profile?.display_name ?? '');
    setPhoneNumber(profile?.phone_number ?? '');
    setAvatarUrl(profile?.avatar_url ?? '');
    setBgmiUid(profile?.bgmi_uid ?? '');
    setFfUid(profile?.ff_uid ?? '');
  }, [profile]);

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
