/**
 * React hook: live leaderboard over WebSocket.
 *
 * On connect the server pushes a full `init` frame.  Subsequent `delta`
 * frames carry only changed teams — the hook applies them onto local state.
 * If the socket disconnects `connected` goes false; the caller can fall back
 * to HTTP polling by passing the flag to useRealtimeLeaderboard.
 */
import { useEffect, useRef, useState } from 'react';
import { LeaderboardSocket, type LbFrame, type LbRow } from '../lib/leaderboardSocket';
import type { LeaderboardEntry } from './useRealtimeLeaderboard';

// ─── helpers ──────────────────────────────────────────────────────────────────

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

function applyFrame(prev: LeaderboardEntry[], frame: LbFrame): LeaderboardEntry[] {
  if (frame.type === 'init') {
    return frame.rows.map((r) => rowToEntry(r));
  }

  // Delta: update changed rows and re-sort.
  const byId = new Map(prev.map((e) => [e.teamId, e]));
  const changed = new Set(frame.changed);

  for (const row of frame.rows) {
    const prevEntry = byId.get(row.id);
    if (changed.has(row.id) || prevEntry === undefined) {
      byId.set(row.id, rowToEntry(row, prevEntry));
    } else if (prevEntry.rank !== row.r) {
      // Rank shifted because other teams changed — update rank only, no flash.
      byId.set(row.id, { ...prevEntry, rank: row.r });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.rank - b.rank);
}

// ─── hook ─────────────────────────────────────────────────────────────────────

export function useLeaderboardSocket(tournamentId: string, enabled: boolean) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const socketRef = useRef<LeaderboardSocket | null>(null);
  const hasInitRef = useRef(false);

  useEffect(() => {
    if (!tournamentId || !enabled) {
      setEntries([]);
      setLoading(false);
      return;
    }

    hasInitRef.current = false;

    const socket = new LeaderboardSocket(
      tournamentId,
      (frame: LbFrame) => {
        if (frame.type === 'init') hasInitRef.current = true;
        setEntries((prev) => applyFrame(prev, frame));
        setLoading(false);
      },
      (isConnected: boolean) => {
        setConnected(isConnected);
        if (!isConnected && !hasInitRef.current) {
          // Never received init — let the caller fall back to polling.
          setLoading(false);
        }
      },
    );

    socketRef.current = socket;
    return () => {
      socket.destroy();
      socketRef.current = null;
    };
  }, [tournamentId, enabled]);

  // Clear `flash` after 600 ms.
  useEffect(() => {
    if (!entries.some((e) => e.flash)) return;
    const t = setTimeout(() => {
      setEntries((prev) => prev.map((e) => ({ ...e, flash: false })));
    }, 600);
    return () => clearTimeout(t);
  }, [entries]);

  return { entries, loading, connected };
}
