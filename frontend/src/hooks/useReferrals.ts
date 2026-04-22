import { useState, useEffect, useCallback } from 'react';
import { referralsApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { ReferralCode, Referral } from '../types/database';

interface UseReferralsReturn {
  referralCode: ReferralCode | null;
  referrals: Referral[];
  confirmedCount: number;
  pendingCount: number;
  loading: boolean;
  error: string | null;
  shareUrl: string;
  refresh: () => Promise<void>;
}

export function useReferrals(): UseReferralsReturn {
  const { user } = useAuth();
  const [referralCode, setReferralCode] = useState<ReferralCode | null>(null);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setReferralCode(null);
      setReferrals([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await referralsApi.overview();
      setReferralCode(data.referral_code);
      setReferrals(data.referrals);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load referrals');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmedCount = referrals.filter(
    (referral) => referral.status === 'confirmed' || referral.status === 'rewarded'
  ).length;

  const pendingCount = referrals.filter((referral) => referral.status === 'pending').length;

  const shareUrl = referralCode
    ? `${window.location.origin}/auth/player/register?ref=${referralCode.code}`
    : '';

  return {
    referralCode,
    referrals,
    confirmedCount,
    pendingCount,
    loading,
    error,
    shareUrl,
    refresh: load,
  };
}
