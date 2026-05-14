import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownToLine,
  ArrowUpRight,
  CheckCircle,
  Download,
  FileText,
  Phone,
  ReceiptText,
  ShieldCheck,
  TicketPercent,
  Trophy,
  Wallet,
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { AccordionCard } from '../../components/ui/AccordionCard';
import { SkeletonStatCard, SkeletonTableRows, SkeletonAccordionRows } from '../../components/ui/Skeleton';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import {
  dashboardsApi,
  type PlayerWalletData,
  type PlayerWalletTransaction,
  type PlayerWithdrawalRecord,
} from '../../lib/api';
import { openCashfreeCheckout } from '../../lib/cashfree';
import { cardReveal, cardStagger } from '../../lib/motion';
import { formatCurrency } from '../../lib/utils';

function getTransactionLabel(type: PlayerWalletTransaction['type']) {
  switch (type) {
    case 'entry_fee':
      return 'Entry Fee';
    case 'tournament_collection':
      return 'Tournament Collection';
    case 'prize_payout':
      return 'Prize Payout';
    case 'wallet_debit':
      return 'Wallet Debit';
    case 'withdrawal':
      return 'Withdrawal';
    case 'deposit':
      return 'Deposit';
    case 'refund':
      return 'Refund';
    case 'referral_bonus':
      return 'Referral Bonus';
    case 'achievement_reward':
      return 'Achievement Reward';
    case 'promo_bonus':
      return 'Promo Bonus';
    default:
      return type;
  }
}

function getTransactionColor(type: PlayerWalletTransaction['type']) {
  if (type === 'entry_fee' || type === 'wallet_debit' || type === 'withdrawal') return 'text-danger-400';
  if (
    type === 'prize_payout'
    || type === 'deposit'
    || type === 'refund'
    || type === 'referral_bonus'
    || type === 'achievement_reward'
    || type === 'promo_bonus'
    || type === 'tournament_collection'
  ) return 'text-success-400';
  return 'text-white';
}

function getWithdrawalStatusBadgeClass(status: PlayerWithdrawalRecord['status']) {
  if (status === 'approved') return 'bg-success-500/15 text-success-400 border border-success-500/30';
  if (status === 'rejected') return 'bg-danger-500/15 text-danger-400 border border-danger-500/30';
  return 'bg-warning-500/15 text-warning-400 border border-warning-500/30';
}

function parseRupeeInputToPaise(value: string) {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRupeeAmount(amount: number) {
  const value = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `₹${value.toLocaleString('en-IN')}`;
}

const DEFAULT_WITHDRAWAL_LIMITS = {
  min_per_request: 30000,
  max_per_request: 1000000,
  max_daily_amount: 1000000,
  max_daily_attempts: 3,
  used_today: 0,
  remaining_today: 1000000,
  attempts_used_today: 0,
  remaining_attempts_today: 3,
  has_pending_request: false,
};

function getWithdrawalDestinationText(withdrawal: PlayerWithdrawalRecord) {
  const destination = withdrawal.payout_destination;
  if (!destination) return 'Destination not provided';
  if (destination.method === 'upi') {
    return destination.upi_id_masked || destination.upi_id || 'UPI destination';
  }
  const account = destination.bank_account_number_masked || destination.bank_account_number || 'Bank account';
  const ifsc = destination.bank_ifsc ? ` • ${destination.bank_ifsc}` : '';
  return `${account}${ifsc}`;
}

export function PlayerWalletPage() {
  const { refreshProfile } = useAuth();
  const { settings: siteSettings } = useSiteSettings();
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PlayerWalletData | null>(null);
  const [topupAmount, setTopupAmount] = useState('300');
  const [topupPromoCode, setTopupPromoCode] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('300');
  const [topupLoading, setTopupLoading] = useState(false);
  const [withdrawLoading, setWithdrawLoading] = useState(false);
  const [withdrawMethod, setWithdrawMethod] = useState<'upi' | 'bank'>('upi');
  const [withdrawUpiId, setWithdrawUpiId] = useState('');
  const [withdrawBankAccountName, setWithdrawBankAccountName] = useState('');
  const [withdrawBankAccountNumber, setWithdrawBankAccountNumber] = useState('');
  const [withdrawBankIfsc, setWithdrawBankIfsc] = useState('');

  // Phone OTP state (for KYC-off mode)
  const [phoneOtpStep, setPhoneOtpStep] = useState<'idle' | 'sending' | 'pending' | 'verifying' | 'verified'>('idle');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneSessionId, setPhoneSessionId] = useState<string | null>(null);

  const phoneOtpSupported = Boolean(data?.phone_otp_supported);
  const withdrawalOtpVerificationEnabled = Boolean(data?.withdrawal_otp_verification_enabled);
  const isPhoneOtpGateRequired =
    !data?.kyc_enabled && withdrawalOtpVerificationEnabled && phoneOtpSupported;
  const isPhoneVerified = phoneOtpStep === 'verified' || Boolean(data?.phone_verified);
  const effectivePhoneSessionId = phoneSessionId ?? data?.phone_verification_session_id ?? null;

  const loadWallet = async (activeRef?: { active: boolean }) => {
    const response = await dashboardsApi.playerWallet();
    if (!activeRef || activeRef.active) {
      setData(response);
    }
  };

  useEffect(() => {
    const activeRef = { active: true };
    const load = async () => {
      try {
        await loadWallet(activeRef);
      } finally {
        if (activeRef.active) setLoading(false);
      }
    };

    load();
    return () => {
      activeRef.active = false;
    };
  }, []);

  useEffect(() => {
    if (data?.kyc_enabled) return;
    if (data?.phone_verified) {
      setPhoneOtpStep((prev) => (prev === 'verified' ? prev : 'verified'));
      if (data.phone_verification_session_id) {
        setPhoneSessionId((prev) => prev ?? data.phone_verification_session_id ?? null);
      }
    }
  }, [data?.kyc_enabled, data?.phone_verified, data?.phone_verification_session_id]);

  const handleWalletTopup = async () => {
    const amount = Number.parseInt(topupAmount, 10);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify('warning', 'Invalid amount', 'Enter a valid top-up amount in rupees.');
      return;
    }

    setTopupLoading(true);
    let transactionId: string | null = null;
    try {
      const order = await dashboardsApi.createWalletTopupOrder(amount, topupPromoCode.trim());
      if (!order.transaction_id || !order.order_id || !order.payment_session_id) {
        throw new Error('Wallet top-up order could not be created.');
      }
      transactionId = order.transaction_id;

      await openCashfreeCheckout({
        paymentSessionId: order.payment_session_id,
        orderId: order.order_id,
      });

      let verification: Awaited<ReturnType<typeof dashboardsApi.verifyWalletTopup>> | null = null;
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          verification = await dashboardsApi.verifyWalletTopup({
            transaction_id: order.transaction_id,
            cashfree_order_id: order.order_id,
          });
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
      if (!verification) {
        throw (lastError instanceof Error ? lastError : new Error('Payment verification failed'));
      }

      await Promise.all([loadWallet(), refreshProfile()]);
      const invoiceText = verification.invoice_number
        ? ` Invoice ${verification.invoice_number} has been emailed.`
        : '';
      const promoText = verification.promo
        ? ` Promo ${verification.promo.code} applied${verification.promo.bonus_amount > 0 ? ` with ₹${verification.promo.bonus_amount} bonus` : ''}.`
        : '';
      notify(
        'success',
        'Wallet updated',
        `₹${order.base_amount} credited. Total paid ₹${order.total_amount}.${promoText}${invoiceText}`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to complete wallet top-up';
      if (transactionId && !/already verified/i.test(message)) {
        try {
          await dashboardsApi.markWalletTopupFailed({ transaction_id: transactionId, reason: message });
        } catch {
          // ignore secondary update failures
        }
      }
      notify('warning', 'Top-up failed', message);
    } finally {
      setTopupLoading(false);
    }
  };

  const summary = data?.summary ?? {
    prize_total: 0,
    entry_total: 0,
    deposit_total: 0,
    referral_total: 0,
  };

  const transactions = data?.transactions ?? [];
  const parsedTopup = Number.parseInt(topupAmount, 10);
  const topupBase = Number.isFinite(parsedTopup) && parsedTopup > 0 ? parsedTopup : 0;
  const gstPercent = siteSettings.gst_enabled ? Number(siteSettings.gst_percentage || 0) : 0;
  const topupFee = Math.round(topupBase * (gstPercent / 100));
  const topupGrandTotal = topupBase + topupFee;
  const withdrawals = data?.withdrawals ?? [];
  const winningHistory = data?.winning_history ?? [];
  const withdrawalLimits = useMemo(
    () => data?.withdrawal_limits ?? DEFAULT_WITHDRAWAL_LIMITS,
    [data?.withdrawal_limits]
  );

  const withdrawPaise = parseRupeeInputToPaise(withdrawAmount);

  const withdrawalDisableReason = useMemo(() => {
    if (withdrawalLimits.has_pending_request) return 'You already have a pending withdrawal request.';
    if (withdrawalLimits.remaining_attempts_today <= 0) return 'You reached 3 withdrawals for today.';
    if (withdrawPaise < withdrawalLimits.min_per_request) return 'Minimum withdrawal is ₹300.';
    if (withdrawPaise > withdrawalLimits.max_per_request) return 'Maximum withdrawal per request is ₹10,000.';
    if (withdrawPaise > withdrawalLimits.remaining_today) return 'Amount exceeds today\'s remaining withdrawal limit.';
    if (withdrawPaise > (data?.winning_balance ?? 0)) return 'Insufficient winning balance.';
    if (isPhoneOtpGateRequired && !isPhoneVerified) {
      return 'Verify your phone number with OTP before requesting withdrawal.';
    }
    // UPI is always required (it's the only option in KYC-off mode)
    const upi = withdrawUpiId.trim();
    if (!upi) return 'Enter your UPI ID for payout.';
    if (!/^[A-Za-z0-9.\-_]{2,}@[A-Za-z]{2,}$/.test(upi)) return 'Enter a valid UPI ID (example: name@bank).';
    if (data?.kyc_enabled && withdrawMethod === 'bank') {
      if (!withdrawBankAccountName.trim()) return 'Enter account holder name.';
      const bankAccount = withdrawBankAccountNumber.trim().replace(/\s+/g, '');
      if (!/^\d{9,18}$/.test(bankAccount)) return 'Enter a valid bank account number (9-18 digits).';
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(withdrawBankIfsc.trim().toUpperCase())) return 'Enter a valid IFSC code.';
    }
    return null;
  }, [
    withdrawPaise,
    withdrawalLimits,
    data?.winning_balance,
    data?.kyc_enabled,
    withdrawMethod,
    withdrawUpiId,
    isPhoneOtpGateRequired,
    isPhoneVerified,
    withdrawBankAccountName,
    withdrawBankAccountNumber,
    withdrawBankIfsc,
  ]);

  const handleRequestWithdrawal = async () => {
    if (withdrawalDisableReason) {
      notify('warning', 'Withdrawal blocked', withdrawalDisableReason);
      return;
    }

    setWithdrawLoading(true);
    try {
      const response = await dashboardsApi.requestWithdrawal({
        amount: withdrawPaise,
        payout_method: withdrawMethod,
        upi_id: withdrawMethod === 'upi' ? withdrawUpiId.trim() : undefined,
        bank_account_name: withdrawMethod === 'bank' ? withdrawBankAccountName.trim() : undefined,
        bank_account_number: withdrawMethod === 'bank' ? withdrawBankAccountNumber.trim().replace(/\s+/g, '') : undefined,
        bank_ifsc: withdrawMethod === 'bank' ? withdrawBankIfsc.trim().toUpperCase() : undefined,
        phone_session_id: isPhoneOtpGateRequired ? effectivePhoneSessionId ?? undefined : undefined,
      });
      notify('success', 'Withdrawal requested', response.detail);
      await Promise.all([loadWallet(), refreshProfile()]);
    } catch (error) {
      notify('warning', 'Withdrawal failed', error instanceof Error ? error.message : 'Unable to request withdrawal');
    } finally {
      setWithdrawLoading(false);
    }
  };

  const handlePhoneOTPRequest = async () => {
    const phone = phoneNumber.trim();
    if (!/^\d{10}$/.test(phone)) {
      notify('warning', 'Invalid number', 'Enter a valid 10-digit mobile number.');
      return;
    }
    setPhoneOtpStep('sending');
    try {
      const result = await dashboardsApi.phoneOTPRequest(phone);
      setPhoneSessionId(result.session_id);
      setPhoneOtpStep('pending');
      notify('success', 'OTP sent', `A verification code has been sent to ${phone}.`);
    } catch (error) {
      setPhoneOtpStep('idle');
      notify('warning', 'OTP send failed', error instanceof Error ? error.message : 'Unable to send OTP.');
    }
  };

  const handlePhoneOTPVerify = async () => {
    const otp = phoneOtp.trim();
    if (!/^\d{4,6}$/.test(otp)) {
      notify('warning', 'Invalid OTP', 'Enter the 4-6 digit OTP you received.');
      return;
    }
    setPhoneOtpStep('verifying');
    try {
      let sessionId = effectivePhoneSessionId;
      if (!sessionId) {
        const status = await dashboardsApi.phoneVerificationStatus();
        sessionId = status.session?.id ?? null;
      }
      if (!sessionId) throw new Error('No active OTP session found. Please request a new OTP.');
      const result = await dashboardsApi.phoneOTPVerify(sessionId, otp);
      if (result.verified) {
        setPhoneSessionId(result.session_id);
        setPhoneOtpStep('verified');
        notify('success', 'Phone verified', 'Your phone number has been verified. You can now request withdrawal.');
      } else {
        setPhoneOtpStep('pending');
        notify('warning', 'Incorrect OTP', 'The code you entered is wrong. Please try again.');
      }
    } catch (error) {
      setPhoneOtpStep('pending');
      notify('warning', 'Verification failed', error instanceof Error ? error.message : 'Unable to verify OTP.');
    }
  };

  return (
    <PageShell variant="dashboard">
      <motion.div
        className="space-y-6"
        variants={cardStagger}
        initial="initial"
        animate="animate"
      >
        <motion.div variants={cardReveal}>
          <h1 className="font-display text-3xl font-bold text-white">Wallet</h1>
          <p className="text-slate-400 text-sm mt-1">Monitor balance, winnings, and transaction history</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon={<Download size={15} />}
              onClick={() => window.open(dashboardsApi.walletStatementUrl('csv'), '_blank', 'noopener,noreferrer')}
            >
              Statement CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon={<FileText size={15} />}
              onClick={() => window.open(dashboardsApi.walletStatementUrl('pdf'), '_blank', 'noopener,noreferrer')}
            >
              Statement PDF
            </Button>
          </div>
        </motion.div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonStatCard key={i} />)}
          </div>
        ) : (
        <motion.div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" variants={cardStagger}>
          <motion.div variants={cardReveal}>
          <Card>
            <CardBody>
              <div className="flex items-center gap-2 text-slate-500 text-xs uppercase tracking-wider">
                <Wallet size={14} />
                Total Balance
              </div>
              <p className="font-display text-2xl font-bold text-white mt-1">
                {formatCurrency(data?.wallet_balance ?? 0)}
              </p>
            </CardBody>
          </Card>
          </motion.div>
          <motion.div variants={cardReveal}>
          <Card>
            <CardBody>
              <div className="flex items-center gap-2 text-slate-500 text-xs uppercase tracking-wider">
                <ArrowDownToLine size={14} />
                Deposit Balance
              </div>
              <p className="font-display text-2xl font-bold text-cyan-300 mt-1">{formatCurrency(data?.deposit_balance ?? 0)}</p>
            </CardBody>
          </Card>
          </motion.div>
          <motion.div variants={cardReveal}>
          <Card>
            <CardBody>
              <div className="flex items-center gap-2 text-slate-500 text-xs uppercase tracking-wider">
                <Trophy size={14} />
                Winning Balance
              </div>
              <p className="font-display text-2xl font-bold text-gold-400 mt-1">{formatCurrency(data?.winning_balance ?? 0)}</p>
            </CardBody>
          </Card>
          </motion.div>
          <motion.div variants={cardReveal}>
          <Card>
            <CardBody>
              <div className="flex items-center gap-2 text-slate-500 text-xs uppercase tracking-wider">
                <ArrowUpRight size={14} />
                Entry Spent
              </div>
              <p className="font-display text-2xl font-bold text-danger-400 mt-1">{formatCurrency(summary.entry_total)}</p>
            </CardBody>
          </Card>
          </motion.div>
        </motion.div>
        )}

        <motion.div variants={cardReveal}>
        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Add Money</h2>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <div className="flex-1">
                <Input
                  label="Top-up Amount (₹)"
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  value={topupAmount}
                  onChange={(event) => setTopupAmount(event.target.value)}
                  placeholder="500"
                />
              </div>
              <div className="flex-1">
                <Input
                  label="Promo Code"
                  value={topupPromoCode}
                  onChange={(event) => setTopupPromoCode(event.target.value.toUpperCase())}
                  placeholder="FIRSTTOPUP"
                  icon={<TicketPercent size={16} />}
                  hint="Optional wallet top-up or first top-up promo."
                />
              </div>
              <Button
                onClick={handleWalletTopup}
                loading={topupLoading}
                disabled={data?.topup_enabled === false}
              >
                {data?.topup_enabled === false ? 'Top-up unavailable' : 'Add Money via Cashfree'}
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
        </motion.div>

        <motion.div variants={cardReveal}>
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-white">Withdraw Winnings</h2>
              {data?.kyc_enabled ? (
                <span className="text-2xs uppercase tracking-wider px-2 py-0.5 rounded-full border border-cyan-500/40 text-cyan-400 bg-cyan-500/10">
                  KYC Required
                </span>
              ) : (
                <span className="text-2xs uppercase tracking-wider px-2 py-0.5 rounded-full border border-slate-600 text-slate-400 bg-slate-700/30">
                  {isPhoneOtpGateRequired ? 'Phone OTP' : 'Direct UPI'}
                </span>
              )}
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-[0.14em] text-slate-500">Available Winning</p>
                <p className="text-lg font-bold text-gold-400 mt-1">{formatCurrency(data?.winning_balance ?? 0)}</p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-[0.14em] text-slate-500">Daily Usage</p>
                <p className="text-sm font-semibold text-white mt-1">
                  {formatCurrency(withdrawalLimits.used_today)} / {formatCurrency(withdrawalLimits.max_daily_amount)}
                </p>
              </div>
              <div className="rounded-lg border border-arena-border bg-arena-bg/60 p-3">
                <p className="text-2xs uppercase tracking-[0.14em] text-slate-500">Withdrawals Today</p>
                <p className="text-sm font-semibold text-white mt-1">
                  {withdrawalLimits.attempts_used_today} / {withdrawalLimits.max_daily_attempts}
                </p>
              </div>
            </div>

            {/* KYC-ON: full KYC gate */}
            {data?.kyc_enabled && !data.kyc_verified && (
              <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-4 flex items-start gap-3">
                <ShieldCheck size={20} className="text-warning-400 mt-0.5 shrink-0" />
                <div className="space-y-2">
                  <p className="text-sm text-warning-300 font-semibold">KYC Verification Required</p>
                  <p className="text-xs text-slate-400">
                    You must complete PAN and Aadhaar verification before you can withdraw winnings.
                    {data.kyc_status && ` Current status: ${data.kyc_status}.`}
                  </p>
                  <Button onClick={() => window.location.href = '/dashboard/kyc'}>
                    Complete KYC Verification
                  </Button>
                </div>
              </div>
            )}

            {/* KYC-OFF: phone OTP gate */}
            {isPhoneOtpGateRequired && data?.phone_verification_required && !isPhoneVerified && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Phone size={18} className="text-cyan-400" />
                  <p className="text-sm text-cyan-300 font-semibold">Verify Your Phone Number</p>
                </div>
                <p className="text-xs text-slate-400">
                  A one-time OTP will be sent to your mobile number to confirm your identity before withdrawal.
                </p>
                {phoneOtpStep === 'idle' || phoneOtpStep === 'sending' ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                    <div className="flex-1">
                      <Input
                        label="Mobile Number"
                        type="tel"
                        placeholder="10-digit number"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        maxLength={10}
                      />
                    </div>
                    <Button
                      onClick={handlePhoneOTPRequest}
                      loading={phoneOtpStep === 'sending'}
                    >
                      Send OTP
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                    <div className="flex-1">
                      <Input
                        label="Enter OTP"
                        type="text"
                        inputMode="numeric"
                        placeholder="4-6 digit code"
                        value={phoneOtp}
                        onChange={(e) => setPhoneOtp(e.target.value)}
                        maxLength={6}
                        hint={`OTP sent to ${phoneNumber}`}
                      />
                    </div>
                    <Button
                      onClick={handlePhoneOTPVerify}
                      loading={phoneOtpStep === 'verifying'}
                    >
                      Verify OTP
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => { setPhoneOtpStep('idle'); setPhoneOtp(''); }}
                    >
                      Resend
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Phone verified banner */}
            {isPhoneOtpGateRequired && isPhoneVerified && (
              <div className="rounded-xl border border-success-500/30 bg-success-500/10 p-3 flex items-center gap-2">
                <CheckCircle size={16} className="text-success-400" />
                <p className="text-sm text-success-300">Phone number verified. You can now submit your withdrawal request below.</p>
              </div>
            )}

            {!data?.kyc_enabled && withdrawalOtpVerificationEnabled && !phoneOtpSupported && (
              <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-3">
                <p className="text-xs text-warning-300">
                  Phone OTP verification is currently unavailable. You can still submit a UPI withdrawal request directly for admin review.
                </p>
              </div>
            )}

            {/* Admin UPI info (KYC-off) */}
            {!data?.kyc_enabled && data?.admin_upi && (
              <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-3 space-y-1">
                <p className="text-2xs uppercase tracking-wider text-slate-500">Withdrawal Info</p>
                <p className="text-xs text-slate-400">
                  Your withdrawal request will be reviewed by the admin. Winnings will be transferred to your UPI ID manually within 24 hours.
                </p>
                <p className="text-xs text-slate-500">
                  Admin UPI: <span className="text-cyan-300 font-mono">{data.admin_upi}</span>
                </p>
              </div>
            )}

            {/* Withdrawal form — shown when gate is passed */}
            {(data?.kyc_enabled ? data.kyc_verified : (!isPhoneOtpGateRequired || isPhoneVerified)) && (
              <>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                  <div className="flex-1">
                    <Input
                      label="Withdrawal Amount (₹)"
                      type="number"
                      min={300}
                      max={10000}
                      step={1}
                      value={withdrawAmount}
                      onChange={(event) => setWithdrawAmount(event.target.value)}
                      placeholder="300"
                      hint="Allowed per request: ₹300 to ₹10,000"
                    />
                  </div>
                  {data?.kyc_enabled && (
                    <div className="w-full sm:w-56">
                      <Select
                        label="Payout Method"
                        value={withdrawMethod}
                        onChange={(event) => setWithdrawMethod(event.target.value as 'upi' | 'bank')}
                        options={[
                          { value: 'upi', label: 'UPI' },
                          { value: 'bank', label: 'Bank Account' },
                        ]}
                      />
                    </div>
                  )}
                </div>

                {(!data?.kyc_enabled || withdrawMethod === 'upi') && (
                  <Input
                    label="Your UPI ID"
                    placeholder="example@okaxis"
                    value={withdrawUpiId}
                    onChange={(event) => setWithdrawUpiId(event.target.value)}
                    hint={data?.kyc_enabled ? 'Approved withdrawals will be sent to this UPI ID.' : 'Enter your UPI ID to process your withdrawal.'}
                  />
                )}

                {data?.kyc_enabled && withdrawMethod === 'bank' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <Input
                      label="Account Holder Name"
                      placeholder="Name as per bank"
                      value={withdrawBankAccountName}
                      onChange={(event) => setWithdrawBankAccountName(event.target.value)}
                    />
                    <Input
                      label="Account Number"
                      placeholder="9-18 digits"
                      value={withdrawBankAccountNumber}
                      onChange={(event) => setWithdrawBankAccountNumber(event.target.value)}
                    />
                    <Input
                      label="IFSC Code"
                      placeholder="HDFC0001234"
                      value={withdrawBankIfsc}
                      onChange={(event) => setWithdrawBankIfsc(event.target.value.toUpperCase())}
                    />
                  </div>
                )}

                <div className="flex items-stretch sm:items-end gap-3">
                  <Button
                    onClick={handleRequestWithdrawal}
                    loading={withdrawLoading}
                    disabled={Boolean(withdrawalDisableReason)}
                    title={withdrawalDisableReason ?? ''}
                  >
                    Request Withdrawal
                  </Button>
                </div>

                <p className="text-xs text-slate-500">
                  {formatCurrency(withdrawalLimits.remaining_today)} remaining today • {withdrawalLimits.remaining_attempts_today} withdrawal attempts left
                </p>
                {withdrawalDisableReason && (
                  <p className="text-xs text-warning-400">{withdrawalDisableReason}</p>
                )}
              </>
            )}
          </CardBody>
        </Card>
        </motion.div>

        <motion.div variants={cardReveal}>
        <AccordionCard
          title={<h2 className="font-display text-lg font-bold text-white">Withdrawal History</h2>}
          headerRight={<span className="text-xs text-slate-500">Latest {withdrawals.length} requests</span>}
          bodyClassName="p-0"
        >
            {loading ? (
              <SkeletonTableRows rows={4} cols={4} />
            ) : withdrawals.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No withdrawals yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px]">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Request</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Amount</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Status</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Updated</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {withdrawals.map((item) => (
                      <tr key={item.id} className="border-b border-arena-border/50 last:border-0">
                        <td className="px-5 py-3 text-sm text-slate-300">
                          <p className="text-white font-semibold">WD-{item.id.slice(0, 8).toUpperCase()}</p>
                          <p className="text-2xs text-slate-500 mt-0.5">
                            Requested: {formatDateTime(item.requested_at)}
                          </p>
                          <p className="text-2xs text-cyan-300 mt-0.5">
                            {item.payout_method === 'bank' ? 'Bank' : item.payout_method === 'upi' ? 'UPI' : 'Unknown'} • {getWithdrawalDestinationText(item)}
                          </p>
                          {item.reason && <p className="text-2xs text-danger-300 mt-1">{item.reason}</p>}
                        </td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-white">
                          {formatCurrency(item.amount)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span className={`inline-flex px-2 py-1 rounded-md text-2xs uppercase tracking-wider ${getWithdrawalStatusBadgeClass(item.status)}`}>
                            {item.status}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-400">
                          {formatDateTime(item.processed_at ?? item.requested_at)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {item.receipt_download_url ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              icon={<ReceiptText size={12} />}
                              onClick={() => window.open(dashboardsApi.withdrawalReceiptUrl(item.id), '_blank', 'noopener,noreferrer')}
                            >
                              PDF
                            </Button>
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
        </AccordionCard>
        </motion.div>

        <motion.div variants={cardReveal}>
        <AccordionCard
          title={<h2 className="font-display text-lg font-bold text-white">Winning Timeline</h2>}
          headerRight={<span className="text-xs text-slate-500">Latest {winningHistory.length} rewards</span>}
          bodyClassName="p-0"
        >
            {loading ? (
              <SkeletonAccordionRows rows={4} />
            ) : winningHistory.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No winning rewards credited yet.</div>
            ) : (
              <div className="divide-y divide-arena-border/50">
                {winningHistory.map((reward) => (
                  <div key={reward.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm text-white font-semibold">
                        {reward.tournament?.title ?? 'Tournament Reward'}
                      </p>
                      <p className="text-2xs text-slate-500 mt-0.5">
                        Position {reward.position ?? '-'} • {formatDateTime(reward.created_at)}
                      </p>
                    </div>
                    <p className="text-sm font-bold text-success-400">
                      +{formatCurrency(reward.amount)}
                    </p>
                  </div>
                ))}
              </div>
            )}
        </AccordionCard>
        </motion.div>

        <motion.div variants={cardReveal}>
        <AccordionCard
          title={<h2 className="font-display text-lg font-bold text-white">Transaction History</h2>}
          headerRight={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                size="xs"
                variant="secondary"
                icon={<Download size={12} />}
                onClick={() => window.open(dashboardsApi.walletStatementUrl('csv'), '_blank', 'noopener,noreferrer')}
              >
                CSV
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                icon={<FileText size={12} />}
                onClick={() => window.open(dashboardsApi.walletStatementUrl('pdf'), '_blank', 'noopener,noreferrer')}
              >
                PDF
              </Button>
            </div>
          }
          bodyClassName="p-0"
        >
            {loading ? (
              <SkeletonTableRows rows={5} cols={4} />
            ) : transactions.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No wallet transactions yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px]">
                  <thead>
                    <tr className="border-b border-arena-border">
                      <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Type</th>
                      <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Description</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Amount</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Time</th>
                      <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-5 py-3">Invoice</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((transaction) => (
                      <tr key={transaction.id} className="border-b border-arena-border/50 last:border-0">
                        <td className="px-5 py-3 text-sm text-white font-semibold">
                          <div className="flex items-center gap-2">
                            {transaction.type === 'deposit' ? <ArrowDownToLine size={14} className="text-cyan-400" /> : <Wallet size={14} className="text-slate-500" />}
                            {getTransactionLabel(transaction.type)}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-sm text-slate-300">
                          <p>{transaction.description}</p>
                          {transaction.tournament && (
                            <p className="text-2xs text-slate-500 mt-0.5">Tournament: {transaction.tournament.title}</p>
                          )}
                          {transaction.invoice_number && (
                            <p className="text-2xs text-cyan-300 mt-0.5">Invoice: {transaction.invoice_number}</p>
                          )}
                        </td>
                        <td className={`px-5 py-3 text-right text-sm font-semibold ${getTransactionColor(transaction.type)}`}>
                          {(transaction.type === 'entry_fee' || transaction.type === 'wallet_debit' || transaction.type === 'withdrawal') ? '-' : '+'}
                          {formatCurrency(Math.abs(transaction.amount))}
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-400">{formatDateTime(transaction.created_at)}</td>
                        <td className="px-5 py-3 text-right">
                          {transaction.invoice_download_url || transaction.invoice_number ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              icon={<FileText size={12} />}
                              onClick={() => window.open(dashboardsApi.transactionInvoiceUrl(transaction.id), '_blank', 'noopener,noreferrer')}
                            >
                              PDF
                            </Button>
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
        </AccordionCard>
        </motion.div>
      </motion.div>
    </PageShell>
  );
}
