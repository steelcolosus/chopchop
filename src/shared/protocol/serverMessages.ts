import type { Side, PowerUpType, PowerOffer, TreeSegmentMP } from './types';

export type ServerMessage =
  | { type: 'roomJoined'; roomCode: string; playerId: string; reconnectToken: string; isHost: boolean }
  | { type: 'opponentJoined'; playerId: string; playerName: string }
  | { type: 'opponentLeft'; playerId: string }
  | { type: 'matchCountdown'; startsAt: number; seed: string; targetScore: number }
  | { type: 'matchStart'; seed: string; targetScore: number; startsAt: number }
  | { type: 'chopAccepted'; sequence: number; score: number; side: Side; timeRemaining: number; chopIndex: number; branch: Side | 'none'; segments?: TreeSegmentMP[] } // optional full correction
  | { type: 'stateCorrection'; score: number; timeRemaining: number; side: Side; segments: TreeSegmentMP[]; chopIndex: number; heldPowerUp: PowerUpType | null }
  | { type: 'opponentChop'; side: Side; score: number; chopIndex: number }
  | { type: 'powerUpOffer'; segmentId: number; offer: PowerOffer }
  | { type: 'powerUpAcquired'; powerUpType: PowerUpType }
  | { type: 'powerUpHeld'; powerUpType: PowerUpType | null }
  | { type: 'powerUpUsed'; byPlayerId: string; powerUpType: PowerUpType }
  | { type: 'incomingAttack'; attackType: PowerUpType; inChops: number; applyAt: number; branchSide?: Side | 'none' }
  | { type: 'effectApplied'; effectType: PowerUpType; applyAt?: number }
  | { type: 'wedgeHit'; remainingHits: number }
  | { type: 'helmetTriggered' }
  | { type: 'playerDied'; playerId: string; reason: 'branch' | 'time' | 'disconnect' }
  | { type: 'matchFinished'; winnerId: string | null; reason: string; finalScores: Record<string, number> }
  | { type: 'opponentDisconnected'; graceMs: number }
  | { type: 'opponentReconnected'; playerId: string }
  | { type: 'matchSnapshot'; state: DuelMatchSnapshot }
  | { type: 'pong'; ts: number }
  | { type: 'error'; message: string }
  | { type: 'rematchRequested'; playerId: string; playerName?: string; waitingFor?: string; waitingForName?: string }
  | { type: 'rematchAccepted' }
  | { type: 'rematchReady'; matchId: string; seed: string; targetScore: number; startsAt: number };

export interface DuelMatchSnapshot {
  matchId: string;
  roomCode: string;
  seed: string;
  status: 'waiting' | 'countdown' | 'playing' | 'finished';
  targetScore: number;
  players: PlayerSnapshot[];
  winnerId?: string;
  startsAt?: number;
  countdownStartsAt?: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  score: number;
  chopIndex: number;
  timeRemaining: number;
  maxTime: number;
  side: Side;
  alive: boolean;
  connected: boolean;
  heldPowerUp: PowerUpType | null;
  segments: TreeSegmentMP[]; // visible
  incomingAttacks: { type: PowerUpType; inChops: number }[];
  activeEffects: { type: PowerUpType; remaining?: number }[];
}
