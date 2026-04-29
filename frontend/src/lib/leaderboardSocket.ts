/**
 * Leaderboard WebSocket client.
 *
 * Connects to ws(s)://<host>/ws/lb/<tournamentId>/
 * Receives binary MessagePack frames from the Django Channels consumer.
 *
 * Frame shape:
 *   { type: "init"|"delta"|"noop", ts: ms, rows: LbRow[], changed: string[] }
 */
import { decode } from '@msgpack/msgpack';

export interface LbRow {
  id: string;   // team UUID
  n: string;    // team name
  r: number;    // rank (1 = leader)
  k: number;    // kills
  pp: number;   // placement_points
  kp: number;   // kill_points
  tp: number;   // total_points
  ch: number;   // rank change: 1=up  -1=down  0=same
}

export interface LbFrame {
  type: 'init' | 'delta' | 'noop';
  ts: number;
  rows: LbRow[];
  changed: string[];
}

type FrameCallback = (frame: LbFrame) => void;
type StatusCallback = (connected: boolean) => void;

const WS_HOST =
  (import.meta.env.VITE_WS_HOST as string | undefined) ??
  (typeof window !== 'undefined'
    ? window.location.host.replace(':5173', ':8000')
    : 'localhost:8000');

export class LeaderboardSocket {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;
  private closed = false;

  constructor(
    private tournamentId: string,
    private onFrame: FrameCallback,
    private onStatus: StatusCallback,
  ) {
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;
    const protocol = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${WS_HOST}/ws/lb/${this.tournamentId}/`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectDelay = 1000;
      this.onStatus(true);
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        const frame = decode(new Uint8Array(event.data as ArrayBuffer)) as LbFrame;
        if (frame.type !== 'noop') this.onFrame(frame);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.onStatus(false);
      if (!this.closed) this.scheduleReconnect();
    };

    ws.onerror = () => ws.close();
  }

  private scheduleReconnect(): void {
    this.reconnectTimer = setTimeout(() => {
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30_000);
      this.connect();
    }, this.reconnectDelay);
  }

  destroy(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}
