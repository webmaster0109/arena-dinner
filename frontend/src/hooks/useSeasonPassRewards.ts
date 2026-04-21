import { useState, useEffect, useCallback } from 'react';
import { referralsApi, type SeasonPassTierWithClaim } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface TierWithClaim extends SeasonPassTierWithClaim {
  claimed: boolean;
  claimedAt: string | null;
}

interface UseSeasonPassRewardsReturn {
  tiers: TierWithClaim[];
  loading: boolean;
  error: string | null;
  claiming: string | null;
  claimTier: (tierId: string) => Promise<{ ok: boolean; error?: string }>;
  refresh: () => Promise<void>;
}

export function useSeasonPassRewards(): UseSeasonPassRewardsReturn {
  const { user, refreshProfile } = useAuth();
  const [tiers, setTiers] = useState<TierWithClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      setTiers([]);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await referralsApi.seasonPass();
      const merged: TierWithClaim[] = response.tiers.map((tier) => ({
        ...tier,
        claimedAt: tier.claimed_at,
      }));
      setTiers(merged);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load season pass');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const claimTier = useCallback(
    async (tierId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'Not authenticated' };
      setClaiming(tierId);

      try {
        const result = await referralsApi.claimTier(tierId);
        if (result.ok) {
          await load();
          await refreshProfile();
        }
        return result;
      } catch (e: unknown) {
        return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
      } finally {
        setClaiming(null);
      }
    },
    [user, load, refreshProfile]
  );

  return { tiers, loading, error, claiming, claimTier, refresh: load };
}
