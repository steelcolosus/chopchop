import type { Side, PowerUpType } from './types';

export type ClientMessage =
  | { type: 'joinRoom'; roomCode?: string; playerName: string; reconnectToken?: string }
  | { type: 'ready' }
  | { type: 'chop'; side: Side; sequence: number }
  | { type: 'usePowerUp'; powerUpType: PowerUpType }
  | { type: 'rematch' }
  | { type: 'ping'; ts: number }
  | { type: 'requestState' }
  | { type: 'leaveRoom' };
