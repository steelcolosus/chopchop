import type { ClientMessage } from '../shared/protocol/clientMessages';
import type { ServerMessage } from '../shared/protocol/serverMessages';

type Listener = (msg: ServerMessage) => void;

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private url: string;
  private listeners: Set<Listener> = new Set();
  private reconnectToken: string | null = null;
  private playerId: string | null = null;
  private roomCode: string | null = null;
  private pingInterval: number | null = null;

  constructor(url?: string) {
    const envUrl = (import.meta.env.VITE_SERVER_URL as string) || '';
    const defaultUrl = `ws://${typeof location !== 'undefined' ? location.hostname : 'localhost'}:3001`;
    this.url = url || envUrl || defaultUrl;
    // Use sessionStorage for per-tab identity (so two tabs in same browser get distinct players).
    // playerName stays in localStorage for convenience, but reconnectToken/playerId/roomCode are per-tab.
    try {
      const saved = sessionStorage.getItem('lumberjack_reconnectToken');
      if (saved) this.reconnectToken = saved;
      const savedPid = sessionStorage.getItem('lumberjack_playerId');
      if (savedPid) this.playerId = savedPid;
      const savedRoom = sessionStorage.getItem('lumberjack_roomCode');
      if (savedRoom) this.roomCode = savedRoom;
      // migrate/clear legacy global localStorage tokens that caused same-browser tabs to clash
      if (localStorage.getItem('lumberjack_reconnectToken') || localStorage.getItem('lumberjack_playerId')) {
        localStorage.removeItem('lumberjack_reconnectToken');
        localStorage.removeItem('lumberjack_playerId');
        localStorage.removeItem('lumberjack_roomCode');
      }
    } catch {}
  }

  onMessage(cb: Listener) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(msg: ServerMessage) {
    for (const cb of this.listeners) cb(msg);
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) return resolve();
      // close stale socket if exists
      if (this.ws && this.ws.readyState !== WebSocket.CLOSED) {
        try { this.ws.close(); } catch {}
      }
      let settled = false;
      let timeoutId: number | null = null;
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const cleanup = () => {
        if (timeoutId) window.clearTimeout(timeoutId);
        ws.onopen = null as any;
        ws.onerror = null as any;
        ws.onclose = null as any;
      };
      timeoutId = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          try { ws.close(); } catch {}
          this.ws = null;
          this.emit({ type: 'error', message: 'Server not reachable at ' + this.url } as any);
          reject(new Error('WebSocket timeout'));
        }
      }, 4000);
      ws.onopen = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.startPing();
        // re-attach handlers for normal operation
        ws.onerror = () => {
          // soft log, UI will show via onclose/error message
          this.emit({ type: 'error', message: 'Connection lost' } as any);
        };
        ws.onclose = () => {
          this.stopPing();
          // notify as error so UI can show reconnecting
          this.emit({ type: 'error', message: 'Disconnected from server' } as any);
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse((ev as MessageEvent).data as string) as ServerMessage;
            if (msg.type === 'roomJoined') {
              this.reconnectToken = (msg as any).reconnectToken;
              this.playerId = (msg as any).playerId;
              this.roomCode = (msg as any).roomCode;
              try {
                sessionStorage.setItem('lumberjack_reconnectToken', this.reconnectToken!);
                sessionStorage.setItem('lumberjack_playerId', this.playerId!);
                sessionStorage.setItem('lumberjack_roomCode', this.roomCode!);
              } catch {}
            }
            this.emit(msg);
          } catch (e) {
            console.warn('bad server msg', e);
          }
        };
        resolve();
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try { ws.close(); } catch {}
        this.ws = null;
        this.emit({ type: 'error', message: `Cannot connect to duel server at ${this.url}. Run npm run dev:server` } as any);
        reject(new Error('WebSocket connection failed'));
      };
      ws.onclose = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.ws = null;
        this.emit({ type: 'error', message: `Cannot connect to duel server at ${this.url}. Is it running?` } as any);
        reject(new Error('WebSocket closed before open'));
      };
      // keep message handler for pre-open messages (rare)
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse((ev as MessageEvent).data as string) as ServerMessage;
          if (msg.type === 'roomJoined') {
            this.reconnectToken = (msg as any).reconnectToken;
            this.playerId = (msg as any).playerId;
            this.roomCode = (msg as any).roomCode;
            try {
              sessionStorage.setItem('lumberjack_reconnectToken', this.reconnectToken!);
              sessionStorage.setItem('lumberjack_playerId', this.playerId!);
              sessionStorage.setItem('lumberjack_roomCode', this.roomCode!);
            } catch {}
          }
          this.emit(msg);
        } catch (e) {
          console.warn('bad server msg', e);
        }
      };
    });
  }

  disconnect(clearSession = false) {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.stopPing();
    if (clearSession) {
      try {
        sessionStorage.removeItem('lumberjack_reconnectToken');
        sessionStorage.removeItem('lumberjack_playerId');
        sessionStorage.removeItem('lumberjack_roomCode');
      } catch {}
      this.reconnectToken = null;
      this.playerId = null;
      this.roomCode = null;
    }
  }

  clearSession() {
    try {
      sessionStorage.removeItem('lumberjack_reconnectToken');
      sessionStorage.removeItem('lumberjack_playerId');
      sessionStorage.removeItem('lumberjack_roomCode');
    } catch {}
    this.reconnectToken = null;
    this.playerId = null;
    this.roomCode = null;
  }

  private startPing() {
    if (this.pingInterval) clearInterval(this.pingInterval);
    this.pingInterval = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 15000);
  }
  private stopPing() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  send(msg: ClientMessage) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('[MP] not connected, cannot send', msg);
      return;
    }
    this.ws.send(JSON.stringify(msg));
  }

  joinRoom(roomCode: string | undefined, playerName: string) {
    // Only send reconnectToken when joining an existing room (not when creating).
    // This prevents a new tab with a stale token from being mistaken for a reconnect.
    const token = roomCode ? (this.reconnectToken || undefined) : undefined;
    this.send({ type: 'joinRoom', roomCode, playerName, reconnectToken: token });
  }

  ready() {
    this.send({ type: 'ready' });
  }

  chop(side: 'left' | 'right', sequence: number) {
    this.send({ type: 'chop', side, sequence });
  }

  usePowerUp(powerUpType: any) {
    this.send({ type: 'usePowerUp', powerUpType });
  }

  rematch() {
    this.send({ type: 'rematch' });
  }

  requestState() {
    this.send({ type: 'requestState' });
  }

  getPlayerId() {
    return this.playerId;
  }
  getRoomCode() {
    return this.roomCode;
  }
  getReconnectToken() {
    return this.reconnectToken;
  }
}
