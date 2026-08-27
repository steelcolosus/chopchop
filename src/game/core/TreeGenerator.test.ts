import { describe, it, expect } from 'vitest';
import { TreeGenerator } from './TreeGenerator';

describe('TreeGenerator', () => {
  it('only returns valid branch states', () => {
    const gen = new TreeGenerator({ seed: 12345 });
    for (let score = 0; score < 200; score += 5) {
      for (let i = 0; i < 20; i++) {
        const s = gen.generateSegment(score);
        expect(['left', 'right', 'none']).toContain(s.branch);
      }
    }
  });

  it('respects constraints: no 3 consecutive same side', () => {
    const gen = new TreeGenerator({ seed: 42 });
    const branches: string[] = [];
    for (let i = 0; i < 500; i++) branches.push(gen.generateSegment(Math.floor(i / 10)).branch);
    for (let i = 2; i < branches.length; i++) {
      const a = branches[i - 2], b = branches[i - 1], c = branches[i];
      if (a !== 'none' && a === b && b === c) {
        throw new Error(`found 3 consecutive ${a} at ${i}`);
      }
    }
  });

  it('respects constraints: no 4 consecutive none', () => {
    const gen = new TreeGenerator({ seed: 99 });
    const branches: string[] = [];
    for (let i = 0; i < 500; i++) branches.push(gen.generateSegment(Math.floor(i / 5)).branch);
    for (let i = 3; i < branches.length; i++) {
      const window = branches.slice(i - 3, i + 1);
      expect(window.every((b) => b === 'none')).toBe(false);
    }
  });

  it('is reproducible with same seed', () => {
    const g1 = new TreeGenerator({ seed: 777 });
    const g2 = new TreeGenerator({ seed: 777 });
    for (let i = 0; i < 50; i++) {
      expect(g1.generateSegment(i).branch).toBe(g2.generateSegment(i).branch);
    }
  });

  it('branch probability increases with score', () => {
    const countBranches = (seed: number, score: number, n = 1000) => {
      const g = new TreeGenerator({ seed });
      let c = 0;
      for (let i = 0; i < n; i++) if (g.generateSegment(score).branch !== 'none') c++;
      return c / n;
    };
    const low = countBranches(123, 0);
    const high = countBranches(123, 120);
    expect(high).toBeGreaterThan(low);
    expect(low).toBeGreaterThan(0.2);
    expect(high).toBeLessThan(0.9);
  });

  it('initial tree has 2 safe segments', () => {
    const g = new TreeGenerator({ seed: 1 });
    const segs = g.generateInitialTree(14);
    expect(segs[0].branch).toBe('none');
    expect(segs[1].branch).toBe('none');
  });
});
