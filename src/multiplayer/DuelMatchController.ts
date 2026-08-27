import { DuelPlayerController } from '../game/core/DuelController';
import type { Side } from '../game/core/types';
import type { PowerUpType } from '../shared/protocol/types';
import { OpponentModel } from './OpponentModel';
import type { ServerMessage } from '../shared/protocol/serverMessages';

export class DuelMatchController {
  local: DuelPlayerController | null = null;
  opponent = new OpponentModel();
  seed: string | null = null;
  targetScore = 80;
  status: 'waiting' | 'countdown' | 'playing' | 'finished' = 'waiting';
  playerId: string | null = null;
  roomCode: string | null = null;
  opponentName: string | null = null;
  winnerId: string | null = null;
  sequence = 0;
  pending = new Map<number, Side>(); // sequence -> side
  startsAt: number | null = null;

  // events callbacks
  onCountdown?: (startsAt: number) => void;
  onMatchStart?: () => void;
  onStateCorrection?: () => void;
  onOpponentChop?: (side: Side, score: number) => void;
  onIncomingAttack?: (type: PowerUpType, inChops: number) => void;
  onPowerUpAcquired?: (type: PowerUpType) => void;
  onInventoryFull?: () => void;
  onHelmetTriggered?: () => void;
  onMatchFinished?: (winnerId: string | null, reason: string) => void;
  onSnapshot?: (snap: any) => void;
  onPowerUpUsed?: (type: PowerUpType, bySelf: boolean) => void;
  /** Called when a hard divergence is detected — the client should send a state request to the server. */
  onRequestState?: () => void;

  initLocal(seed: string, playerId: string) {
    this.seed = seed;
    this.playerId = playerId;
    this.local = new DuelPlayerController(seed, playerId, this.targetScore);
    // fresh match → restart prediction sequence and clear pending acks
    this.sequence = 0;
    this.pending.clear();
  }

  handleServerMessage(msg: ServerMessage) {
    switch (msg.type) {
      case 'roomJoined':
        this.playerId = (msg as any).playerId;
        this.roomCode = (msg as any).roomCode;
        break;
      case 'opponentJoined':
        this.opponentName = (msg as any).playerName;
        break;
      case 'matchCountdown':
        this.seed = (msg as any).seed;
        this.targetScore = (msg as any).targetScore;
        this.startsAt = (msg as any).startsAt;
        this.status = 'countdown';
        // Build the FRESH match state now — matchCountdown carries the new seed,
        // so both clients start from an identical tree at countdown, never from
        // leftover state of the previous match.
        if (this.playerId && this.seed) {
          this.initLocal(this.seed, this.playerId);
        }
        this.onCountdown?.(this.startsAt!);
        break;
      case 'matchStart':
        this.seed = (msg as any).seed;
        this.targetScore = (msg as any).targetScore;
        this.startsAt = (msg as any).startsAt;
        // Re-init only if we somehow missed the countdown (defensive).
        if (this.playerId && this.seed && (!this.local || this.seed !== this.local.seed)) {
          this.initLocal(this.seed, this.playerId);
        }
        this.status = 'playing';
        this.onMatchStart?.();
        break;      case 'chopAccepted': {
        const m: any = msg;
        // The simulation is deterministic from the shared seed, so normally
        // prediction == server exactly. If we detect a REAL divergence
        // (score/index gap > 1) do NOT patch score alone — that misaligns the
        // visible window from the index and produces "invisible" branches.
        // Request the full authoritative state instead and snap when it comes.
        if (this.local) {
          const scoreGap = Math.abs(m.score - this.local.score);
          const indexGap = m.chopIndex !== undefined ? Math.abs(m.chopIndex - this.local.chopIndex) : 0;
          if (scoreGap > 1 || indexGap > 1) {
            this.onRequestState?.();
          } else if (Math.abs((m.timeRemaining ?? 0) - this.local.timeRemaining) > 0.5) {
            this.local.timeRemaining = m.timeRemaining;
          }
          if (m.helmetTriggered) this.onHelmetTriggered?.();
          // powerAcquired is also sent as a dedicated powerUpAcquired message;
          // handling it here would double-fire the feedback, so we only handle
          // it via that message. inventoryFull is unique to this ack.
          if (m.inventoryFull) this.onInventoryFull?.();
        }
        this.pending.delete(m.sequence);
        break;
      }
      case 'stateCorrection': {
        const m: any = msg;
        if (this.local) {
          // Atomic authoritative snap — everything together so the visible
          // window and the index can never be out of step.
          this.local.score = m.score;
          this.local.timeRemaining = m.timeRemaining;
          this.local.side = m.side;
          this.local.segments = m.segments;
          this.local.chopIndex = m.chopIndex;
          this.local.heldPowerUp = m.heldPowerUp;
          if (typeof m.alive === 'boolean') this.local.alive = m.alive;
          if (m.activeEffects) this.local.activeEffects = m.activeEffects;
          if (m.incomingAttacks) {
            this.local.incomingAttacks = m.incomingAttacks;
          }
          this.onStateCorrection?.();
        }
        break;
      }
      case 'opponentChop': {
        const m: any = msg;
        this.opponent.updateChop(m.side, m.score, m.chopIndex);
        this.onOpponentChop?.(m.side, m.score);
        // also update snapshot opponent score for HUD
        break;
      }
      case 'powerUpAcquired': {
        const m: any = msg;
        if (this.local) {
          // If we already hold this exact power from local prediction, don't double-fire feedback
          if (this.local.heldPowerUp !== m.powerUpType) {
            this.local.heldPowerUp = m.powerUpType;
            this.onPowerUpAcquired?.(m.powerUpType);
          }
        } else {
          this.onPowerUpAcquired?.(m.powerUpType);
        }
        break;
      }
      case 'powerUpHeld': {
        const m: any = msg;
        if (this.local) this.local.heldPowerUp = m.powerUpType;
        break;
      }
      case 'incomingAttack': {
        const m: any = msg;
        this.onIncomingAttack?.(m.attackType, m.inChops);
        // We are the victim. The server mutated ITS controller at
        // serverChopIndex + delay and told us the ABSOLUTE landing index
        // (applyAt). Our prediction runs a few chops AHEAD of the server, so
        // we must translate: delay = applyAt - myChopIndex. Using the raw
        // delay (4) drew the branch on a different logical segment than the
        // server — an "invisible" branch that killed you out of nowhere.
        if (this.local && this.playerId) {
          const applyAt = typeof m.applyAt === 'number'
            ? m.applyAt
            : this.local.chopIndex + (m.inChops ?? 4);
          const delay = Math.max(1, applyAt - this.local.chopIndex);
          this.local.scheduleIncoming(m.attackType, delay, m.branchSide);
        }
        break;
      }
      case 'powerUpUsed': {
        const m: any = msg;
        const isSelf = m.byPlayerId === this.playerId;
        this.onPowerUpUsed?.(m.powerUpType, isSelf);
        break;
      }
      case 'helmetTriggered':
        this.onHelmetTriggered?.();
        if (this.local) this.local.heldPowerUp = null;
        break;
      case 'playerDied': {
        const m: any = msg;
        if (m.playerId === this.playerId) {
          if (this.local) {
            this.local.alive = false;
            this.local.status = 'dead';
          }
        } else {
          if (this.opponent.state) this.opponent.state.alive = false;
        }
        break;
      }
      case 'matchFinished': {
        const m: any = msg;
        this.status = 'finished';
        this.winnerId = m.winnerId;
        // SERVER IS AUTHORITATIVE: if our prediction thought we died but the
        // server says we won (opponent actually died first), revive locally so
        // the result screen and state reflect reality.
        if (this.local && m.winnerId === this.playerId && !this.local.alive) {
          this.local.alive = true;
          this.local.status = 'finished';
        }
        this.onMatchFinished?.(m.winnerId, m.reason);
        break;
      }
      case 'matchSnapshot': {
        const m: any = msg;
        this.onSnapshot?.(m.state);
        const snap = m.state;
        this.targetScore = snap.targetScore;

        // Only adopt non-playing statuses (waiting/countdown/finished).
        // While playing, snapshots are soft-sync only — never overwrite the
        // predicted tree mid-game (that caused random tree resets).
        if (snap.status !== 'playing') {
          this.status = snap.status as any;
        }

        const me = snap.players.find((p: any) => p.id === this.playerId);
        const opp = snap.players.find((p: any) => p.id !== this.playerId);

        if (me && this.local) {
          if (snap.status === 'playing') {
            const scoreGap = Math.abs(me.score - this.local.score);
            const deathMismatch = me.alive !== this.local.alive;
            if (scoreGap > 1 || deathMismatch) {
              // hard correction — adopt full authoritative state
              this.local.score = me.score;
              this.local.chopIndex = me.chopIndex;
              this.local.segments = me.segments;
              this.local.heldPowerUp = me.heldPowerUp;
              this.local.alive = me.alive;
              this.onStateCorrection?.();
            } else {
              // gentle timer sync only
              this.local.timeRemaining = me.timeRemaining;
            }
          } else {
            // waiting/countdown/finished — take server state wholesale
            this.local.score = me.score;
            this.local.chopIndex = me.chopIndex;
            this.local.timeRemaining = me.timeRemaining;
            this.local.maxTime = me.maxTime;
            this.local.side = me.side;
            this.local.segments = me.segments;
            this.local.heldPowerUp = me.heldPowerUp;
            this.local.alive = me.alive;
            this.onStateCorrection?.();
          }
        }
        if (opp) {
          this.opponent.updateFromSnapshot(opp);
        }
        break;
      }
      case 'opponentDisconnected':
        // show reconnecting
        if (this.opponent.state) this.opponent.state.connected = false;
        break;
      case 'opponentReconnected':
        if (this.opponent.state) this.opponent.state.connected = true;
        break;
      case 'opponentLeft': {
        if (this.opponent.state) this.opponent.state.connected = false;
        // if we are in finished (retry) scene, the other left — will be handled in main.ts to kick
        break;
      }
      case 'error': {
        const m: any = msg;
        if (typeof m.message === 'string' && m.message.toLowerCase().includes('inventory')) {
          this.onInventoryFull?.();
        }
        break;
      }
    }
  }

  chop(side: Side): number | null {
    if (!this.local || this.status !== 'playing' || !this.local.alive) return null;
    const seq = this.sequence++;
    // local prediction immediate
    const res = this.local.chop(side, seq);
    this.pending.set(seq, side);
    // we return sequence to send to server
    return seq;
  }

  usePowerUp() {
    if (!this.local || !this.local.heldPowerUp) return null;
    const type = this.local.heldPowerUp;
    if (type === 'helmet') return null; // passive
    const ok = this.local.usePowerUp(type);
    if (ok) return type;
    return null;
  }

  update(dt: number) {
    if (this.local && this.status === 'playing') {
      this.local.update(dt);
      if (!this.local.alive && this.local.status === 'dead') {
        // will be handled via server died, but local also dies if timer
      }
    }
  }

  getLocalState() {
    return this.local;
  }
}
