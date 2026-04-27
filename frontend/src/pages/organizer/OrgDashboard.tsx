import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Trophy, Users, Wallet, Plus, Eye,
  Settings, ArrowUpRight, BarChart3
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardHeader, CardBody } from '../../components/ui/Card';
import { AccordionCard } from '../../components/ui/AccordionCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { dashboardsApi, type OrganizerDashboardData } from '../../lib/api';
import { formatCurrency, getStatusConfig, getGameConfig } from '../../lib/utils';
import { SkeletonStatCard, SkeletonTableRows, SkeletonAccordionRows } from '../../components/ui/Skeleton';

export function OrgDashboard() {
  const { profile } = useAuth();
  const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';
  const [data, setData] = useState<OrganizerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');

  useEffect(() => {
    let active = true;

    const load = async (tenantId?: string) => {
      if (active) setLoading(true);
      try {
        const response = await dashboardsApi.organizer(tenantId);
        if (active) {
          setData(response);
          setSelectedTenantId(response.tenant_context.active_tenant?.id ?? '');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const handleTenantChange = async (tenantId: string) => {
    setSelectedTenantId(tenantId);
    setLoading(true);
    try {
      const response = await dashboardsApi.organizer(tenantId || undefined);
      setData(response);
      setSelectedTenantId(response.tenant_context.active_tenant?.id ?? '');
    } catch {
      // keep previous dashboard state when tenant fetch fails
    } finally {
      setLoading(false);
    }
  };

  const stats = data?.stats ?? {
    total_entries_collected: 0,
    prizes_distributed: 0,
    net_revenue: 0,
    active_tournaments: 0,
  };

  const tournaments = data?.tournaments ?? [];
  const recentRegistrations = data?.recent_registrations ?? [];
  const tenantContext = data?.tenant_context;
  const activeTenant = tenantContext?.active_tenant ?? null;
  const tenantOptions = (tenantContext?.tenants ?? []).map((tenant) => ({
    value: tenant.id,
    label: tenant.name,
  }));

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">
              Organizer Dashboard
            </h1>
            <p className="text-slate-400 text-sm mt-0.5">
              Welcome back, <span className="text-gold-400">{profile?.username}</span>
            </p>
          </div>
          <Link to="/org/tournaments/create">
            <Button icon={<Plus size={16} />}>Create Tournament</Button>
          </Link>
        </div>

        {tenantOptions.length > 0 && (
          <Card>
            <CardBody className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="min-w-0">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Active Tenant</p>
                <p className="text-base font-semibold text-white truncate">{activeTenant?.name ?? 'Select tenant'}</p>
                <p className="text-xs text-slate-500 truncate">@{activeTenant?.slug ?? 'no-tenant'}</p>
              </div>
              <div className="w-full sm:w-72">
                <Select
                  label="Tenant"
                  value={selectedTenantId}
                  onChange={(event) => handleTenantChange(event.target.value)}
                  options={tenantOptions}
                />
              </div>
            </CardBody>
          </Card>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonStatCard key={i} />)}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Entries Collected', value: formatCurrency(stats.total_entries_collected), change: '', up: true },
              { label: 'Prizes Distributed', value: formatCurrency(stats.prizes_distributed), change: '', up: true },
              { label: 'Net Revenue', value: formatCurrency(stats.net_revenue), change: '', up: true },
              { label: 'Active Tournaments', value: stats.active_tournaments.toString(), change: '', up: true },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardBody className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-2xl font-bold font-display text-white">{stat.value}</p>
                    <p className="text-2xs text-slate-500 uppercase tracking-wider mt-1">{stat.label}</p>
                  </div>
                  {stat.change && (
                    <span className="flex items-center gap-1 text-xs font-bold text-success-400 flex-shrink-0">
                      <ArrowUpRight size={12} />
                      {stat.change}
                    </span>
                  )}
                </CardBody>
              </Card>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <AccordionCard
              title={<h2 className="font-display text-lg font-bold text-white">Tournament Pipeline</h2>}
              headerRight={(
                <Link to="/org/tournaments" className="text-sm text-gold-400 hover:text-gold-300">
                  View all
                </Link>
              )}
              bodyClassName="p-0"
            >
                {loading ? (
                  <div className="arena-table-wrap"><table className="w-full"><tbody><SkeletonTableRows rows={5} cols={5} /></tbody></table></div>
                ) : tournaments.length === 0 ? (
                  <div className="px-5 py-8 text-slate-500 text-sm">No tournaments created yet.</div>
                ) : (
                  <div className="arena-table-wrap"><table className="w-full">
                    <thead>
                      <tr className="border-b border-arena-border">
                        <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Tournament</th>
                        <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Status</th>
                        <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Teams</th>
                        <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Revenue</th>
                        <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {tournaments.slice(0, 5).map((tournament) => {
                        const statusConfig = getStatusConfig(tournament.status);
                        const gameConfig = getGameConfig(tournament.game);
                        const revenue = tournament.filled_slots * tournament.entry_fee;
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
                                  <p className="text-sm font-semibold text-white truncate max-w-[180px]">{tournament.title}</p>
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
                            <td className="px-5 py-3 text-right text-sm font-bold text-white">
                              {formatCurrency(revenue)}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <Link
                                to={`/org/tournaments/${tournament.id}`}
                                aria-label={`Manage ${tournament.title}`}
                                className="p-1.5 rounded-lg hover:bg-arena-border text-slate-500 hover:text-white transition-colors inline-flex"
                              >
                                <Eye size={14} />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></div>
                )}
            </AccordionCard>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <BarChart3 size={18} className="text-cyan-400" />
                  <h3 className="font-display font-bold text-white">Quick Actions</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-2 pt-0">
                {[
                  { icon: <Plus size={16} />, label: 'Create Tournament', path: '/org/tournaments/create', variant: 'primary' as const },
                  { icon: <Trophy size={16} />, label: 'Manage Tournaments', path: '/org/tournaments', variant: 'secondary' as const },
                  { icon: <Wallet size={16} />, label: 'Process Payouts', path: '/org/payouts', variant: 'secondary' as const },
                  { icon: <Settings size={16} />, label: 'Org Settings', path: '/org/settings', variant: 'secondary' as const },
                ].map((action) => (
                  <Link key={action.path} to={action.path}>
                    <Button fullWidth variant={action.variant} icon={action.icon} size="sm">
                      {action.label}
                    </Button>
                  </Link>
                ))}
              </CardBody>
            </Card>

            <AccordionCard
              title={(
                <div className="flex items-center gap-2">
                  <Users size={18} className="text-gold-400" />
                  <h3 className="font-display font-bold text-white">Recent Registrations</h3>
                </div>
              )}
              headerRight={<span className="text-xs text-slate-500">{recentRegistrations.length} records</span>}
              bodyClassName="space-y-3 pt-0"
            >
                {loading ? (
                  <SkeletonAccordionRows rows={4} />
                ) : recentRegistrations.length === 0 ? (
                  <p className="text-sm text-slate-500">No recent registrations yet.</p>
                ) : (
                  recentRegistrations.map((registration) => (
                    <div key={`${registration.team}-${registration.time}`} className="flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-gold-500/10 flex items-center justify-center text-gold-400 flex-shrink-0">
                        <Users size={12} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-white">{registration.team}</p>
                        <p className="text-2xs text-slate-500 truncate">{registration.tournament}</p>
                      </div>
                    </div>
                  ))
                )}
            </AccordionCard>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
