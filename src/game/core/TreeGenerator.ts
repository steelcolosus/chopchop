import type { BranchSide } from './types';

// Simple seeded RNG (mulberry32)
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TreeGeneratorOptions {
  seed?: number;
  initialBranchProb?: number;
}

export class TreeGenerator {
  private rng: () => number;
  private nextId = 0;
  private history: BranchSide[] = [];
  private leftCount = 0;
  private rightCount = 0;

  constructor(opts: TreeGeneratorOptions = {}) {
    const seed = opts.seed ?? Math.floor(Math.random() * 1e9);
    this.rng = mulberry32(seed);
  }

  /** branch probability 0..1 based on score */
  private branchProbForScore(score: number): number {
    // 0.40 at score 0 -> 0.70 at 100+, smooth lerp
    const t = Math.min(score / 120, 1);
    return 0.4 + t * 0.3;
  }

  generateSegment(score: number): { id: number; branch: BranchSide } {
    const p = this.branchProbForScore(score);
    let branch: BranchSide = 'none';

    // constraint: avoid 3+ consecutive same side
    // constraint: avoid 4+ consecutive NONE (force branch)
    const last = this.history.slice(-4);
    const last3None = last.length >= 3 && last.slice(-3).every((b) => b === 'none');
    const last2SameSide =
      last.length >= 2 && last[last.length - 1] !== 'none' && last[last.length - 1] === last[last.length - 2];

    const r = this.rng();

    if (last3None) {
      // force a branch
      branch = r < 0.5 ? 'left' : 'right';
      // balance bias
      if (this.leftCount > this.rightCount + 2) branch = 'right';
      else if (this.rightCount > this.leftCount + 2) branch = 'left';
    } else if (last2SameSide) {
      // avoid third same side: allow NONE or opposite
      if (r < p * 0.5) {
        branch = last[last.length - 1] === 'left' ? 'right' : 'left';
      } else {
        branch = 'none';
      }
    } else {
      if (r < p) {
        // choose side with balance bias
        let bias = 0;
        if (this.leftCount > this.rightCount + 1) bias = -0.15;
        else if (this.rightCount > this.leftCount + 1) bias = 0.15;
        const r2 = this.rng() + bias;
        branch = r2 < 0.5 ? 'left' : 'right';
      } else {
        branch = 'none';
      }
    }

    // clamp to valid
    if (branch !== 'left' && branch !== 'right' && branch !== 'none') branch = 'none';

    this.history.push(branch);
    if (this.history.length > 20) this.history.shift();
    if (branch === 'left') this.leftCount++;
    if (branch === 'right') this.rightCount++;

    const seg = { id: this.nextId++, branch };
    return seg;
  }

  /** Generate initial tree: first 2 segments should be NONE to give player start safety */
  generateInitialTree(count: number): { id: number; branch: BranchSide }[] {
    const segs: { id: number; branch: BranchSide }[] = [];
    for (let i = 0; i < count; i++) {
      if (i < 2) {
        segs.push({ id: this.nextId++, branch: 'none' });
        this.history.push('none');
      } else {
        segs.push(this.generateSegment(0));
      }
    }
    return segs;
  }

  reset(seed?: number) {
    const s = seed ?? Math.floor(Math.random() * 1e9);
    this.rng = mulberry32(s);
    this.nextId = 0;
    this.history = [];
    this.leftCount = 0;
    this.rightCount = 0;
  }
}
