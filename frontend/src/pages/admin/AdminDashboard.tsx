import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, Trophy, Building2, DollarSign,
  ShieldCheck, BarChart3, Eye, CheckCircle, Clock, Plus
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardHeader, CardBody } from '../../components/ui/Card';
import { AccordionCard } from '../../components/ui/AccordionCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { useNotification } from '../../context/NotificationContext';
import { formatCurrency, getStatusConfig, getGameConfig } from '../../lib/utils';
import { SkeletonStatCard, SkeletonTableRows } from '../../components/ui/Skeleton';
import {
  dashboardsApi,
  type AdminDashboardData,
  type AdminObservabilitySnapshot,
  type AdminOrganizerOption,
  type AdminTenantRecord,
} from '../../lib/api';

function slugifyTenantName(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function AdminDashboard() {
  const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';
  const { notify } = useNotification();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tenantLoading, setTenantLoading] = useState(true);
  const [tenantApiUnavailable, setTenantApiUnavailable] = useState(false);
  const [tenants, setTenants] = useState<AdminTenantRecord[]>([]);
  const [organizers, setOrganizers] = useState<AdminOrganizerOption[]>([]);
  const [showTenantForm, setShowTenantForm] = useState(false);
  const [creatingTenant, setCreatingTenant] = useState(false);
  const [observability, setObservability] = useState<AdminObservabilitySnapshot | null>(null);
  const [observabilityLoading, setObservabilityLoading] = useState(true);
  const [tenantForm, setTenantForm] = useState({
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
        const response = await dashboardsApi.admin();
        if (active) setData(response);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadObservability = async () => {
      try {
        const snapshot = await dashboardsApi.adminObservability();
        if (active) {
          setObservability(snapshot);
        }
      } catch {
        if (active) {
          setObservability(null);
        }
      } finally {
        if (active) {
          setObservabilityLoading(false);
        }
      }
    };
    loadObservability();
    const timer = window.setInterval(loadObservability, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;

    const loadTenants = async () => {
      setTenantLoading(true);
      try {
        const [tenantList, organizerList] = await Promise.all([
          dashboardsApi.adminTenants(),
          dashboardsApi.adminOrganizers(),
        ]);
        if (!active) return;
        setTenants(tenantList);
        setOrganizers(organizerList);
        setTenantApiUnavailable(false);
      } catch {
        if (!active) return;
        setTenantApiUnavailable(true);
      } finally {
        if (active) setTenantLoading(false);
      }
    };

    loadTenants();
    return () => {
      active = false;
    };
  }, []);

  const stats = data?.platform_stats ?? {
    total_users: 0,
    active_tournaments: 0,
    verified_organizers: 0,
    platform_revenue: 0,
  };

  const tournaments = data?.tournaments ?? [];
  const tenantRows = tenantApiUnavailable
    ? (data?.tenants ?? []).map((tenant) => ({
        id: tenant.id,
        owner_id: '',
        owner_username: '',
        owner_email: '',
        name: tenant.name,
        slug: tenant.slug,
        logo_url: null,
        banner_url: null,
        primary_color: '#f59e0b',
        description: null,
        verified: tenant.verified,
        tournaments: tenant.tournaments,
        revenue: tenant.revenue,
        created_at: '',
      }))
    : tenants;
  const systemStatus = data?.system_status ?? [];
  const obsCounters = observability?.counters ?? {};
  const obsGauges = observability?.gauges ?? {};
  const lbCount = Number(obsCounters.leaderboard_rebuild_total ?? 0);
  const lbMsTotal = Number(obsCounters.leaderboard_rebuild_ms_total ?? 0);
  const avgLeaderboardMs = lbCount > 0 ? Math.round(lbMsTotal / lbCount) : 0;
  const totalQueueDepth = Object.values(observability?.celery_queue_length ?? {}).reduce((acc, value) => acc + Number(value || 0), 0);
  const topSlowEndpoint = observability?.slow_endpoints?.[0] ?? null;

  const updateTenantForm = (key: keyof typeof tenantForm, value: string | boolean) => {
    setTenantForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleCreateTenant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tenantForm.owner_id) {
      notify('warning', 'Owner required', 'Select an organizer as tenant owner.');
      return;
    }
    if (!tenantForm.name.trim()) {
      notify('warning', 'Name required', 'Tenant name is required.');
      return;
    }

    const slug = tenantForm.slug.trim() || slugifyTenantName(tenantForm.name);
    if (!slug) {
      notify('warning', 'Slug required', 'Provide a valid slug.');
      return;
    }

    setCreatingTenant(true);
    try {
      const created = await dashboardsApi.createAdminTenant({
        owner_id: tenantForm.owner_id,
        name: tenantForm.name.trim(),
        slug,
        logo_url: tenantForm.logo_url.trim() || undefined,
        banner_url: tenantForm.banner_url.trim() || undefined,
        primary_color: tenantForm.primary_color.trim() || '#f59e0b',
        description: tenantForm.description.trim() || undefined,
        is_verified: tenantForm.is_verified,
      });
      setTenants((prev) => [created, ...prev]);
      setTenantApiUnavailable(false);
      setTenantForm({
        owner_id: '',
        name: '',
        slug: '',
        logo_url: '',
        banner_url: '',
        primary_color: '#f59e0b',
        description: '',
        is_verified: false,
      });
      setShowTenantForm(false);
      notify('success', 'Tenant created', `${created.name} is now available on frontend.`);
    } catch (error) {
      notify('warning', 'Unable to create tenant', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setCreatingTenant(false);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck size={20} className="text-gold-400" />
              <h1 className="font-display text-3xl font-bold text-white">Admin Dashboard</h1>
            </div>
            <p className="text-slate-400 text-sm">Platform-wide oversight and management</p>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-success-500/10 border border-success-500/30 rounded-lg">
            <span className="w-2 h-2 rounded-full bg-success-400 animate-pulse" />
            <span className="text-xs font-semibold text-success-400">Platform Online</span>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonStatCard key={i} />)}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Users', value: stats.total_users.toLocaleString(), icon: <Users size={20} />, color: 'text-cyan-400', bg: 'bg-cyan-500/10' },
              { label: 'Active Tournaments', value: stats.active_tournaments.toString(), icon: <Trophy size={20} />, color: 'text-gold-400', bg: 'bg-gold-500/10' },
              { label: 'Verified Organizers', value: stats.verified_organizers.toString(), icon: <Building2 size={20} />, color: 'text-success-400', bg: 'bg-success-500/10' },
              { label: 'Platform Revenue', value: formatCurrency(stats.platform_revenue), icon: <DollarSign size={20} />, color: 'text-gold-400', bg: 'bg-gold-500/10' },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardBody className="flex items-start gap-4">
                  <div className={`w-12 h-12 rounded-xl ${stat.bg} flex items-center justify-center ${stat.color} flex-shrink-0`}>
                    {stat.icon}
                  </div>
                  <div>
                    <p className="text-2xl font-bold font-display text-white">{stat.value}</p>
                    <p className="text-2xs text-slate-500 uppercase tracking-wider">{stat.label}</p>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <AccordionCard
              title={<h2 className="font-display text-lg font-bold text-white">All Tournaments</h2>}
              headerRight={(
                <Link to="/admin/tournaments" className="text-sm text-gold-400 hover:text-gold-300">
                  View all
                </Link>
              )}
              bodyClassName="p-0"
            >
                {loading ? (
                  <div className="arena-table-wrap"><table className="w-full"><tbody><SkeletonTableRows rows={5} cols={5} /></tbody></table></div>
                ) : tournaments.length === 0 ? (
                  <div className="px-5 py-8 text-slate-500 text-sm">No tournaments available.</div>
                ) : (
                  <div className="arena-table-wrap">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-arena-border">
                          <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Tournament</th>
                          <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Status</th>
                          <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Teams</th>
                          <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Prize</th>
                          <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {tournaments.map((tournament) => {
                          const statusConfig = getStatusConfig(tournament.status);
                          const gameConfig = getGameConfig(tournament.game);
                          return (
                            <tr key={tournament.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                              <td className="px-5 py-3">
                                <div className="flex items-center gap-3">
                                  <img
                                    src={tournament.banner_url || fallbackBanner}
                                    alt={tournament.title}
                                    width={32}
                                    height={32}
                                    className="w-8 h-8 rounded-lg object-cover"
                                    loading="lazy"
                                    decoding="async"
                                    onError={(event) => {
                                      event.currentTarget.src = fallbackBanner;
                                    }}
                                  />
                                  <div>
                                    <p className="text-sm font-semibold text-white truncate max-w-[160px]">{tournament.title}</p>
                                    <Badge variant={gameConfig.variant} size="sm">{gameConfig.label}</Badge>
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <Badge variant={statusConfig.variant} dot={statusConfig.dot} size="sm">
                                  {statusConfig.label}
                                </Badge>
                              </td>
                              <td className="px-5 py-3 text-right text-sm text-slate-400">
                                {tournament.filled_slots}/{tournament.total_slots}
                              </td>
                              <td className="px-5 py-3 text-right text-sm font-bold text-gold-400">
                                {formatCurrency(tournament.prize_pool)}
                              </td>
                              <td className="px-5 py-3 text-right">
                                <Link
                                  to={`/tournaments/${tournament.id}`}
                                  aria-label={`View ${tournament.title}`}
                                  className="p-1.5 rounded-lg hover:bg-arena-border text-slate-500 hover:text-white transition-colors inline-flex"
                                >
                                  <Eye size={14} />
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
            </AccordionCard>

            <AccordionCard
              title={<h2 className="font-display text-lg font-bold text-white">Organizer Tenants</h2>}
              headerRight={(
                <Button
                  size="sm"
                  variant={showTenantForm ? 'secondary' : 'outline'}
                  icon={<Plus size={14} />}
                  onClick={() => setShowTenantForm((value) => !value)}
                >
                  {showTenantForm ? 'Close' : 'Add Tenant'}
                </Button>
              )}
              bodyClassName="p-0"
            >
                {showTenantForm && (
                  <form onSubmit={handleCreateTenant} className="p-5 border-b border-arena-border space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Select
                        label="Owner (Organizer)"
                        value={tenantForm.owner_id}
                        onChange={(event) => updateTenantForm('owner_id', event.target.value)}
                        options={[
                          { value: '', label: 'Select organizer owner' },
                          ...organizers.map((organizer) => ({
                            value: organizer.id,
                            label: `${organizer.username} (${organizer.email})`,
                          })),
                        ]}
                      />
                      <Input
                        label="Tenant Name"
                        value={tenantForm.name}
                        onChange={(event) => updateTenantForm('name', event.target.value)}
                        placeholder="Organizer Brand"
                        required
                      />
                      <Input
                        label="Slug"
                        value={tenantForm.slug}
                        onChange={(event) => updateTenantForm('slug', event.target.value)}
                        placeholder="arena-dinner-esports"
                        hint="Leave empty to auto-generate from name."
                      />
                      <Input
                        label="Primary Color"
                        value={tenantForm.primary_color}
                        onChange={(event) => updateTenantForm('primary_color', event.target.value)}
                        placeholder="#f59e0b"
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <ImageUploadField
                        label="Logo"
                        value={tenantForm.logo_url}
                        onChange={(url) => updateTenantForm('logo_url', url)}
                        folder="tenants/logos"
                        previewClassName="w-full max-w-xs h-24 object-contain rounded-xl border border-arena-border bg-arena-surface p-2"
                      />
                      <ImageUploadField
                        label="Banner"
                        value={tenantForm.banner_url}
                        onChange={(url) => updateTenantForm('banner_url', url)}
                        folder="tenants/banners"
                        previewClassName="w-full h-32 object-cover rounded-xl border border-arena-border bg-arena-surface"
                      />
                    </div>
                    <Textarea
                      label="Description"
                      rows={3}
                      value={tenantForm.description}
                      onChange={(event) => updateTenantForm('description', event.target.value)}
                      placeholder="Tenant description"
                    />
                    <label className="inline-flex items-center gap-2 text-sm text-slate-300">
                      <input
                        type="checkbox"
                        checked={tenantForm.is_verified}
                        onChange={(event) => updateTenantForm('is_verified', event.target.checked)}
                        className="rounded border-arena-border bg-arena-surface"
                      />
                      Mark as verified
                    </label>
                    <div className="flex justify-end">
                      <Button type="submit" loading={creatingTenant}>
                        Create Tenant
                      </Button>
                    </div>
                    {organizers.length === 0 && (
                      <p className="text-xs text-warning-400">
                        No organizer accounts found. Create organizer users first.
                      </p>
                    )}
                  </form>
                )}
                {tenantLoading ? (
                  <div className="arena-table-wrap"><table className="w-full"><tbody><SkeletonTableRows rows={4} cols={4} /></tbody></table></div>
                ) : tenantRows.length === 0 ? (
                  <div className="px-5 py-8 text-slate-500 text-sm">No organizer tenants available.</div>
                ) : (
                  <div className="arena-table-wrap">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-arena-border">
                          <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Tenant</th>
                          <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Owner</th>
                          <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Tournaments</th>
                          <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Revenue</th>
                          <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Verified</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tenantRows.map((tenant) => (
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
                              {tenant.owner_email ? (
                                <p className="text-2xs text-slate-600">{tenant.owner_email}</p>
                              ) : null}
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
            </AccordionCard>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <BarChart3 size={18} className="text-cyan-400" />
                  <h3 className="font-display font-bold text-white">System Status</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-2.5 pt-0">
                {systemStatus.map((system) => (
                  <div key={system.label} className="flex items-center justify-between">
                    <span className="text-sm text-slate-300">{system.label}</span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          system.status === 'operational'
                            ? 'bg-success-400 animate-pulse'
                            : 'bg-warning-400 animate-pulse'
                        }`}
                      />
                      <span
                        className={`text-xs font-semibold capitalize ${
                          system.status === 'operational' ? 'text-success-400' : 'text-warning-400'
                        }`}
                      >
                        {system.status}
                      </span>
                    </div>
                  </div>
                ))}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Eye size={18} className="text-gold-400" />
                  <h3 className="font-display font-bold text-white">Observability</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-2.5 pt-0">
                {observabilityLoading ? (
                  <p className="text-sm text-slate-400">Loading metrics...</p>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Slow requests</span>
                      <span className="text-xs font-semibold text-warning-300">{Number(obsCounters.slow_requests_total ?? 0)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Failed payments</span>
                      <span className="text-xs font-semibold text-danger-300">{Number(obsCounters.failed_payments_total ?? 0)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Duplicate webhooks</span>
                      <span className="text-xs font-semibold text-warning-300">{Number(obsCounters.duplicate_webhooks_total ?? 0)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Wallet mismatches</span>
                      <span className="text-xs font-semibold text-danger-300">{Number(obsCounters.wallet_mismatch_total ?? 0)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Leaderboard rebuild avg</span>
                      <span className="text-xs font-semibold text-cyan-300">{avgLeaderboardMs} ms</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Queue depth</span>
                      <span className="text-xs font-semibold text-cyan-300">{totalQueueDepth}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">WebSocket connections</span>
                      <span className="text-xs font-semibold text-cyan-300">
                        {Math.max(0, Math.round(Number(obsGauges.ws_connections_total ?? 0)))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Redis memory</span>
                      <span className="text-xs font-semibold text-slate-200">
                        {observability?.redis_memory?.used_memory_human || 'n/a'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-300">Postgres slow queries</span>
                      <span className="text-xs font-semibold text-warning-300">
                        {Number(observability?.postgres_slow_queries?.count ?? 0)}
                      </span>
                    </div>
                    {topSlowEndpoint ? (
                      <p className="text-2xs text-slate-500 pt-1">
                        Slowest recent: {topSlowEndpoint.endpoint} ({topSlowEndpoint.response_time_ms} ms)
                      </p>
                    ) : null}
                  </>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
