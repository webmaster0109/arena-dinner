import { useEffect, useState } from 'react';
import { tournamentsApi, type LeaderboardEntryApi } from '../lib/api';

export interface LeaderboardEntry {
  teamId: string;
  teamName: string;
  kills: number;
  placement: number | null;
  placementPts: number;
  killPts: number;
  total: number;
  rank: number;
  flash?: boolean;
  change: 'up' | 'down' | 'same';
}

function normalize(entries: LeaderboardEntryApi[]): LeaderboardEntry[] {
  return entries
    .map((entry) => ({
      teamId: entry.team_id,
      teamName: entry.team_name,
      kills: entry.kills,
      placement: entry.placement,
      placementPts: entry.placement_points,
      killPts: entry.kill_points,
      total: entry.total_points,
      rank: entry.rank,
      change: entry.change,
      flash: false,
    }))
    .sort((a, b) => (b.total - a.total) || (b.kills - a.kills))
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

function mergeWithPrevious(prev: LeaderboardEntry[], nextRaw: LeaderboardEntryApi[]): LeaderboardEntry[] {
  const next = normalize(nextRaw);
  const prevByTeam = new Map(prev.map((entry) => [entry.teamId, entry]));

  return next.map((entry) => {
    const prevEntry = prevByTeam.get(entry.teamId);
    const prevRank = prevEntry?.rank ?? entry.rank;
    const prevTotal = prevEntry?.total ?? entry.total;

    return {
      ...entry,
      flash: prevTotal !== entry.total,
      change: entry.rank < prevRank ? 'up' : entry.rank > prevRank ? 'down' : 'same',
    };
  });
}

interface RealtimeLeaderboardOptions {
  pollingEnabled?: boolean;
  isPageVisible?: boolean;
  intervalMs?: number;
}

export function useRealtimeLeaderboard(
  tournamentId: string,
  options: RealtimeLeaderboardOptions = {},
) {
  const {
    pollingEnabled = true,
    isPageVisible = true,
    intervalMs = 8000,
  } = options;

  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!tournamentId) {
      setEntries([]);
      setLoading(false);
      return;
    }

    let active = true;

    const load = async () => {
      try {
        const data = await tournamentsApi.leaderboard(tournamentId);
        if (!active) return;
        setEntries((prev) => mergeWithPrevious(prev, data));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    if (!isPageVisible) {
      return () => {
        active = false;
      };
    }

    load();

    if (!pollingEnabled) {
      return () => {
        active = false;
      };
    }

    const interval = setInterval(load, intervalMs);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [tournamentId, pollingEnabled, isPageVisible, intervalMs]);

  useEffect(() => {
    if (!entries.some((entry) => entry.flash)) return;

    const timer = setTimeout(() => {
      setEntries((prev) => prev.map((entry) => ({ ...entry, flash: false })));
    }, 600);

    return () => clearTimeout(timer);
  }, [entries]);

  return { entries, loading };
}
