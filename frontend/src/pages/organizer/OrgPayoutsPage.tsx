import { useEffect, useState } from 'react';
import { CreditCard, ReceiptIndianRupee, Wallet } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { dashboardsApi, type OrganizerFinanceData } from '../../lib/api';
import { openCashfreeCheckout } from '../../lib/cashfree';
import { formatCurrency } from '../../lib/utils';

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN');
}

function formatRupeeAmount(amount: number) {
  const value = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `₹${value.toLocaleString('en-IN')}`;
}

function statusBadge(status: 'pending' | 'success' | 'failed') {
  if (status === 'success') return <Badge variant="success" size="sm">Success</Badge>;
  if (status === 'failed') return <Badge variant="danger" size="sm">Failed</Badge>;
  return <Badge variant="warning" size="sm">Pending</Badge>;
}

export function OrgPayoutsPage() {
  const { refreshProfile } = useAuth();
  const { settings: siteSettings } = useSiteSettings();
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<OrganizerFinanceData | null>(null);
  const [topupAmount, setTopupAmount] = useState('1000');
  const [topupLoading, setTopupLoading] = useState(false);

  const loadFinance = async (activeRef?: { active: boolean }) => {
    const response = await dashboardsApi.organizerFinance();
    if (!activeRef || activeRef.active) {
      setData(response);
    }
  };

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
  }, []);

  const handleWalletTopup = async () => {
    const amount = Number.parseInt(topupAmount, 10);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify('warning', 'Invalid amount', 'Enter a valid wallet top-up amount.');
      return;
    }

    setTopupLoading(true);
    let transactionId: string | null = null;
    try {
      const order = await dashboardsApi.createWalletTopupOrder(amount);
      if (!order.transaction_id || !order.order_id || !order.payment_session_id) {
        throw new Error('Wallet top-up order could not be created.');
      }
      transactionId = order.transaction_id;
      await openCashfreeCheckout({
        paymentSessionId: order.payment_session_id,
        orderId: order.order_id,
      });

      let verified = false;
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          await dashboardsApi.verifyWalletTopup({
            transaction_id: order.transaction_id,
            cashfree_order_id: order.order_id,
          });
          verified = true;
          break;
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : 'Payment verification failed';
          if (!/not captured|verifying|try again/i.test(message) || attempt === 4) {
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }
      if (!verified) {
        throw (lastError instanceof Error ? lastError : new Error('Payment verification failed'));
      }

      await Promise.all([loadFinance(), refreshProfile()]);
      notify(
        'success',
        'Wallet funded',
        `₹${order.base_amount} credited. Total paid ₹${order.total_amount}.`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to top up organizer wallet';
      if (transactionId && !/already verified/i.test(message)) {
        try {
          await dashboardsApi.markWalletTopupFailed({ transaction_id: transactionId, reason: message });
        } catch {
          // no-op
        }
      }
      notify('warning', 'Top-up failed', message);
    } finally {
      setTopupLoading(false);
    }
  };

  const summary = data?.summary ?? {
    wallet_balance: 0,
    participant_collections: 0,
    wallet_topups: 0,
    wallet_debits: 0,
    payouts_successful: 0,
    payouts_pending: 0,
    refunds_issued: 0,
  };

  const participantPayments = data?.participant_payments ?? [];
  const payoutTransactions = data?.payouts ?? [];
  const walletTransactions = data?.wallet_transactions ?? [];
  const parsedTopup = Number.parseInt(topupAmount, 10);
  const topupBase = Number.isFinite(parsedTopup) && parsedTopup > 0 ? parsedTopup : 0;
  const gstPercent = siteSettings.gst_enabled ? Number(siteSettings.gst_percentage || 0) : 0;
  const topupFee = Math.round(topupBase * (gstPercent / 100));
  const topupGrandTotal = topupBase + topupFee;

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Payouts & Payments</h1>
          <p className="text-slate-400 text-sm mt-1">Track participant payments, payouts, and organizer wallet ledger</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Wallet Balance</p>
              <p className="font-display text-2xl text-white font-bold mt-1">{formatCurrency(summary.wallet_balance)}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Participant Collections</p>
              <p className="font-display text-2xl text-gold-400 font-bold mt-1">{formatCurrency(summary.participant_collections)}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Payouts Successful</p>
              <p className="font-display text-2xl text-success-400 font-bold mt-1">{formatCurrency(summary.payouts_successful)}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs text-slate-500 uppercase tracking-wider">Payouts Pending</p>
              <p className="font-display text-2xl text-warning-400 font-bold mt-1">{formatCurrency(summary.payouts_pending)}</p>
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Wallet size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Add Money to Organizer Wallet</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <div className="flex-1">
                <Input
                  label="Amount (₹)"
                  type="number"
                  min={1}
                  max={100000}
                  value={topupAmount}
                  onChange={(event) => setTopupAmount(event.target.value)}
                  placeholder="1000"
                />
              </div>
              <Button onClick={handleWalletTopup} loading={topupLoading} icon={<ReceiptIndianRupee size={16} />}>
                Add via Cashfree
              </Button>
            </div>
            <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-3 space-y-2">
              <p className="text-2xs uppercase tracking-[0.16em] text-cyan-300">Pricing Summary</p>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">Original Amount</span>
                <span className="text-slate-200">{formatRupeeAmount(topupBase)}</span>
              </div>
              {topupFee > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">GST / Service Fee ({gstPercent}%)</span>
                  <span className="text-slate-200">{formatRupeeAmount(topupFee)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-sm border-t border-arena-border pt-2">
                <span className="text-slate-300 font-semibold">{topupFee > 0 ? 'Grand Total Payable' : 'Total Payable'}</span>
                <span className="text-gold-400 font-semibold">{formatRupeeAmount(topupGrandTotal)}</span>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <CreditCard size={18} className="text-cyan-400" />
              <h2 className="font-display text-lg font-bold text-white">Participant Payments</h2>
            </div>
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
            ) : participantPayments.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No participant payment records available.</div>
            ) : (
              <div className="arena-table-wrap"><table className="w-full">
                <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Player</th>
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Tournament</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Amount</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Status</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {participantPayments.map((record) => (
                    <tr key={record.id} className="border-b border-arena-border/50 last:border-0">
                      <td className="px-5 py-3">
                        <p className="text-sm text-white font-semibold">{record.player?.username ?? '—'}</p>
                        <p className="text-2xs text-slate-500">{record.player?.email ?? ''}</p>
                      </td>
                      <td className="px-5 py-3 text-sm text-slate-300">{record.tournament?.title ?? '—'}</td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-white">{formatCurrency(record.amount)}</td>
                      <td className="px-5 py-3 text-right">{statusBadge(record.status)}</td>
                      <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(record.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Wallet Ledger</h2>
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
            ) : walletTransactions.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No wallet transactions yet.</div>
            ) : (
              <div className="arena-table-wrap"><table className="w-full">
                <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Type</th>
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Description</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Amount</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Status</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {walletTransactions.map((record) => (
                    <tr key={record.id} className="border-b border-arena-border/50 last:border-0">
                      <td className="px-5 py-3 text-sm text-slate-300 capitalize">{(record.type || '—').replace(/_/g, ' ')}</td>
                      <td className="px-5 py-3 text-sm text-slate-300">{record.description}</td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-white">{formatCurrency(record.amount)}</td>
                      <td className="px-5 py-3 text-right">{statusBadge(record.status)}</td>
                      <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(record.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Prize Payout Transactions</h2>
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
            ) : payoutTransactions.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No payout records available.</div>
            ) : (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Winner</th>
                    <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Tournament</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Amount</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Status</th>
                    <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Time</th>
                  </tr>
                </thead>
                  <tbody>
                  {payoutTransactions.map((record) => (
                    <tr key={record.id} className="border-b border-arena-border/50 last:border-0">
                      <td className="px-5 py-3 text-sm text-white font-semibold">{record.winner?.username ?? '—'}</td>
                      <td className="px-5 py-3 text-sm text-slate-300">{record.tournament?.title ?? '—'}</td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-white">{formatCurrency(record.amount)}</td>
                      <td className="px-5 py-3 text-right">{statusBadge(record.status)}</td>
                      <td className="px-5 py-3 text-right text-sm text-slate-500">{formatDateTime(record.created_at)}</td>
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
