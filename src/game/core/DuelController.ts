import { TreeGenerator } from './TreeGenerator.js';
import { getDifficulty } from './DifficultySystem.js';
import type { Side, BranchSide } from './types';
import type {
  TreeSegmentMP,
  PowerUpType,
  PowerOffer,
  FutureModifier,
  ActiveEffect,
} from '../../shared/protocol/types.js';

export const VISIBLE_SEGMENTS = 14;
export const INITIAL_TIME = 5.0;
export const TARGET_SCORE = 80;

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface DuelPlayerPublicState {
  score: number;
  chopIndex: number;
  timeRemaining: number;
  maxTime: number;
  side: Side;
  alive: boolean;
  heldPowerUp: PowerUpType | null;
  segments: TreeSegmentMP[];
  activeEffects: ActiveEffect[];
  incoming: { type: PowerUpType; inChops: number }[];
}

export class DuelPlayerController {
  // public state
  score = 0;
  chopIndex = 0;
  timeRemaining = INITIAL_TIME;
  maxTime = 5.2;
  side: Side = 'left';
  alive = true;
  status: 'playing' | 'dead' | 'finished' = 'playing';
  heldPowerUp: PowerUpType | null = null;
  activeEffects: ActiveEffect[] = [];
  segments: TreeSegmentMP[] = [];
  incomingAttacks: { type: PowerUpType; inChops: number; applyAt: number }[] = [];
  futureModifiers: FutureModifier[] = [];
  nextPowerAt = 15;
  nextWedgeHits: number | null = null; // if current bottom is wedge pending

  private generator: TreeGenerator;
  private rng: () => number;
  readonly seed: string;
  private scoreForGen = 0;
  private wedgePending = false; // if bottom wedge needs second hit
  private targetScore: number;

  constructor(seed: string, _playerId: string, targetScore = TARGET_SCORE) {
    this.seed = seed;
    this.targetScore = targetScore;
    // IMPORTANT: hash ONLY the match seed — both duel players must simulate the
    // exact same world (same branches, same power offers) for fairness.
    const h = hashSeed(seed);
    this.rng = mulberry32(h);
    this.generator = new TreeGenerator({ seed: h });
    this.segments = this.generateInitial();
    this.scheduleNextPowerAt();
  }

  private generateInitial(): TreeSegmentMP[] {
    const base = this.generator.generateInitialTree(VISIBLE_SEGMENTS);
    return base.map((s, idx) => ({
      id: s.id,
      branch: s.branch,
      kind: 'normal' as const,
    }));
  }

  private scheduleNextPowerAt() {
    const jitter = 5 + Math.floor(this.rng() * 6); // 5..10
    this.nextPowerAt = this.score + 15 + jitter; // actually chopIndex based, but score==chopIndex for now
    // cap near target
    if (this.nextPowerAt > this.targetScore - 2) this.nextPowerAt = this.targetScore + 100; // no more
  }

  private randomPowerOffer(): PowerOffer {
    const offensive: PowerUpType[] = ['branchToss', 'wedge', 'sap'];
    const r = this.rng();
    // 30% chance helmet appears
    if (r < 0.3) {
      const off = offensive[Math.floor(this.rng() * offensive.length)];
      const leftFirst = this.rng() < 0.5;
      return leftFirst ? { left: 'helmet' as PowerUpType, right: off } : { left: off, right: 'helmet' as PowerUpType };
    } else {
      const a = offensive[Math.floor(this.rng() * offensive.length)];
      let b = offensive[Math.floor(this.rng() * offensive.length)];
      // avoid duplicate
      if (b === a) b = offensive[(offensive.indexOf(a) + 1) % offensive.length];
      return { left: a, right: b };
    }
  }

  private applyFutureModifiersToExisting() {
    // apply branch/wedge that were scheduled for visible indices
    // This is called after each chop to update incoming counts
    for (const inc of this.incomingAttacks) {
      inc.inChops = inc.applyAt - this.chopIndex;
    }
    this.incomingAttacks = this.incomingAttacks.filter((a) => a.inChops > 0);
  }

  // Called when opponent sends branchToss etc.
  // branchSide is passed by the caller so client prediction and server use the SAME side.
  // Returns the final branch side used (after fairness flip) for branchToss.
  scheduleIncoming(type: PowerUpType, delayChops = 4, forcedBranchSide?: BranchSide): BranchSide | undefined {
    const applyAt = this.chopIndex + delayChops;
    let branchSide: BranchSide = 'none';
    if (type === 'branchToss') {
      if (forcedBranchSide) {
        // Server-provided side — use directly (server already did fairness check)
        branchSide = forcedBranchSide;
      } else {
        branchSide = this.rng() < 0.5 ? 'left' : 'right';
        // FAIRNESS: never allow an injected branch to create 3+ consecutive
        const pos = applyAt - this.chopIndex;
        const above1 = this.segments[pos + 1];
        const above2 = this.segments[pos + 2];
        if (above1 && above2 && above1.branch === branchSide && above2.branch === branchSide) {
          branchSide = branchSide === 'left' ? 'right' : 'left';
        }
      }
    }

    // If applyAt is within visible window, mutate existing segment
    const pos = applyAt - this.chopIndex;
    if (pos >= 0 && pos < VISIBLE_SEGMENTS) {
      const seg = this.segments[pos];
      if (seg) {
        if (type === 'branchToss') {
          seg.branch = branchSide;
          seg.kind = 'normal';
        } else if (type === 'wedge') {
          seg.kind = 'wedge';
          seg.branch = 'none';
          (seg as any).wedgeHits = 0;
        }
        // sap is effect not tree mutation
      }
    } else {
      // schedule for future generation
      this.futureModifiers.push({
        applyAtChopIndex: applyAt,
        type: type === 'branchToss' ? 'branch' : type === 'wedge' ? 'wedge' : type === 'sap' ? 'sap' : 'power',
        branchSide: branchSide === 'none' ? undefined : branchSide,
      });
    }

    if (type === 'branchToss' || type === 'wedge' || type === 'sap') {
      this.incomingAttacks.push({ type, inChops: delayChops, applyAt });
      // sap activation is delayed until warning expires (handled in chop)
    }
    if (type === 'branchToss') return branchSide;
    return undefined;
  }

  // For testing: schedule at specific applyAt
  scheduleBranchAt(applyAt: number, side: BranchSide) {
    const pos = applyAt - this.chopIndex;
    if (pos >= 0 && pos < VISIBLE_SEGMENTS) {
      this.segments[pos].branch = side;
    } else {
      this.futureModifiers.push({ applyAtChopIndex: applyAt, type: 'branch', branchSide: side });
    }
    this.incomingAttacks.push({ type: 'branchToss', inChops: pos, applyAt });
  }

  private generateNextSegment(): TreeSegmentMP {
    const logicalIndex = this.chopIndex + VISIBLE_SEGMENTS;
    // check future modifiers
    const modIdx = this.futureModifiers.findIndex((m) => m.applyAtChopIndex === logicalIndex);
    if (modIdx !== -1) {
      const mod = this.futureModifiers.splice(modIdx, 1)[0];
      if (mod.type === 'branch' && mod.branchSide) {
        return { id: Date.now() + Math.floor(this.rng() * 10000), branch: mod.branchSide, kind: 'normal' };
      }
      if (mod.type === 'wedge') {
        return { id: Date.now() + Math.floor(this.rng() * 10000), branch: 'none', kind: 'wedge', wedgeHits: 0 };
      }
    }
    // power segment?
    if (logicalIndex === this.nextPowerAt) {
      const offer = this.randomPowerOffer();
      this.scheduleNextPowerAt();
      return { id: Date.now() + Math.floor(this.rng() * 10000), branch: 'none', kind: 'power', powerOffer: offer };
    }
    // normal generation
    const base = this.generator.generateSegment(this.score);
    return { id: base.id, branch: base.branch, kind: 'normal' };
  }

  chop(side: Side, _sequence: number): {
    accepted: boolean;
    gameOver?: boolean;
    reason?: 'branch' | 'wedge' | 'power';
    score: number;
    timeRemaining: number;
    side: Side;
    segments: TreeSegmentMP[];
    heldPowerUp: PowerUpType | null;
    wedged?: boolean;
    powerAcquired?: PowerUpType;
    inventoryFull?: boolean;
    helmetTriggered?: boolean;
  } {
    if (!this.alive) return { accepted: false, score: this.score, timeRemaining: this.timeRemaining, side: this.side, segments: this.segments, heldPowerUp: this.heldPowerUp };

    this.side = side;

    const danger = this.segments[0];
    if (!danger) return { accepted: false, score: this.score, timeRemaining: this.timeRemaining, side, segments: this.segments, heldPowerUp: this.heldPowerUp };

    // Wedge handling: if bottom is wedge and not yet broken
    if (danger.kind === 'wedge') {
      const hits = (danger as any).wedgeHits ?? 0;
      if (hits === 0) {
        // first hit breaks wedge
        (danger as any).wedgeHits = 1;
        // small time bonus for breaking
        const diff = getDifficulty(this.score);
        this.timeRemaining = Math.min(this.maxTime, this.timeRemaining + diff.timeBonus * 0.3);
        // do not advance tree, do not increment score/chopIndex, but keep wedge as broken
        // update incoming
        this.applyFutureModifiersToExisting();
        return {
          accepted: true,
          score: this.score,
          timeRemaining: this.timeRemaining,
          side,
          segments: this.segments,
          heldPowerUp: this.heldPowerUp,
          wedged: true,
        };
      } else {
        // second hit: treat as normal, will shift below
      }
    }

    // NOTE: power segments are caught when they ENTER the chop zone (checked
    // after the tree advances below), based on the side the player is standing
    // on at that moment. Pre-position before it arrives to choose your item.

    // Normal branch collision check after removing?
    // For wedge second hit or normal, we will shift and check new danger
    // But first need to check if current danger was branch same side? Actually in original GameController, collision is checked on new bottom after shift.
    // For duel we keep same: remove bottom, shift, generate, then check new bottom branch
    // However for wedge second hit, the wedge itself is being removed, so no branch check on its removal (wedge has none)
    // For normal, danger may have been branch but we already passed it? Wait original logic checks new bottom after shift, not current bottom.
    // Current bottom is being chopped, so its branch is irrelevant (player chops it while standing opposite? Actually logic: player stands beside trunk, bottom segment is being chopped, its branch side matters? In original, they shift first then check new bottom. So current bottom's branch not checked, only new bottom.
    // We'll replicate: shift, generate, then check new danger.

    // But need to handle sap time penalty: if active sap, reduce bonus
    const hasSap = this.activeEffects.find((e) => e.type === 'sap');
    const baseDiff = getDifficulty(this.score);
    let bonus = baseDiff.timeBonus;
    if (hasSap) {
      bonus = bonus * 0.4; // reduced to 40%
    }

    // Remove bottom
    this.segments.shift();
    this.score += 1;
    this.chopIndex += 1;

    // update sap remaining
    if (hasSap && hasSap.remaining !== undefined) {
      hasSap.remaining -= 1;
      if (hasSap.remaining <= 0) {
        this.activeEffects = this.activeEffects.filter((e) => e !== hasSap);
      }
    }

    this.maxTime = baseDiff.maxTime;
    this.timeRemaining = Math.min(this.maxTime, this.timeRemaining + bonus);

    const newSeg = this.generateNextSegment();
    this.segments.push(newSeg);

    // decrement incoming counters and activate delayed sap
    const sapToActivate: number[] = [];
    for (const inc of this.incomingAttacks) {
      inc.inChops -= 1;
      if (inc.inChops <= 0 && inc.type === 'sap') sapToActivate.push(1);
    }
    this.incomingAttacks = this.incomingAttacks.filter((a) => a.inChops > 0);
    for (let i = 0; i < sapToActivate.length; i++) {
      this.activeEffects.push({ type: 'sap', remaining: 5 });
    }

    // ---- Power-up CATCH ON ENTRY ----
    // The segment that just entered the chop zone (new bottom) is caught NOW,
    // based on the side the player is standing on. Pre-position to choose.
    let powerAcquired: PowerUpType | undefined;
    let inventoryFull = false;
    const entered = this.segments[0];
    if (entered && entered.kind === 'power' && entered.powerOffer && !(entered as any).collected) {
      (entered as any).collected = true;
      (entered as any).caughtSide = side;
      const chosen = side === 'left' ? entered.powerOffer.left : entered.powerOffer.right;
      if (!this.heldPowerUp) {
        this.heldPowerUp = chosen;
        powerAcquired = chosen;
      } else {
        inventoryFull = true;
      }
    }

    // Collision check on new bottom
    const newDanger = this.segments[0];
    if (newDanger && newDanger.branch === side) {
      // check helmet
      if (this.heldPowerUp === 'helmet') {
        // consume helmet
        this.heldPowerUp = null;
        // clear branch so not immediate death next chop? Actually branch remains but helmet absorbed; we should clear that branch to avoid instant second death
        newDanger.branch = 'none';
        return {
          accepted: true,
          score: this.score,
          timeRemaining: this.timeRemaining,
          side,
          segments: this.segments,
          heldPowerUp: this.heldPowerUp,
          helmetTriggered: true,
        };
      }
      this.alive = false;
      this.status = 'dead';
      return {
        accepted: true,
        gameOver: true,
        reason: 'branch',
        score: this.score,
        timeRemaining: this.timeRemaining,
        side,
        segments: this.segments,
        heldPowerUp: this.heldPowerUp,
      };
    }

    // win check
    if (this.score >= this.targetScore) {
      this.status = 'finished';
      // alive stays true but finished
    }

    return {
      accepted: true,
      score: this.score,
      timeRemaining: this.timeRemaining,
      side,
      segments: this.segments,
      heldPowerUp: this.heldPowerUp,
      powerAcquired,
      inventoryFull,
    } as any;
  }

  usePowerUp(type: PowerUpType): boolean {
    if (this.heldPowerUp !== type) return false;
    if (!this.alive) return false;
    // helmet is defensive, not used offensively via this call? But helmet is triggered automatically, not via usePowerUp
    // For offensive, we consume held and return true to signal server to apply to opponent
    // For helmet, using would activate shield? But we already treat helmet as passive, so using not needed
    if (type === 'helmet') return false;
    this.heldPowerUp = null;
    return true;
  }

  update(dt: number) {
    if (!this.alive || this.status !== 'playing') return;
    const diff = getDifficulty(this.score);
    this.timeRemaining -= dt * diff.drainPerSecond;
    if (this.timeRemaining <= 0) {
      this.timeRemaining = 0;
      this.alive = false;
      this.status = 'dead';
    }
  }

  getSnapshot(): DuelPlayerPublicState {
    return {
      score: this.score,
      chopIndex: this.chopIndex,
      timeRemaining: this.timeRemaining,
      maxTime: this.maxTime,
      side: this.side,
      alive: this.alive,
      heldPowerUp: this.heldPowerUp,
      segments: this.segments.slice(0, 5), // only send visible for debug? but need all?
      activeEffects: [...this.activeEffects],
      incoming: this.incomingAttacks.map((a) => ({ type: a.type, inChops: a.inChops })),
    };
  }

  isFinished(): boolean {
    return this.score >= this.targetScore;
  }
}
