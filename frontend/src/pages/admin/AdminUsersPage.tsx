import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, Eye, Pencil, Power, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import {
  ApiError,
  dashboardsApi,
  type AdminUserDetailResponse,
  type AdminUserMutationPayload,
  type AdminUserRecord,
  type AdminUserSummary,
} from '../../lib/api';
import { formatCurrency } from '../../lib/utils';

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function emptySummary(): AdminUserSummary {
  return {
    total_users: 0,
    players: 0,
    captains: 0,
    organizers: 0,
    admins: 0,
    active_users: 0,
    inactive_users: 0,
  };
}

type CreateForm = {
  full_name: string;
  display_name: string;
  username: string;
  email: string;
  phone_number: string;
  role: 'player' | 'captain' | 'organizer' | 'admin';
  password: string;
  is_active: boolean;
  is_email_verified: boolean;
};

function newCreateForm(): CreateForm {
  return {
    full_name: '',
    display_name: '',
    username: '',
    email: '',
    phone_number: '',
    role: 'player',
    password: '',
    is_active: true,
    is_email_verified: false,
  };
}

type EditForm = {
  full_name: string;
  display_name: string;
  username: string;
  email: string;
  phone_number: string;
  role: 'player' | 'captain' | 'organizer' | 'admin';
  password: string;
  is_active: boolean;
  is_email_verified: boolean;
};

function toEditForm(user: AdminUserRecord): EditForm {
  return {
    full_name: user.full_name ?? '',
    display_name: user.display_name ?? '',
    username: user.username,
    email: user.email,
    phone_number: user.phone_number ?? '',
    role: user.role,
    password: '',
    is_active: user.is_active,
    is_email_verified: user.is_email_verified,
  };
}

export function AdminUsersPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [summary, setSummary] = useState<AdminUserSummary>(emptySummary());
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [verificationFilter, setVerificationFilter] = useState('all');

  const [actionUserId, setActionUserId] = useState<string | null>(null);
  const [updatingCaptainUserId, setUpdatingCaptainUserId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [createForm, setCreateForm] = useState(newCreateForm());

  const [viewOpen, setViewOpen] = useState(false);
  const [viewLoading, setViewLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<AdminUserDetailResponse | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);

  const loadUsers = useCallback(
    async (searchText: string, roleFilter: string, statusValue: string, verificationValue: string) => {
      const response = await dashboardsApi.adminUsers({
        search: searchText,
        role: roleFilter,
        status: statusValue,
        verification: verificationValue,
      });
      setUsers(response.results);
      setSummary(response.summary);
    },
    []
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await dashboardsApi.adminUsers({
          search,
          role,
          status: statusFilter,
          verification: verificationFilter,
        });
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
  }, [search, role, statusFilter, verificationFilter]);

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
      await loadUsers(search, role, statusFilter, verificationFilter);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Failed to update captain assignment.';
      notify('warning', 'Update failed', message);
    } finally {
      setUpdatingCaptainUserId(null);
    }
  };

  const openView = async (userId: string) => {
    setViewOpen(true);
    setViewLoading(true);
    try {
      const payload = await dashboardsApi.adminUserDetail(userId);
      setSelectedDetail(payload);
    } catch (error) {
      notify('warning', 'Unable to load user', error instanceof Error ? error.message : 'Request failed');
      setViewOpen(false);
    } finally {
      setViewLoading(false);
    }
  };

  const openEdit = (user: AdminUserRecord) => {
    setEditTargetId(user.id);
    setEditForm(toEditForm(user));
    setEditOpen(true);
  };

  const handleCreate = async () => {
    if (!createForm.username.trim() || !createForm.email.trim() || !createForm.password.trim()) {
      notify('warning', 'Missing fields', 'Username, email, and password are required.');
      return;
    }
    setCreateLoading(true);
    try {
      await dashboardsApi.createAdminUser({
        username: createForm.username.trim(),
        email: createForm.email.trim(),
        password: createForm.password,
        role: createForm.role,
        full_name: createForm.full_name.trim() || null,
        display_name: createForm.display_name.trim() || null,
        phone_number: createForm.phone_number.trim() || null,
        is_active: createForm.is_active,
        is_email_verified: createForm.is_email_verified,
      });
      notify('success', 'User created', 'Player account created successfully.');
      setCreateOpen(false);
      setCreateForm(newCreateForm());
      await loadUsers(search, role, statusFilter, verificationFilter);
    } catch (error) {
      notify('warning', 'Create failed', error instanceof Error ? error.message : 'Unable to create user');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleUpdate = async () => {
    if (!editTargetId || !editForm) return;
    setEditLoading(true);
    try {
      const payload: AdminUserMutationPayload = {
        username: editForm.username.trim(),
        email: editForm.email.trim(),
        full_name: editForm.full_name.trim() || null,
        display_name: editForm.display_name.trim() || null,
        phone_number: editForm.phone_number.trim() || null,
        role: editForm.role,
        is_active: editForm.is_active,
        is_email_verified: editForm.is_email_verified,
      };
      if (editForm.password.trim()) {
        payload.password = editForm.password;
      }
      await dashboardsApi.updateAdminUser(editTargetId, payload);
      notify('success', 'User updated', 'Player information updated successfully.');
      setEditOpen(false);
      setEditTargetId(null);
      setEditForm(null);
      await loadUsers(search, role, statusFilter, verificationFilter);
    } catch (error) {
      notify('warning', 'Update failed', error instanceof Error ? error.message : 'Unable to update user');
    } finally {
      setEditLoading(false);
    }
  };

  const handleToggleActive = async (user: AdminUserRecord) => {
    setActionUserId(user.id);
    try {
      await dashboardsApi.setAdminUserActive(user.id, !user.is_active);
      notify(
        'success',
        user.is_active ? 'User deactivated' : 'User activated',
        `${user.username} is now ${user.is_active ? 'inactive' : 'active'}.`
      );
      await loadUsers(search, role, statusFilter, verificationFilter);
    } catch (error) {
      notify('warning', 'Status update failed', error instanceof Error ? error.message : 'Unable to update status');
    } finally {
      setActionUserId(null);
    }
  };

  const handleDelete = async (user: AdminUserRecord) => {
    const confirmed = window.confirm(`Delete user "${user.username}" permanently?`);
    if (!confirmed) return;
    setActionUserId(user.id);
    try {
      await dashboardsApi.deleteAdminUser(user.id);
      notify('success', 'User deleted', `${user.username} was deleted.`);
      await loadUsers(search, role, statusFilter, verificationFilter);
    } catch (error) {
      notify('warning', 'Delete failed', error instanceof Error ? error.message : 'Unable to delete user');
    } finally {
      setActionUserId(null);
    }
  };

  const detailUser = selectedDetail?.user ?? null;
  const verificationText = useMemo(
    () => ({
      email: (value: boolean) => (value ? 'Verified' : 'Unverified'),
      phone: (value: boolean) => (value ? 'Verified' : 'Unverified'),
      kyc: (value: boolean) => (value ? 'Verified' : 'Unverified'),
    }),
    []
  );

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Players</h1>
            <p className="text-slate-400 text-sm mt-1">Manage player accounts, verification, balances, and activity</p>
          </div>
          <Button icon={<UserPlus size={16} />} onClick={() => setCreateOpen(true)}>
            Add Player
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {[
            { label: 'Total', value: summary.total_users },
            { label: 'Players', value: summary.players },
            { label: 'Captains', value: summary.captains },
            { label: 'Active', value: summary.active_users },
            { label: 'Inactive', value: summary.inactive_users },
            { label: 'Organizers', value: summary.organizers },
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
          <CardBody className="grid grid-cols-1 lg:grid-cols-4 gap-3">
            <Input
              label="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="name, username, email, phone"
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
            <Select
              label="Status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              options={[
                { value: 'all', label: 'All status' },
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />
            <Select
              label="Verification"
              value={verificationFilter}
              onChange={(event) => setVerificationFilter(event.target.value)}
              options={[
                { value: 'all', label: 'All' },
                { value: 'email_verified', label: 'Email verified' },
                { value: 'phone_verified', label: 'Phone verified' },
                { value: 'kyc_verified', label: 'KYC verified' },
                { value: 'unverified', label: 'Any unverified' },
              ]}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Player Directory</h2>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <tbody>
                    <SkeletonTableRows rows={7} cols={10} />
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
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Name</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Username</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Email</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Phone</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Role</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Wallet</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Winning</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Joined</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Verification</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                        <td className="px-5 py-3">
                          <p className="text-sm font-semibold text-white">{user.full_name || user.username}</p>
                          <p className={user.is_active ? 'text-2xs text-success-400' : 'text-2xs text-danger-400'}>
                            {user.is_active ? 'Active' : 'Inactive'}
                          </p>
                        </td>
                        <td className="px-5 py-3 text-sm text-slate-300">{user.username}</td>
                        <td className="px-5 py-3 text-sm text-slate-300">{user.email}</td>
                        <td className="px-5 py-3 text-sm text-slate-400">{user.phone_number || '—'}</td>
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
                        <td className="px-5 py-3 text-right text-sm text-gold-300">{formatCurrency(user.winning_balance)}</td>
                        <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(user.created_at)}</td>
                        <td className="px-5 py-3 text-right">
                          <div className="text-2xs space-y-1">
                            <p className={user.is_email_verified ? 'text-success-400' : 'text-slate-500'}>
                              E: {verificationText.email(user.is_email_verified)}
                            </p>
                            <p className={user.phone_verified ? 'text-success-400' : 'text-slate-500'}>
                              P: {verificationText.phone(user.phone_verified)}
                            </p>
                            <p className={user.kyc_verified ? 'text-success-400' : 'text-slate-500'}>
                              K: {verificationText.kyc(user.kyc_verified)}
                            </p>
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={<Eye size={12} />}
                              onClick={() => {
                                void openView(user.id);
                              }}
                            >
                              View
                            </Button>
                            <Button size="xs" variant="ghost" icon={<Pencil size={12} />} onClick={() => openEdit(user)}>
                              Edit
                            </Button>
                            {['player', 'captain'].includes(user.role) && (
                              <Button
                                size="xs"
                                variant={user.role === 'captain' ? 'secondary' : 'outline'}
                                icon={<Crown size={12} />}
                                loading={updatingCaptainUserId === user.id}
                                onClick={() => {
                                  void handleCaptainAssignment(user);
                                }}
                              >
                                {user.role === 'captain' ? 'Uncap' : 'Captain'}
                              </Button>
                            )}
                            <Button
                              size="xs"
                              variant="outline"
                              icon={<Power size={12} />}
                              loading={actionUserId === user.id}
                              onClick={() => {
                                void handleToggleActive(user);
                              }}
                            >
                              {user.is_active ? 'Deactivate' : 'Activate'}
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={<Trash2 size={12} />}
                              loading={actionUserId === user.id}
                              onClick={() => {
                                void handleDelete(user);
                              }}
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
      </div>

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add Player" size="lg">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input label="Full Name" value={createForm.full_name} onChange={(e) => setCreateForm((p) => ({ ...p, full_name: e.target.value }))} />
          <Input label="Display Name" value={createForm.display_name} onChange={(e) => setCreateForm((p) => ({ ...p, display_name: e.target.value }))} />
          <Input label="Username" value={createForm.username} onChange={(e) => setCreateForm((p) => ({ ...p, username: e.target.value }))} />
          <Input type="email" label="Email" value={createForm.email} onChange={(e) => setCreateForm((p) => ({ ...p, email: e.target.value }))} />
          <Input label="Phone Number" value={createForm.phone_number} onChange={(e) => setCreateForm((p) => ({ ...p, phone_number: e.target.value }))} />
          <Select
            label="Role"
            value={createForm.role}
            onChange={(e) => setCreateForm((p) => ({ ...p, role: e.target.value as 'player' | 'captain' | 'organizer' | 'admin' }))}
            options={[
              { value: 'player', label: 'Player' },
              { value: 'captain', label: 'Captain' },
              { value: 'organizer', label: 'Organizer' },
              { value: 'admin', label: 'Admin' },
            ]}
          />
          <Input type="password" label="Password" value={createForm.password} onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))} />
          <Select
            label="Status"
            value={createForm.is_active ? 'active' : 'inactive'}
            onChange={(e) => setCreateForm((p) => ({ ...p, is_active: e.target.value === 'active' }))}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
            ]}
          />
          <Select
            label="Email Verification"
            value={createForm.is_email_verified ? 'verified' : 'unverified'}
            onChange={(e) => setCreateForm((p) => ({ ...p, is_email_verified: e.target.value === 'verified' }))}
            options={[
              { value: 'unverified', label: 'Unverified' },
              { value: 'verified', label: 'Verified' },
            ]}
          />
        </div>
        <div className="flex justify-end pt-4">
          <Button onClick={() => { void handleCreate(); }} loading={createLoading}>
            Create User
          </Button>
        </div>
      </Modal>

      <Modal isOpen={editOpen} onClose={() => setEditOpen(false)} title="Edit Player" size="lg">
        {!editForm ? null : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input label="Full Name" value={editForm.full_name} onChange={(e) => setEditForm((p) => (p ? { ...p, full_name: e.target.value } : p))} />
              <Input label="Display Name" value={editForm.display_name} onChange={(e) => setEditForm((p) => (p ? { ...p, display_name: e.target.value } : p))} />
              <Input label="Username" value={editForm.username} onChange={(e) => setEditForm((p) => (p ? { ...p, username: e.target.value } : p))} />
              <Input type="email" label="Email" value={editForm.email} onChange={(e) => setEditForm((p) => (p ? { ...p, email: e.target.value } : p))} />
              <Input label="Phone Number" value={editForm.phone_number} onChange={(e) => setEditForm((p) => (p ? { ...p, phone_number: e.target.value } : p))} />
              <Select
                label="Role"
                value={editForm.role}
                onChange={(e) => setEditForm((p) => (p ? { ...p, role: e.target.value as 'player' | 'captain' | 'organizer' | 'admin' } : p))}
                options={[
                  { value: 'player', label: 'Player' },
                  { value: 'captain', label: 'Captain' },
                  { value: 'organizer', label: 'Organizer' },
                  { value: 'admin', label: 'Admin' },
                ]}
              />
              <Input
                type="password"
                label="New Password (optional)"
                value={editForm.password}
                onChange={(e) => setEditForm((p) => (p ? { ...p, password: e.target.value } : p))}
              />
              <Select
                label="Status"
                value={editForm.is_active ? 'active' : 'inactive'}
                onChange={(e) => setEditForm((p) => (p ? { ...p, is_active: e.target.value === 'active' } : p))}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />
              <Select
                label="Email Verification"
                value={editForm.is_email_verified ? 'verified' : 'unverified'}
                onChange={(e) => setEditForm((p) => (p ? { ...p, is_email_verified: e.target.value === 'verified' } : p))}
                options={[
                  { value: 'unverified', label: 'Unverified' },
                  { value: 'verified', label: 'Verified' },
                ]}
              />
            </div>
            <div className="flex justify-end pt-4">
              <Button onClick={() => { void handleUpdate(); }} loading={editLoading}>
                Save Changes
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal isOpen={viewOpen} onClose={() => setViewOpen(false)} title="Player Details" size="xl">
        {viewLoading || !selectedDetail || !detailUser ? (
          <p className="text-sm text-slate-400">Loading player details...</p>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Wallet</p>
                <p className="text-sm font-semibold text-white mt-1">{formatCurrency(detailUser.wallet_balance)}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Winning</p>
                <p className="text-sm font-semibold text-gold-300 mt-1">{formatCurrency(detailUser.winning_balance)}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Role</p>
                <p className="text-sm font-semibold text-white mt-1 capitalize">{detailUser.role}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Status</p>
                <p className={detailUser.is_active ? 'text-sm font-semibold text-success-400 mt-1' : 'text-sm font-semibold text-danger-400 mt-1'}>
                  {detailUser.is_active ? 'Active' : 'Inactive'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-4 space-y-1">
              <p className="text-sm font-semibold text-white">{detailUser.full_name || detailUser.username}</p>
              <p className="text-xs text-slate-400">{detailUser.email}</p>
              <p className="text-xs text-slate-400">{detailUser.phone_number || 'No phone number'}</p>
              <p className="text-xs text-slate-500">Joined: {formatDateTime(detailUser.created_at)}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Email Verification</p>
                <p className={selectedDetail.verification.email_verified ? 'text-sm text-success-400 mt-1' : 'text-sm text-slate-400 mt-1'}>
                  {selectedDetail.verification.email_verified ? 'Verified' : 'Unverified'}
                </p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Phone Verification</p>
                <p className={selectedDetail.verification.phone_verified ? 'text-sm text-success-400 mt-1' : 'text-sm text-slate-400 mt-1'}>
                  {selectedDetail.verification.phone_verified ? 'Verified' : 'Unverified'}
                </p>
                <p className="text-2xs text-slate-500 mt-0.5">{formatDateTime(selectedDetail.verification.phone_verified_at)}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-wider text-slate-500">KYC</p>
                <p className={selectedDetail.kyc.is_verified ? 'text-sm text-success-400 mt-1' : 'text-sm text-slate-400 mt-1'}>
                  {selectedDetail.kyc.is_verified ? 'Verified' : selectedDetail.kyc.status}
                </p>
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold text-white mb-2">Team / Clan Information</p>
              {selectedDetail.teams.length === 0 ? (
                <p className="text-xs text-slate-500">No teams found.</p>
              ) : (
                <div className="space-y-2">
                  {selectedDetail.teams.map((team) => (
                    <div key={team.id} className="rounded-lg border border-arena-border bg-arena-bg/60 px-3 py-2 text-xs">
                      <p className="text-white font-semibold">{team.name}{team.tag ? ` (${team.tag})` : ''}</p>
                      <p className="text-slate-400">
                        Members: {team.member_count} • {team.is_captain ? 'Captain' : 'Member'} • Tournament: {team.tournament?.title || 'Not linked'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="text-sm font-semibold text-white mb-2">Tournament History</p>
              {selectedDetail.tournament_history.length === 0 ? (
                <p className="text-xs text-slate-500">No tournament registrations found.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {selectedDetail.tournament_history.map((entry) => (
                    <div key={entry.registration_id} className="rounded-lg border border-arena-border bg-arena-bg/60 px-3 py-2 text-xs">
                      <p className="text-white font-semibold">{entry.tournament.title}</p>
                      <p className="text-slate-400">
                        Team: {entry.team.name} • {entry.tournament.game.toUpperCase()} • {entry.tournament.team_size.toUpperCase()}
                      </p>
                      <p className="text-slate-500">
                        Payment: {entry.payment_status} • Approval: {entry.approval_status} • Registered: {formatDateTime(entry.registered_at)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </PageShell>
  );
}
