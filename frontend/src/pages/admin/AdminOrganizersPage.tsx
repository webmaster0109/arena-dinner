import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle, Clock, Plus } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { dashboardsApi, type AdminOrganizerOption, type AdminTenantRecord } from '../../lib/api';
import { formatCurrency } from '../../lib/utils';
import { useNotification } from '../../context/NotificationContext';

function slugifyTenantName(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function AdminOrganizersPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [tenants, setTenants] = useState<AdminTenantRecord[]>([]);
  const [organizers, setOrganizers] = useState<AdminOrganizerOption[]>([]);
  const [form, setForm] = useState({
    owner_id: '',
    name: '',
    slug: '',
    logo_url: '',
    banner_url: '',
    primary_color: '#f59e0b',
    description: '',
    is_verified: false,
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [tenantList, organizerList] = await Promise.all([
          dashboardsApi.adminTenants(),
          dashboardsApi.adminOrganizers(),
        ]);
        if (!active) return;
        setTenants(tenantList);
        setOrganizers(organizerList);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const updateForm = (key: keyof typeof form, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const slug = form.slug.trim() || slugifyTenantName(form.name);
    if (!form.owner_id || !form.name.trim() || !slug) {
      notify('warning', 'Invalid input', 'Owner, tenant name and valid slug are required.');
      return;
    }

    setCreating(true);
    try {
      const created = await dashboardsApi.createAdminTenant({
        owner_id: form.owner_id,
        name: form.name.trim(),
        slug,
        logo_url: form.logo_url.trim() || undefined,
        banner_url: form.banner_url.trim() || undefined,
        primary_color: form.primary_color.trim() || '#f59e0b',
        description: form.description.trim() || undefined,
        is_verified: form.is_verified,
      });
      setTenants((prev) => [created, ...prev]);
      setForm({
        owner_id: '',
        name: '',
        slug: '',
        logo_url: '',
        banner_url: '',
        primary_color: '#f59e0b',
        description: '',
        is_verified: false,
      });
      setShowForm(false);
      notify('success', 'Tenant created', `${created.name} is now active.`);
    } catch (error) {
      notify('warning', 'Creation failed', error instanceof Error ? error.message : 'Unable to create tenant.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Organizers</h1>
            <p className="text-slate-400 text-sm mt-1">Manage organizer tenants and ownership</p>
          </div>
          <Button
            variant={showForm ? 'secondary' : 'primary'}
            icon={<Plus size={16} />}
            onClick={() => setShowForm((prev) => !prev)}
          >
            {showForm ? 'Close Form' : 'Add Tenant'}
          </Button>
        </div>

        {showForm && (
          <Card>
            <CardHeader>
              <h2 className="font-display text-lg font-bold text-white">Create Organizer Tenant</h2>
            </CardHeader>
            <CardBody>
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Owner (Organizer)"
                    value={form.owner_id}
                    onChange={(event) => updateForm('owner_id', event.target.value)}
                    options={[
                      { value: '', label: 'Select organizer' },
                      ...organizers.map((organizer) => ({
                        value: organizer.id,
                        label: `${organizer.username} (${organizer.email})`,
                      })),
                    ]}
                  />
                  <Input
                    label="Tenant Name"
                    value={form.name}
                    onChange={(event) => updateForm('name', event.target.value)}
                    required
                  />
                  <Input
                    label="Slug"
                    value={form.slug}
                    onChange={(event) => updateForm('slug', event.target.value)}
                    hint="Leave empty to auto-generate."
                  />
                  <Input
                    label="Primary Color"
                    value={form.primary_color}
                    onChange={(event) => updateForm('primary_color', event.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <ImageUploadField
                    label="Logo"
                    value={form.logo_url}
                    onChange={(url) => updateForm('logo_url', url)}
                    folder="tenants/logos"
                    previewClassName="w-full max-w-xs h-24 object-contain rounded-xl border border-arena-border bg-arena-surface p-2"
                  />
                  <ImageUploadField
                    label="Banner"
                    value={form.banner_url}
                    onChange={(url) => updateForm('banner_url', url)}
                    folder="tenants/banners"
                    previewClassName="w-full h-32 object-cover rounded-xl border border-arena-border bg-arena-surface"
                  />
                </div>
                <Textarea
                  label="Description"
                  rows={3}
                  value={form.description}
                  onChange={(event) => updateForm('description', event.target.value)}
                />
                <label className="inline-flex items-center gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.is_verified}
                    onChange={(event) => updateForm('is_verified', event.target.checked)}
                    className="rounded border-arena-border bg-arena-surface"
                  />
                  Mark as verified
                </label>
                <div className="flex justify-end">
                  <Button type="submit" loading={creating}>Create Tenant</Button>
                </div>
              </form>
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Tenant Directory</h2>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <tbody>
                    <SkeletonTableRows rows={5} cols={5} />
                  </tbody>
                </table>
              </div>
            ) : tenants.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No organizer tenants found.</div>
            ) : (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Tenant</th>
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Owner</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Tournaments</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Revenue</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Verified</th>
                  </tr>
                </thead>
                  <tbody>
                  {tenants.map((tenant) => (
                    <tr key={tenant.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold text-white"
                            style={{ backgroundColor: tenant.primary_color || '#f59e0b' }}
                          >
                            {tenant.name[0]}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white">{tenant.name}</p>
                            <p className="text-2xs text-slate-600">@{tenant.slug}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <p className="text-sm text-slate-300">{tenant.owner_username || '—'}</p>
                        {tenant.owner_email ? <p className="text-2xs text-slate-600">{tenant.owner_email}</p> : null}
                      </td>
                      <td className="px-5 py-3 text-right text-sm text-slate-400">{tenant.tournaments}</td>
                      <td className="px-5 py-3 text-right text-sm font-bold text-white">{formatCurrency(tenant.revenue)}</td>
                      <td className="px-5 py-3 text-right">
                        {tenant.verified ? (
                          <CheckCircle size={16} className="text-success-400 ml-auto" />
                        ) : (
                          <Clock size={16} className="text-warning-400 ml-auto" />
                        )}
                      </td>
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
