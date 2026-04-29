/**
 * Unified leaderboard hook.
 *
 * React Query owns the state.  The WebSocket is wired as an invalidation
 * signal — on each "init" or "delta" frame it applies the delta directly to
 * the query cache (fast path), falling back to a query invalidation that
 * triggers a re-fetch when necessary.
 *
 * When the socket is unavailable or the tournament is not live, React Query
 * polls the HTTP endpoint at `refetchInterval`.
 */
import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { tournamentsApi, type LeaderboardEntryApi } from '../lib/api';
import type { LeaderboardEntry } from './useRealtimeLeaderboard';
import { LeaderboardSocket, type LbFrame, type LbRow } from '../lib/leaderboardSocket';

// ─── normalizers ──────────────────────────────────────────────────────────────

function rowToEntry(row: LbRow, prev?: LeaderboardEntry): LeaderboardEntry {
  return {
    teamId: row.id,
    teamName: row.n,
    rank: row.r,
    kills: row.k,
    placementPts: row.pp,
    killPts: row.kp,
    total: row.tp,
    change: row.ch > 0 ? 'up' : row.ch < 0 ? 'down' : 'same',
    flash: prev !== undefined && prev.total !== row.tp,
    placement: null,
  };
}

function apiToEntry(raw: LeaderboardEntryApi): LeaderboardEntry {
  return {
    teamId: raw.team_id,
    teamName: raw.team_name,
    rank: raw.rank,
    kills: raw.kills,
    placementPts: raw.placement_points,
    killPts: raw.kill_points,
    total: raw.total_points,
    change: raw.change,
    flash: false,
    placement: raw.placement,
  };
}

function applyWsFrame(prev: LeaderboardEntry[], frame: LbFrame): LeaderboardEntry[] {
  if (frame.type === 'init') return frame.rows.map((r) => rowToEntry(r));

  const byId = new Map(prev.map((e) => [e.teamId, e]));
  const changed = new Set(frame.changed);
  for (const row of frame.rows) {
    const prevEntry = byId.get(row.id);
    if (changed.has(row.id) || prevEntry === undefined) {
      byId.set(row.id, rowToEntry(row, prevEntry));
    } else if (prevEntry.rank !== row.r) {
      byId.set(row.id, { ...prevEntry, rank: row.r });
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.rank - b.rank);
}

// ─── hook ─────────────────────────────────────────────────────────────────────

interface Options {
  /** Enable WebSocket connection (only makes sense when tournament is live/ended). */
  wsEnabled: boolean;
  /** Refetch interval for HTTP polling fallback (ms). 0 = disabled. */
  pollIntervalMs?: number;
}

export function useLiveLeaderboard(tournamentId: string, { wsEnabled, pollIntervalMs = 8000 }: Options) {
  const queryClient = useQueryClient();
  const qKey = queryKeys.leaderboard(tournamentId);
  const wsConnectedRef = useRef(false);
  const socketRef = useRef<LeaderboardSocket | null>(null);

  // React Query holds the canonical state.
  const { data: entries = [], isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: qKey,
    queryFn: async () => {
      const raw = await tournamentsApi.leaderboard(tournamentId);
      return raw.map(apiToEntry);
    },
    staleTime: 3000,
    refetchInterval: wsConnectedRef.current ? false : pollIntervalMs || false,
    enabled: Boolean(tournamentId),
  });

  // WebSocket: apply frames directly into the query cache.
  useEffect(() => {
    if (!tournamentId || !wsEnabled) {
      wsConnectedRef.current = false;
      return;
    }

    const socket = new LeaderboardSocket(
      tournamentId,
      (frame: LbFrame) => {
        queryClient.setQueryData<LeaderboardEntry[]>(qKey, (prev = []) =>
          applyWsFrame(prev, frame),
        );
      },
      (connected: boolean) => {
        wsConnectedRef.current = connected;
        if (!connected) {
          // Resume HTTP polling while socket reconnects.
          queryClient.invalidateQueries({ queryKey: qKey });
        }
      },
    );
    socketRef.current = socket;
    return () => {
      socket.destroy();
      socketRef.current = null;
      wsConnectedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentId, wsEnabled]);

  // Clear flash flags after 600 ms.
  useEffect(() => {
    const hasFlash = entries.some((e) => e.flash);
    if (!hasFlash) return;
    const t = setTimeout(() => {
      queryClient.setQueryData<LeaderboardEntry[]>(qKey, (prev = []) =>
        prev.map((e) => ({ ...e, flash: false })),
      );
    }, 600);
    return () => clearTimeout(t);
  }, [entries, queryClient, qKey]);

  return {
    entries,
    loading: isLoading,
    connected: wsConnectedRef.current,
  };
}
