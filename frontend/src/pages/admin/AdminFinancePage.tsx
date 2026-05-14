import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Search, ShieldAlert, XCircle } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import {
  dashboardsApi,
  type AdminFinanceData,
  type AdminFinanceTransactionRecord,
  type AdminPaymentRiskQueueData,
  type PaymentRiskReviewRecord,
  type AdminWithdrawalData,
  type AdminWithdrawalRecord,
} from '../../lib/api';
import { formatCurrency } from '../../lib/utils';

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN');
}

function getWithdrawalDestination(withdrawal: AdminWithdrawalRecord) {
  const destination = withdrawal.payout_destination;
  if (!destination) return 'Not provided';
  if (destination.method === 'upi') {
    return destination.upi_id || destination.upi_id_masked || 'UPI';
  }
  const account = destination.bank_account_number || destination.bank_account_number_masked || 'Bank account';
  const ifsc = destination.bank_ifsc ? ` • ${destination.bank_ifsc}` : '';
  return `${account}${ifsc}`;
}

const DEFAULT_FINANCE_SUMMARY = {
  platform_revenue: 0,
  entry_fees: 0,
  deposits: 0,
  prize_payouts: 0,
  refunds: 0,
  referral_bonuses: 0,
  organizer_collections: 0,
  wallet_debits: 0,
  total_count: 0,
  pending_count: 0,
  failed_count: 0,
  success_count: 0,
};

const DEFAULT_WITHDRAWAL_SUMMARY = {
  pending: 0,
  approved: 0,
  rejected: 0,
  total: 0,
  risk_pending_review: 0,
};

const DEFAULT_RISK_SUMMARY = {
  pending_review: 0,
  approved: 0,
  rejected: 0,
  auto_cleared: 0,
  total: 0,
};

export function AdminFinancePage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [withdrawalActionId, setWithdrawalActionId] = useState<string | null>(null);
  const [riskDecisionId, setRiskDecisionId] = useState<string | null>(null);
  const [data, setData] = useState<AdminFinanceData | null>(null);
  const [withdrawalsData, setWithdrawalsData] = useState<AdminWithdrawalData | null>(null);
  const [riskQueueData, setRiskQueueData] = useState<AdminPaymentRiskQueueData | null>(null);
  const [filters, setFilters] = useState({
    status: 'all',
    type: 'all',
    q: '',
    date_from: '',
    date_to: '',
  });
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState('all');

  const loadFinance = useCallback(async (
    activeRef?: { active: boolean },
    nextFilters = filters,
    nextWithdrawalStatus = withdrawalStatusFilter
  ) => {
    const [financeResponse, withdrawalResponse, riskResponse] = await Promise.all([
      dashboardsApi.adminFinance(nextFilters),
      dashboardsApi.adminWithdrawals({ status: nextWithdrawalStatus }),
      dashboardsApi.adminPaymentRiskQueue({ status: 'pending_review' }),
    ]);
    if (!activeRef || activeRef.active) {
      setData(financeResponse);
      setWithdrawalsData(withdrawalResponse);
      setRiskQueueData(riskResponse);
    }
  }, [filters, withdrawalStatusFilter]);

  useEffect(() => {
    const activeRef = { active: true };
    const load = async () => {
      try {
        await loadFinance(activeRef);
      } finally {
        if (activeRef.active) setLoading(false);
      }
    };
    load();
    return () => {
      activeRef.active = false;
    };
  }, [loadFinance]);

  const applyFilters = async () => {
    setLoading(true);
    try {
      await loadFinance(undefined, filters, withdrawalStatusFilter);
    } finally {
      setLoading(false);
    }
  };

  const reconcilePendingTopup = async (
    transaction: AdminFinanceTransactionRecord,
    nextStatus: 'success' | 'failed'
  ) => {
    setReconcilingId(transaction.id);
    try {
      await dashboardsApi.reconcileAdminFinanceTransaction(transaction.id, {
        status: nextStatus,
        note: `Admin marked as ${nextStatus}`,
      });
      notify('success', 'Reconciled', `Transaction ${transaction.id.slice(0, 8)} updated.`);
      await loadFinance();
    } catch (error) {
      notify('warning', 'Reconciliation failed', error instanceof Error ? error.message : 'Unable to update transaction');
    } finally {
      setReconcilingId(null);
    }
  };

  const handleWithdrawalAction = async (
    withdrawal: AdminWithdrawalRecord,
    nextStatus: 'approved' | 'rejected'
  ) => {
    setWithdrawalActionId(withdrawal.id);
    try {
      await dashboardsApi.adminActionWithdrawal(withdrawal.id, { status: nextStatus });
      notify('success', `Withdrawal ${nextStatus}`, `Request ${withdrawal.id.slice(0, 8)} updated.`);
      await loadFinance();
    } catch (error) {
      notify('warning', 'Withdrawal update failed', error instanceof Error ? error.message : 'Unable to update withdrawal');
    } finally {
      setWithdrawalActionId(null);
    }
  };

  const handleRiskDecision = async (
    review: PaymentRiskReviewRecord,
    decision: 'approved' | 'rejected',
  ) => {
    setRiskDecisionId(review.id);
    try {
      await dashboardsApi.decideAdminPaymentRiskReview(review.id, { decision });
      notify('success', `Risk ${decision}`, `Risk item ${review.id.slice(0, 8)} updated.`);
      await loadFinance();
    } catch (error) {
      notify('warning', 'Risk decision failed', error instanceof Error ? error.message : 'Unable to update risk review');
    } finally {
      setRiskDecisionId(null);
    }
  };

  const summary = useMemo(() => data?.summary ?? DEFAULT_FINANCE_SUMMARY, [data]);
  const transactions = data?.transactions ?? [];
  const withdrawals = withdrawalsData?.results ?? [];
  const withdrawalSummary = withdrawalsData?.summary ?? DEFAULT_WITHDRAWAL_SUMMARY;
  const riskSummary = riskQueueData?.summary ?? DEFAULT_RISK_SUMMARY;
  const riskQueue = riskQueueData?.results ?? [];

  const tiles = useMemo(
    () => [
      { label: 'Platform Revenue', value: summary.platform_revenue },
      { label: 'Entry Fees', value: summary.entry_fees },
      { label: 'Deposits', value: summary.deposits },
      { label: 'Organizer Collections', value: summary.organizer_collections },
      { label: 'Prize Payouts', value: summary.prize_payouts },
      { label: 'Wallet Debits', value: summary.wallet_debits },
      { label: 'Refunds', value: summary.refunds },
      { label: 'Referral Bonuses', value: summary.referral_bonuses },
    ],
    [summary]
  );

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Finance</h1>
          <p className="text-slate-400 text-sm mt-1">Payment monitoring, reconciliation, and wallet transaction oversight</p>
        </div>

        <Card>
          <CardBody className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            <Input
              label="Search"
              placeholder="user, ref, tournament..."
              value={filters.q}
              onChange={(event) => setFilters((prev) => ({ ...prev, q: event.target.value }))}
            />
            <Select
              label="Status"
              value={filters.status}
              onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))}
              options={[
                { value: 'all', label: 'All Status' },
                { value: 'pending', label: 'Pending' },
                { value: 'success', label: 'Success' },
                { value: 'failed', label: 'Failed' },
              ]}
            />
            <Input
              label="Type"
              placeholder="entry_fee / deposit / payout"
              value={filters.type}
              onChange={(event) => setFilters((prev) => ({ ...prev, type: event.target.value }))}
            />
            <Input
              label="From Date"
              type="date"
              value={filters.date_from}
              onChange={(event) => setFilters((prev) => ({ ...prev, date_from: event.target.value }))}
            />
            <div className="flex items-end gap-2">
              <Input
                label="To Date"
                type="date"
                value={filters.date_to}
                onChange={(event) => setFilters((prev) => ({ ...prev, date_to: event.target.value }))}
              />
              <Button icon={<Search size={16} />} onClick={applyFilters}>Apply</Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
              <p className="text-2xs uppercase tracking-wider text-slate-500">Total Withdrawals</p>
              <p className="text-lg font-bold text-white mt-1">{withdrawalSummary.total}</p>
            </div>
            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
              <p className="text-2xs uppercase tracking-wider text-slate-500">Pending</p>
              <p className="text-lg font-bold text-warning-400 mt-1">{withdrawalSummary.pending}</p>
            </div>
            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
              <p className="text-2xs uppercase tracking-wider text-slate-500">Approved</p>
              <p className="text-lg font-bold text-success-400 mt-1">{withdrawalSummary.approved}</p>
            </div>
            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
              <p className="text-2xs uppercase tracking-wider text-slate-500">Rejected</p>
              <p className="text-lg font-bold text-danger-400 mt-1">{withdrawalSummary.rejected}</p>
            </div>
            <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
              <p className="text-2xs uppercase tracking-wider text-slate-500">Risk Pending</p>
              <p className="text-lg font-bold text-cyan-300 mt-1">{withdrawalSummary.risk_pending_review ?? 0}</p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white inline-flex items-center gap-2">
                <ShieldAlert size={16} className="text-cyan-300" />
                Risk Review Queue
              </h2>
              <p className="text-xs text-slate-500">
                Pending {riskSummary.pending_review} • Approved {riskSummary.approved} • Rejected {riskSummary.rejected}
              </p>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full min-w-[760px]">
                  <tbody>
                    <SkeletonTableRows rows={5} cols={6} />
                  </tbody>
                </table>
              </div>
            ) : riskQueue.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No pending risk reviews.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px]">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">User</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Type</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Score</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Level</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Created</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {riskQueue.map((review) => (
                      <tr key={review.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                        <td className="px-5 py-3">
                          <p className="text-sm text-white">{review.user?.username ?? 'Unknown'}</p>
                          <p className="text-2xs text-slate-500">{review.user?.email ?? '—'}</p>
                        </td>
                        <td className="px-5 py-3 text-sm text-slate-300 capitalize">{review.risk_type.replace('_', ' ')}</td>
                        <td className="px-5 py-3 text-right text-sm font-bold text-white">{review.score}</td>
                        <td className="px-5 py-3 text-right text-sm">
                          <span className={`capitalize ${
                            review.risk_level === 'critical'
                              ? 'text-danger-400'
                              : review.risk_level === 'high'
                                ? 'text-warning-400'
                                : review.risk_level === 'medium'
                                  ? 'text-cyan-300'
                                  : 'text-success-400'
                          }`}>
                            {review.risk_level}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(review.created_at)}</td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex gap-2">
                            <Button
                              size="xs"
                              variant="secondary"
                              loading={riskDecisionId === review.id}
                              onClick={() => handleRiskDecision(review, 'approved')}
                            >
                              Approve
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              loading={riskDecisionId === review.id}
                              onClick={() => handleRiskDecision(review, 'rejected')}
                            >
                              Reject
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {tiles.map((item) => (
            <Card key={item.label}>
              <CardBody className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-gold-500/10 text-gold-400 flex items-center justify-center">
                  <BarChart3 size={18} />
                </div>
                <div>
                  <p className="text-lg font-bold text-white">{formatCurrency(item.value)}</p>
                  <p className="text-2xs uppercase tracking-wider text-slate-500">{item.label}</p>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">Recent Transactions</h2>
              <p className="text-xs text-slate-500">
                Total {summary.total_count} • Pending {summary.pending_count} • Failed {summary.failed_count}
              </p>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <tbody>
                    <SkeletonTableRows rows={7} cols={7} />
                  </tbody>
                </table>
              </div>
            ) : transactions.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No transactions available.</div>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Type</th>
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">User</th>
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Reference</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Amount</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Date</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((transaction) => (
                    <tr key={transaction.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                      <td className="px-5 py-3 text-sm text-slate-300 capitalize">{transaction.type.replace(/_/g, ' ')}</td>
                      <td className="px-5 py-3">
                        <p className="text-sm text-white">{transaction.user_username}</p>
                        <p className="text-2xs text-slate-500">{transaction.user_email}</p>
                      </td>
                      <td className="px-5 py-3 text-sm text-slate-300">
                        <p>{transaction.external_reference || '—'}</p>
                        <p className="text-2xs text-slate-500 truncate max-w-[260px]">{transaction.description}</p>
                        <div className="mt-1 flex flex-wrap gap-1 justify-start">
                          {transaction.invoice_number && (
                            <span className="text-[10px] uppercase tracking-wider text-cyan-300 border border-cyan-500/30 bg-cyan-500/10 rounded px-1.5 py-0.5">
                              {transaction.invoice_number}
                            </span>
                          )}
                          {transaction.promo_code && (
                            <span className="text-[10px] uppercase tracking-wider text-gold-300 border border-gold-500/30 bg-gold-500/10 rounded px-1.5 py-0.5">
                              {transaction.promo_code}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right text-sm font-bold text-white">{formatCurrency(transaction.amount)}</td>
                      <td className="px-5 py-3 text-right text-sm">
                        {transaction.status === 'success' && <span className="text-success-400">Success</span>}
                        {transaction.status === 'failed' && <span className="text-danger-400">Failed</span>}
                        {transaction.status === 'pending' && <span className="text-warning-400">Pending</span>}
                      </td>
                      <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(transaction.created_at)}</td>
                      <td className="px-5 py-3 text-right">
                        {transaction.status === 'pending' && transaction.type === 'deposit' ? (
                          <div className="inline-flex gap-2">
                            <Button
                              size="xs"
                              variant="secondary"
                              icon={<CheckCircle2 size={12} />}
                              loading={reconcilingId === transaction.id}
                              onClick={() => reconcilePendingTopup(transaction, 'success')}
                            >
                              Success
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              icon={<XCircle size={12} />}
                              loading={reconcilingId === transaction.id}
                              onClick={() => reconcilePendingTopup(transaction, 'failed')}
                            >
                              Fail
                            </Button>
                          </div>
                        ) : (
                          <span className="text-2xs text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">Withdrawal Requests</h2>
              <div className="w-52">
                <Select
                  label="Status"
                  value={withdrawalStatusFilter}
                  onChange={async (event) => {
                    const nextStatus = event.target.value;
                    setWithdrawalStatusFilter(nextStatus);
                    setLoading(true);
                    try {
                      await loadFinance(undefined, filters, nextStatus);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'pending', label: 'Pending' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'rejected', label: 'Rejected' },
                  ]}
                />
              </div>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full min-w-[760px]">
                  <tbody>
                    <SkeletonTableRows rows={6} cols={6} />
                  </tbody>
                </table>
              </div>
            ) : withdrawals.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No withdrawal requests available.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px]">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Player</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Amount</th>
                      <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Destination</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Risk</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Requested</th>
                      <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {withdrawals.map((withdrawal) => (
                      <tr key={withdrawal.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                        <td className="px-5 py-3">
                          <p className="text-sm text-white">{withdrawal.user.username}</p>
                          <p className="text-2xs text-slate-500">{withdrawal.user.email}</p>
                        </td>
                        <td className="px-5 py-3 text-right text-sm font-bold text-white">{formatCurrency(withdrawal.amount)}</td>
                        <td className="px-5 py-3 text-sm text-slate-300">
                          <p className="capitalize text-white">{withdrawal.payout_method ?? 'unknown'}</p>
                          <p className="text-2xs text-slate-500">{getWithdrawalDestination(withdrawal)}</p>
                        </td>
                        <td className="px-5 py-3 text-right text-sm">
                          {withdrawal.risk_review ? (
                            <span className={`capitalize ${
                              withdrawal.risk_review.risk_level === 'critical'
                                ? 'text-danger-400'
                                : withdrawal.risk_review.risk_level === 'high'
                                  ? 'text-warning-400'
                                  : withdrawal.risk_review.risk_level === 'medium'
                                    ? 'text-cyan-300'
                                    : 'text-success-400'
                            }`}>
                              {withdrawal.risk_review.risk_level}
                            </span>
                          ) : (
                            <span className="text-2xs text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right text-sm">
                          {withdrawal.status === 'approved' && <span className="text-success-400">Approved</span>}
                          {withdrawal.status === 'rejected' && <span className="text-danger-400">Rejected</span>}
                          {withdrawal.status === 'pending' && <span className="text-warning-400">Pending</span>}
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(withdrawal.requested_at)}</td>
                        <td className="px-5 py-3 text-right">
                          {withdrawal.status === 'pending' ? (
                            <div className="inline-flex gap-2">
                              <Button
                                size="xs"
                                variant="secondary"
                                loading={withdrawalActionId === withdrawal.id}
                                onClick={() => handleWithdrawalAction(withdrawal, 'approved')}
                              >
                                Approve
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                loading={withdrawalActionId === withdrawal.id}
                                onClick={() => handleWithdrawalAction(withdrawal, 'rejected')}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-2xs text-slate-500">—</span>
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
