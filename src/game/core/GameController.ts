import type { GameState, Side, BranchSide } from './types';
import { TreeGenerator } from './TreeGenerator';
import { getDifficulty } from './DifficultySystem';

export const VISIBLE_SEGMENTS = 14;
export const INITIAL_TIME = 5.0;

export class GameController {
  state: GameState;
  private generator: TreeGenerator;

  constructor(highScore = 0, seed?: number) {
    this.generator = new TreeGenerator({ seed });
    this.state = this.createInitialState(highScore);
  }

  private createInitialState(highScore: number): GameState {
    const segs = this.generator.generateInitialTree(VISIBLE_SEGMENTS);
    return {
      playerSide: 'left',
      segments: segs,
      score: 0,
      highScore,
      timeRemaining: INITIAL_TIME,
      maxTime: 5.2,
      status: 'ready',
    };
  }

  reset(highScore?: number) {
    const hs = highScore ?? this.state.highScore;
    this.generator.reset();
    this.state = this.createInitialState(hs);
  }

  /** Start playing on first chop */
  private ensurePlaying() {
    if (this.state.status === 'ready') {
      this.state.status = 'playing';
    }
  }

  chop(side: Side): { gameOver: boolean; reason?: 'branch' | 'time' } {
    if (this.state.status === 'gameOver') return { gameOver: true };

    this.ensurePlaying();

    // Immediate collision check would be after removal, but we set player side first
    this.state.playerSide = side;

    // Remove bottom segment (index 0 is bottom)
    const removed = this.state.segments.shift();
    // Score increment even if removed had no branch; it's the segment just chopped
    if (this.state.status === 'playing') {
      this.state.score += 1;
      if (this.state.score > this.state.highScore) {
        this.state.highScore = this.state.score;
      }
      // regenerate difficulty maxTime tracking (for time bar scaling)
      const diff = getDifficulty(this.state.score);
      this.state.maxTime = diff.maxTime;
      // restore time
      this.state.timeRemaining = Math.min(this.state.maxTime, this.state.timeRemaining + diff.timeBonus);
    }

    // Generate new top segment
    const newSeg = this.generator.generateSegment(this.state.score);
    this.state.segments.push(newSeg);

    // Collision check: now bottom segment (index 0) is at player's height
    // But need to consider that the player chops at bottom position.
    // If that segment has branch on same side as player -> game over
    const danger = this.state.segments[0];
    if (danger && danger.branch === side) {
      this.state.status = 'gameOver';
      return { gameOver: true, reason: 'branch' };
    }

    return { gameOver: false };
  }

  /** Call each frame with delta in seconds */
  update(dt: number) {
    if (this.state.status !== 'playing') return;

    const diff = getDifficulty(this.state.score);
    this.state.timeRemaining -= dt * diff.drainPerSecond;

    if (this.state.timeRemaining <= 0) {
      this.state.timeRemaining = 0;
      this.state.status = 'gameOver';
    }
  }

  isGameOver(): boolean {
    return this.state.status === 'gameOver';
  }

  getDangerBranch(): BranchSide {
    return this.state.segments[0]?.branch ?? 'none';
  }

  // Exposed for debug/tests
  getSegments(): import('./types').TreeSegment[] {
    return this.state.segments;
  }
}
