import { DuelPlayerController } from '../../../src/game/core/DuelController.js';
import { TARGET_SCORE, RECONNECT_GRACE_MS, COUNTDOWN_MS } from '../../../src/shared/protocol/types.js';

type PlayerInfo = {
  id: string;
  name: string;
  ws: any | null;
  controller: DuelPlayerController;
  reconnectToken: string;
  sequence: number;
  lastSeenSeq: number;
  connected: boolean;
  wantsRematch: boolean;
  lastPing?: number;
};

export class DuelRoom {
  players: PlayerInfo[] = [];
  status: 'waiting' | 'countdown' | 'playing' | 'finished' = 'waiting';
  seed: string = '';
  targetScore = TARGET_SCORE;
  matchId = '';
  startedAt?: number;
  countdownStartsAt?: number;
  winnerId?: string;
  private timerInterval: ReturnType<typeof setTimeout> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setTimeout> | null = null;
  onEmpty?: () => void;
  public roomCode: string;

  constructor(roomCode: string) { this.roomCode = roomCode; }

  isFull() {
    return this.players.length >= 2;
  }

  hasWs(ws: any) {
    return this.players.some((p) => p.ws === ws);
  }

  addPlayer(ws: any, name: string) {
    const id = `p_${Math.random().toString(36).slice(2, 9)}`;
    const token = `rt_${Math.random().toString(36).slice(2, 12)}`;
    const controller = new DuelPlayerController(this.seed || this.generateSeed(), id, this.targetScore);
    // seed will be regenerated on match start to ensure both same; for now use temp

    const info: PlayerInfo = {
      id,
      name: name.slice(0, 16) || `Player ${this.players.length + 1}`,
      ws,
      controller,
      reconnectToken: token,
      sequence: 0,
      lastSeenSeq: -1,
      connected: true,
      wantsRematch: false,
    };
    ws.playerId = id;
    ws.roomCode = this.roomCode;
    ws.reconnectToken = token;
    this.players.push(info);

    ws.send(
      JSON.stringify({
        type: 'roomJoined',
        roomCode: this.roomCode,
        playerId: id,
        reconnectToken: token,
        isHost: this.players.length === 1,
      }),
    );

    // notify other
    if (this.players.length === 2) {
      const other = this.players[0];
      if (other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'opponentJoined', playerId: id, playerName: info.name }));
      }
      ws.send(JSON.stringify({ type: 'opponentJoined', playerId: other.id, playerName: other.name }));
      // auto start countdown after short delay if both connected
      this.maybeStartCountdown();
    }

    // if single player, send snapshot waiting
    this.broadcastSnapshot();

    return info;
  }

  tryReconnect(ws: any, token: string): PlayerInfo | null {
    const p = this.players.find((pl) => pl.reconnectToken === token);
    if (!p) return null;
    // reconnect
    p.ws = ws;
    p.connected = true;
    ws.playerId = p.id;
    ws.roomCode = this.roomCode;
    ws.reconnectToken = token;
    ws.send(
      JSON.stringify({
        type: 'roomJoined',
        roomCode: this.roomCode,
        playerId: p.id,
        reconnectToken: token,
        isHost: this.players[0]?.id === p.id,
      }),
    );
    // send opponent info
    const other = this.players.find((pl) => pl.id !== p.id);
    if (other) {
      ws.send(JSON.stringify({ type: 'opponentJoined', playerId: other.id, playerName: other.name }));
      if (other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'opponentReconnected', playerId: p.id }));
      }
    }
    // send snapshot
    ws.send(JSON.stringify({ type: 'matchSnapshot', state: this.buildSnapshot() }));
    if (this.status === 'playing' || this.status === 'countdown') {
      // resume timer
      if (this.disconnectTimer) {
        clearTimeout(this.disconnectTimer);
        this.disconnectTimer = null;
      }
    }
    // cancel disconnect forfeit
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    this.broadcast({ type: 'opponentReconnected', playerId: p.id });
    return p;
  }

  private generateSeed(): string {
    return Math.random().toString(36).slice(2, 10).toUpperCase();
  }

  private maybeStartCountdown() {
    if (this.status !== 'waiting') return;
    if (this.players.length < 2) return;
    if (!this.players.every((p) => p.connected)) return;
    // check if all ready? For MVP we auto ready, but we require explicit ready? Spec says ready/countdown after 2 players.
    // We'll require both to have sent ready, but if not yet, wait. For auto, we start countdown after 1s if not ready.
    // Simpler: auto countdown 1.5s after second join, unless we wait for ready.
    // We'll start countdown directly.
    this.startCountdown();
  }

  handleReady(ws: any) {
    // mark ready and if both ready start countdown
    // For now we ignore and start if waiting
    if (this.status === 'waiting' && this.players.length === 2) {
      this.startCountdown();
    }
  }

  private startCountdown() {
    if (this.status !== 'waiting') return;
    this.status = 'countdown';
    this.seed = this.generateSeed();
    this.matchId = `m_${Date.now().toString(36)}`;
    // reset controllers AND sequence tracking — otherwise after a rematch the
    // client's sequence numbers restart at 0 while the server still expects the
    // previous match's high sequence, so every chop is treated as a duplicate
    // and ignored (tree "starts from a random place" / diverges).
    for (const p of this.players) {
      p.controller = new DuelPlayerController(this.seed, p.id, this.targetScore);
      p.wantsRematch = false;
      p.lastSeenSeq = -1;
      p.sequence = 0;
      p.lastPing = undefined;
    }
    this.countdownStartsAt = Date.now();
    this.startedAt = this.countdownStartsAt + COUNTDOWN_MS;

    this.broadcast({
      type: 'matchCountdown',
      startsAt: this.startedAt,
      seed: this.seed,
      targetScore: this.targetScore,
    });

    // also send matchStart at same time? Client will sync countdown to startsAt
    this.broadcast({
      type: 'matchStart',
      seed: this.seed,
      targetScore: this.targetScore,
      startsAt: this.startedAt,
    });

    this.countdownTimer = setTimeout(() => {
      this.status = 'playing';
      this.startTimerLoop();
      // NOTE: no broadcastSnapshot here — both clients already built identical
      // local state from seed via matchStart. A snapshot right now would
      // overwrite fresh prediction and cause visible tree resets.
    }, COUNTDOWN_MS);
  }

  private startTimerLoop() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => this.tick(), 100); // 10hz
  }

  private tick() {
    if (this.status !== 'playing') return;
    const dt = 0.1;
    for (const p of this.players) {
      if (!p.controller.alive || p.controller.status !== 'playing') continue;
      p.controller.update(dt);
      if (!p.controller.alive) {
        const winner = this.players.find((pl) => pl.id !== p.id);
        this.finishMatch(winner?.id || null, 'time');
        return;
      }
    }
    // check win by score
    for (const p of this.players) {
      if (p.controller.score >= this.targetScore && p.controller.alive) {
        this.finishMatch(p.id, 'target');
        return;
      }
    }
    // No periodic snapshots during play — clients predict deterministically from
    // the shared seed; snapshots mid-game overwrite prediction and cause the
    // "tree changes randomly" bug. Snapshots are only sent on lifecycle events.
  }

  handleChop(ws: any, side: 'left' | 'right', sequence: number) {
    const p = this.players.find((pl) => pl.ws === ws);
    if (!p) return;
    if (this.status !== 'playing') return;
    if (!p.controller.alive) return;
    // validate sequence
    if (sequence <= p.lastSeenSeq) {
      // duplicate, ignore but ack
      ws.send(JSON.stringify({ type: 'chopAccepted', sequence, score: p.controller.score, side: p.controller.side, timeRemaining: p.controller.timeRemaining, chopIndex: p.controller.chopIndex, branch: p.controller.segments[0]?.branch ?? 'none' }));
      return;
    }
    // basic rate limiting: max 20 chops/sec
    const now = Date.now();
    if (p.lastPing && now - p.lastPing < 30) {
      // too fast, but allow; just check sequence monotonic
    }
    p.lastSeenSeq = sequence;
    p.sequence = sequence;

    const result = p.controller.chop(side, sequence);
    if (!result.accepted) {
      ws.send(JSON.stringify({ type: 'error', message: 'chop rejected' }));
      return;
    }

    // send acceptance to chopper
    // NOTE: no segments payload — the client's prediction is built from the same
    // deterministic seed, so sending server segments on every ack overwrote fresh
    // local state and made the tree visibly "jump". Only scores/time are synced.
    const msg: any = {
      type: 'chopAccepted',
      sequence,
      score: result.score,
      side: result.side,
      timeRemaining: result.timeRemaining,
      chopIndex: p.controller.chopIndex,
      branch: p.controller.segments[0]?.branch ?? 'none',
    };
    if (result.helmetTriggered) msg.helmetTriggered = true;
    if (result.wedged) msg.wedged = true;
    if (result.powerAcquired) msg.powerAcquired = result.powerAcquired;
    if ((result as any).inventoryFull) msg.inventoryFull = true;
    msg.heldPowerUp = p.controller.heldPowerUp;
    ws.send(JSON.stringify(msg));

    // if power acquired, notify holder
    if (result.powerAcquired) {
      ws.send(JSON.stringify({ type: 'powerUpAcquired', powerUpType: result.powerAcquired }));
    }
    // inventoryFull is already communicated via chopAccepted.inventoryFull — no separate error needed (prevents double feedback)
    if (result.helmetTriggered) {
      ws.send(JSON.stringify({ type: 'helmetTriggered' }));
    }

    // broadcast opponentChop to other player
    const other = this.players.find((pl) => pl.id !== p.id);
    if (other && other.ws && other.ws.readyState === 1) {
      other.ws.send(JSON.stringify({ type: 'opponentChop', side, score: result.score, chopIndex: p.controller.chopIndex }));
    }

    // check if chopper died
    if (result.gameOver) {
      // inform both
      this.broadcast({ type: 'playerDied', playerId: p.id, reason: result.reason || 'branch' });
      const winner = this.players.find((pl) => pl.id !== p.id);
      this.finishMatch(winner?.id || null, 'branch');
      return;
    }

    // win by target
    if (p.controller.score >= this.targetScore) {
      this.finishMatch(p.id, 'target');
      return;
    }

    // check if new bottom is power offer? Already handled via powerAcquired, but need to inform if next power is visible? Client will render based on segments.

    // Note: no need to send periodic timer; client interpolates
  }

  handleUsePowerUp(ws: any, type: string) {
    const p = this.players.find((pl) => pl.ws === ws);
    if (!p) return;
    if (this.status !== 'playing') return;
    if (p.controller.heldPowerUp !== type) {
      ws.send(JSON.stringify({ type: 'error', message: 'no such powerup held' }));
      return;
    }
    const other = this.players.find((pl) => pl.id !== p.id);
    if (!other) return;

    const success = p.controller.usePowerUp(type as any);
    if (!success) {
      ws.send(JSON.stringify({ type: 'error', message: 'use failed' }));
      return;
    }

    // apply effect to opponent (or self for helmet but we blocked)
    // IMPORTANT: pick the branch side ONCE on the server and send it to the victim,
    // so client prediction and server state use the same side (prevents tree desync).
    if (type === 'branchToss') {
      const finalSide = other.controller.scheduleIncoming('branchToss', 4) as 'left' | 'right';
      // notify victim with the exact side so their local prediction matches
      if (other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'incomingAttack', attackType: 'branchToss', inChops: 4, applyAt: other.controller.chopIndex + 4, branchSide: finalSide }));
      }
      ws.send(JSON.stringify({ type: 'powerUpUsed', byPlayerId: p.id, powerUpType: type }));
      other.ws?.send(JSON.stringify({ type: 'powerUpUsed', byPlayerId: p.id, powerUpType: type }));
    } else if (type === 'wedge') {
      other.controller.scheduleIncoming('wedge', 4);
      if (other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'incomingAttack', attackType: 'wedge', inChops: 4, applyAt: other.controller.chopIndex + 4 }));
      }
      ws.send(JSON.stringify({ type: 'powerUpUsed', byPlayerId: p.id, powerUpType: type }));
      other.ws?.send(JSON.stringify({ type: 'powerUpUsed', byPlayerId: p.id, powerUpType: type }));
    } else if (type === 'sap') {
      other.controller.scheduleIncoming('sap', 4);
      if (other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'incomingAttack', attackType: 'sap', inChops: 4, applyAt: other.controller.chopIndex + 4 }));
      }
      ws.send(JSON.stringify({ type: 'powerUpUsed', byPlayerId: p.id, powerUpType: type }));
      if (other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'powerUpUsed', byPlayerId: p.id, powerUpType: type }));
      }
    }

    // update held status
    ws.send(JSON.stringify({ type: 'powerUpHeld', powerUpType: null }));

    this.broadcastSnapshot();
  }

  handleRematch(ws: any) {
    const p = this.players.find((pl) => pl.ws === ws);
    if (!p) return;
    if (this.status !== 'finished') return;
    if (p.wantsRematch) return; // already requested, ignore duplicate
    p.wantsRematch = true;

    const other = this.players.find((pl) => pl.id !== p.id);

    if (other && other.wantsRematch && other.connected) {
      // both want rematch — restart
      this.broadcast({ type: 'rematchAccepted' });
      this.status = 'waiting';
      this.winnerId = undefined;
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
      if (this.countdownTimer) {
        clearTimeout(this.countdownTimer);
        this.countdownTimer = null;
      }
      // reset and start new countdown
      setTimeout(() => this.startCountdown(), 300); // brief pause so clients can hide result overlay
    } else {
      // tell requester we're waiting for the other player
      ws.send(JSON.stringify({ type: 'rematchRequested', playerId: p.id, waitingFor: other?.id ?? 'opponent', waitingForName: other?.name ?? 'Opponent' }));
      // tell the other player that opponent wants a rematch (only if they haven't requested yet)
      if (other && !other.wantsRematch && other.ws && other.ws.readyState === 1) {
        other.ws.send(JSON.stringify({ type: 'rematchRequested', playerId: p.id, playerName: p.name }));
      }
    }
  }

  handleRequestState(ws: any) {
    const p = this.players.find((pl) => pl.ws === ws);
    if (!p) return;
    // Full authoritative snapshot of THIS player's state — the client snaps
    // atomically (score + chopIndex + segments + effects) so prediction and
    // server can never stay misaligned.
    ws.send(JSON.stringify({
      type: 'stateCorrection',
      score: p.controller.score,
      timeRemaining: p.controller.timeRemaining,
      side: p.controller.side,
      segments: p.controller.segments,
      chopIndex: p.controller.chopIndex,
      heldPowerUp: p.controller.heldPowerUp,
      alive: p.controller.alive,
      activeEffects: p.controller.activeEffects,
      incomingAttacks: p.controller.incomingAttacks.map((a) => ({ type: a.type, inChops: a.inChops, applyAt: a.applyAt })),
    }));
  }

  handleDisconnect(ws: any) {
    const p = this.players.find((pl) => pl.ws === ws);
    if (!p) return;
    p.connected = false;
    p.ws = null;
    this.broadcast({ type: 'opponentDisconnected', graceMs: RECONNECT_GRACE_MS });

    // start grace timer to forfeit
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.disconnectTimer = setTimeout(() => {
      const stillDisconnected = this.players.find((pl) => !pl.connected);
      if (stillDisconnected && this.status === 'playing') {
        // forfeit
        const winner = this.players.find((pl) => pl.connected);
        this.broadcast({ type: 'playerDied', playerId: stillDisconnected.id, reason: 'disconnect' });
        this.finishMatch(winner?.id || null, 'disconnect');
      } else if (this.status === 'waiting' || this.status === 'countdown') {
        // remove room if waiting and disconnect
        this.removePlayerById(stillDisconnected!.id);
      }
    }, RECONNECT_GRACE_MS);

    // if both disconnected, cleanup?
  }

  removePlayer(ws: any) {
    const idx = this.players.findIndex((pl) => pl.ws === ws);
    if (idx !== -1) {
      const p = this.players[idx];
      this.players.splice(idx, 1);
      // Notify remaining player(s)
      this.broadcast({ type: 'opponentLeft', playerId: p.id });
      if (this.players.length === 1) {
        const remaining = this.players[0];
        if (this.status === 'playing') {
          // opponent forfeits, remaining wins immediately
          this.finishMatch(remaining.id, 'opponentLeft');
        } else if (this.status === 'finished') {
          // was in retry scene — kick remaining back to menu after short delay
          if (remaining.ws && remaining.ws.readyState === 1) {
            remaining.ws.send(JSON.stringify({ type: 'opponentLeft', playerId: p.id, shouldExit: true }));
          }
          // keep room briefly so remaining can see message, then cleanup
          setTimeout(() => {
            if (this.players.length <= 1) {
              this.cleanup();
            }
          }, 3500);
        } else if (this.status === 'countdown' || this.status === 'waiting') {
          // back to waiting, cancel countdown
          this.status = 'waiting';
          if (this.countdownTimer) {
            clearTimeout(this.countdownTimer);
            this.countdownTimer = null;
          }
          if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
          }
          this.broadcastSnapshot();
        }
      }
      if (this.players.length === 0) {
        this.cleanup();
      }
    }
  }

  private removePlayerById(id: string) {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx !== -1) this.players.splice(idx, 1);
    if (this.players.length === 0) this.cleanup();
  }

  private cleanup() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.countdownTimer) clearTimeout(this.countdownTimer);
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.status = 'finished';
    if (this.onEmpty) this.onEmpty();
  }

  finishMatch(winnerId: string | null, reason: string) {
    if (this.status === 'finished') return;
    this.status = 'finished';
    this.winnerId = winnerId || undefined;
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    if (this.countdownTimer) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    const finalScores: Record<string, number> = {};
    for (const p of this.players) finalScores[p.id] = p.controller.score;
    this.broadcast({
      type: 'matchFinished',
      winnerId,
      reason,
      finalScores,
    });
    this.broadcastSnapshot();
  }

  private broadcast(msg: any) {
    const data = JSON.stringify(msg);
    for (const p of this.players) {
      if (p.ws && p.ws.readyState === 1) {
        p.ws.send(data);
      }
    }
  }

  private broadcastSnapshot() {
    const snap = this.buildSnapshot();
    this.broadcast({ type: 'matchSnapshot', state: snap });
  }

  private buildSnapshot(): any {
    return {
      matchId: this.matchId,
      roomCode: this.roomCode,
      seed: this.seed,
      status: this.status,
      targetScore: this.targetScore,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        score: p.controller.score,
        chopIndex: p.controller.chopIndex,
        timeRemaining: p.controller.timeRemaining,
        maxTime: p.controller.maxTime,
        side: p.controller.side,
        alive: p.controller.alive,
        connected: p.connected,
        heldPowerUp: p.controller.heldPowerUp,
        segments: p.controller.segments,
        incomingAttacks: p.controller.incomingAttacks.map((a) => ({ type: a.type, inChops: a.inChops })),
        activeEffects: p.controller.activeEffects,
      })),
      winnerId: this.winnerId,
      startsAt: this.startedAt,
      countdownStartsAt: this.countdownStartsAt,
    };
  }
}
