import { useEffect, useMemo, useState } from 'react';
import { Building2, Save } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { dashboardsApi, type OrganizerTenantRecord } from '../../lib/api';
import { useNotification } from '../../context/NotificationContext';

export function OrgSettingsPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [tenants, setTenants] = useState<OrganizerTenantRecord[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState('');

  const [orgName, setOrgName] = useState('');
  const [slug, setSlug] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [description, setDescription] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#f59e0b');
  const [saving, setSaving] = useState(false);

  const hydrateTenantForm = (tenant: OrganizerTenantRecord | null) => {
    setOrgName(tenant?.name ?? '');
    setSlug(tenant?.slug ?? '');
    setLogoUrl(tenant?.logo_url ?? '');
    setBannerUrl(tenant?.banner_url ?? '');
    setDescription(tenant?.description ?? '');
    setPrimaryColor(tenant?.primary_color ?? '#f59e0b');
  };

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const results = await dashboardsApi.organizerTenants();
        if (!active) return;
        setTenants(results);
        const initialTenant = results[0] ?? null;
        setSelectedTenantId(initialTenant?.id ?? '');
        hydrateTenantForm(initialTenant);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const isValid = useMemo(() => orgName.trim().length > 1, [orgName]);
  const tenantOptions = tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }));

  const handleTenantSelection = (tenantId: string) => {
    setSelectedTenantId(tenantId);
    const tenant = tenants.find((item) => item.id === tenantId) ?? null;
    hydrateTenantForm(tenant);
  };

  const handleSave = async () => {
    if (!selectedTenantId) {
      notify('warning', 'Tenant required', 'No organizer tenant is available to update.');
      return;
    }
    setSaving(true);
    try {
      const updatedTenant = await dashboardsApi.updateOrganizerTenant(selectedTenantId, {
        name: orgName.trim(),
        slug: slug.trim(),
        logo_url: logoUrl.trim(),
        banner_url: bannerUrl.trim(),
        description: description.trim(),
        primary_color: primaryColor.trim(),
      });
      setTenants((prev) => prev.map((tenant) => (tenant.id === updatedTenant.id ? updatedTenant : tenant)));
      hydrateTenantForm(updatedTenant);
      notify('success', 'Settings saved', 'Tenant profile updated successfully.');
    } catch (error) {
      notify('warning', 'Save failed', error instanceof Error ? error.message : 'Unable to update tenant settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Org Settings</h1>
          <p className="text-slate-400 text-sm mt-1">Manage your organizer profile information</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Building2 size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Organization Profile</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            <Select
              label="Organizer Tenant"
              value={selectedTenantId}
              onChange={(e) => handleTenantSelection(e.target.value)}
              options={
                tenantOptions.length > 0
                  ? tenantOptions
                  : [{ value: '', label: 'No tenant available' }]
              }
              disabled={loading || tenantOptions.length === 0}
            />
            <Input label="Organization Name" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
            <Input label="Tenant Slug" value={slug} onChange={(e) => setSlug(e.target.value)} />
            <Input label="Brand Color" type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
            <ImageUploadField
              label="Organization Logo"
              value={logoUrl}
              onChange={setLogoUrl}
              folder="tenants/logos"
              previewClassName="w-full max-w-xs h-24 object-contain rounded-xl border border-arena-border bg-arena-surface p-2"
            />
            <ImageUploadField
              label="Organization Banner"
              value={bannerUrl}
              onChange={setBannerUrl}
              folder="tenants/banners"
              previewClassName="w-full h-40 object-cover rounded-xl border border-arena-border bg-arena-surface"
            />
            <Textarea label="Description" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />

            <div className="pt-2 flex justify-end">
              <Button icon={<Save size={16} />} onClick={handleSave} disabled={!isValid || loading || !selectedTenantId} loading={saving}>
                Save Settings
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}
