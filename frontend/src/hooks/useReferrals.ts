import { useState, useEffect, useCallback } from 'react';
import { referralsApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { ReferralCode, Referral, SeasonPassTier } from '../types/database';

interface UseReferralsReturn {
  referralCode: ReferralCode | null;
  referrals: Referral[];
  rewards: Array<{
    id: string;
    tier: SeasonPassTier;
    reward_amount: number;
    status: 'credited' | 'failed';
    cycle_index: number;
    required_invites: number;
    invites_count: number;
    metadata: Record<string, unknown>;
    claimed_at: string;
  }>;
  milestones: Array<{
    id: string;
    tier_number: number;
    required_referrals: number;
    reward_amount: number;
    title: string;
    description: string | null;
    is_active: boolean;
    created_at: string;
    claimed: boolean;
    claimed_at: string | null;
    status: 'completed' | 'active' | 'locked';
    cycle_index: number | null;
  }>;
  progress: {
    current_level: {
      id: string;
      tier_number: number;
      title: string;
      description: string | null;
    } | null;
    completed_invites: number;
    required_invites: number;
    remaining_invites: number;
    current_reward_amount: number;
    all_levels_completed: boolean;
    level_index: number;
  };
  summary: {
    total_invites: number;
    unique_successful_invites: number;
    pending_invites: number;
    invalid_invites: number;
    total_rewards_earned: number;
  };
  rules: {
    unique_signup_required: boolean;
    counting_note: string;
  };
  loading: boolean;
  error: string | null;
  shareUrl: string;
  refresh: () => Promise<void>;
}

export function useReferrals(): UseReferralsReturn {
  const { user } = useAuth();
  const [referralCode, setReferralCode] = useState<ReferralCode | null>(null);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [rewards, setRewards] = useState<UseReferralsReturn['rewards']>([]);
  const [milestones, setMilestones] = useState<UseReferralsReturn['milestones']>([]);
  const [progress, setProgress] = useState<UseReferralsReturn['progress']>({
    current_level: null,
    completed_invites: 0,
    required_invites: 0,
    remaining_invites: 0,
    current_reward_amount: 0,
    all_levels_completed: false,
    level_index: 0,
  });
  const [summary, setSummary] = useState<UseReferralsReturn['summary']>({
    total_invites: 0,
    unique_successful_invites: 0,
    pending_invites: 0,
    invalid_invites: 0,
    total_rewards_earned: 0,
  });
  const [rules, setRules] = useState<UseReferralsReturn['rules']>({
    unique_signup_required: true,
    counting_note: 'Only unique successful signups count.',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setReferralCode(null);
      setReferrals([]);
      setRewards([]);
      setMilestones([]);
      setProgress({
        current_level: null,
        completed_invites: 0,
        required_invites: 0,
        remaining_invites: 0,
        current_reward_amount: 0,
        all_levels_completed: false,
        level_index: 0,
      });
      setSummary({
        total_invites: 0,
        unique_successful_invites: 0,
        pending_invites: 0,
        invalid_invites: 0,
        total_rewards_earned: 0,
      });
      setRules({
        unique_signup_required: true,
        counting_note: 'Only unique successful signups count.',
      });
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await referralsApi.overview();
      setReferralCode(data.referral_code);
      setReferrals(data.referrals);
      setRewards(data.rewards);
      setMilestones(data.milestones);
      setProgress(data.progress);
      setSummary(data.summary);
      setRules(data.rules);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load referrals');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const shareUrl = referralCode
    ? `${window.location.origin}/auth/player/register?ref=${referralCode.code}`
    : '';

  return {
    referralCode,
    referrals,
    rewards,
    milestones,
    progress,
    summary,
    rules,
    loading,
    error,
    shareUrl,
    refresh: load,
  };
}
