import { useCallback, useEffect, useState } from 'react';
import { Crown, Search, Users } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { ApiError, dashboardsApi, type AdminUserSummary, type AdminUserRecord } from '../../lib/api';
import { formatCurrency } from '../../lib/utils';

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export function AdminUsersPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [updatingCaptainUserId, setUpdatingCaptainUserId] = useState<string | null>(null);
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [summary, setSummary] = useState<AdminUserSummary>({
    total_users: 0,
    players: 0,
    captains: 0,
    organizers: 0,
    admins: 0,
  });
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');

  const loadUsers = useCallback(async (searchText: string, roleFilter: string) => {
    const response = await dashboardsApi.adminUsers({ search: searchText, role: roleFilter });
    setUsers(response.results);
    setSummary(response.summary);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await dashboardsApi.adminUsers({ search, role });
        if (!active) return;
        setUsers(response.results);
        setSummary(response.summary);
      } finally {
        if (active) setLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, role]);

  const handleCaptainAssignment = async (user: AdminUserRecord) => {
    if (!['player', 'captain'].includes(user.role)) return;

    const makeCaptain = user.role === 'player';
    setUpdatingCaptainUserId(user.id);
    try {
      const response = await dashboardsApi.updateAdminUserCaptain(user.id, makeCaptain);
      notify(
        'success',
        'Captain updated',
        `${response.user.username} is now ${response.user.role === 'captain' ? 'a captain' : 'a player'}.`
      );
      await loadUsers(search, role);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Failed to update captain assignment.';
      notify('warning', 'Update failed', message);
    } finally {
      setUpdatingCaptainUserId(null);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Users</h1>
          <p className="text-slate-400 text-sm mt-1">View and monitor all platform accounts</p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'Total', value: summary.total_users },
            { label: 'Players', value: summary.players },
            { label: 'Captains', value: summary.captains },
            { label: 'Organizers', value: summary.organizers },
            { label: 'Admins', value: summary.admins },
          ].map((item) => (
            <Card key={item.label}>
              <CardBody className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
                  <Users size={16} />
                </div>
                <div>
                  <p className="text-lg font-bold text-white">{item.value}</p>
                  <p className="text-2xs uppercase tracking-wider text-slate-500">{item.label}</p>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>

        <Card>
          <CardBody className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Input
              label="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="username or email"
              icon={<Search size={16} />}
            />
            <Select
              label="Role"
              value={role}
              onChange={(event) => setRole(event.target.value)}
              options={[
                { value: 'all', label: 'All roles' },
                { value: 'player', label: 'Player' },
                { value: 'captain', label: 'Captain' },
                { value: 'organizer', label: 'Organizer' },
                { value: 'admin', label: 'Admin' },
              ]}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">User Directory</h2>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <tbody>
                    <SkeletonTableRows rows={6} cols={6} />
                  </tbody>
                </table>
              </div>
            ) : users.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No users found.</div>
            ) : (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">User</th>
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Role</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Wallet</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Captain</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                      <td className="px-5 py-3">
                        <p className="text-sm font-semibold text-white">{user.username}</p>
                        <p className="text-2xs text-slate-500">{user.email}</p>
                      </td>
                      <td className="px-5 py-3 text-sm text-slate-300 capitalize">
                        <div className="flex items-center gap-2">
                          <span>{user.role}</span>
                          {user.pending_captaincy_request && (
                            <span className="text-2xs px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                              Request Pending
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right text-sm text-white">{formatCurrency(user.wallet_balance)}</td>
                      <td className="px-5 py-3 text-right text-sm">
                        <span className={user.is_active ? 'text-success-400' : 'text-danger-400'}>
                          {user.is_active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {['player', 'captain'].includes(user.role) ? (
                          <Button
                            size="xs"
                            variant={user.role === 'captain' ? 'secondary' : 'outline'}
                            icon={<Crown size={12} />}
                            loading={updatingCaptainUserId === user.id}
                            onClick={() => {
                              void handleCaptainAssignment(user);
                            }}
                          >
                            {user.role === 'captain' ? 'Remove Captain' : 'Make Captain'}
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-600">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(user.created_at)}</td>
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
