import { describe, it, expect } from 'vitest';
import { getDifficulty } from './DifficultySystem';

describe('DifficultySystem', () => {
  it('drain increases with score', () => {
    const d0 = getDifficulty(0).drainPerSecond;
    const d20 = getDifficulty(20).drainPerSecond;
    const d50 = getDifficulty(50).drainPerSecond;
    const d100 = getDifficulty(100).drainPerSecond;
    const d200 = getDifficulty(200).drainPerSecond;
    expect(d20).toBeGreaterThan(d0);
    expect(d50).toBeGreaterThan(d20);
    expect(d100).toBeGreaterThan(d50);
    expect(d200).toBeGreaterThan(d100);
  });

  it('bonus never increases after threshold', () => {
    const b0 = getDifficulty(0).timeBonus;
    const b50 = getDifficulty(50).timeBonus;
    const b150 = getDifficulty(150).timeBonus;
    expect(b50).toBeLessThanOrEqual(b0);
    expect(b150).toBeLessThanOrEqual(b50);
  });

  it('difficulty thresholds match spec: 0-20 relaxed, 20-50 faster', () => {
    expect(getDifficulty(10).drainPerSecond).toBeLessThan(getDifficulty(30).drainPerSecond);
    expect(getDifficulty(30).drainPerSecond).toBeLessThan(getDifficulty(75).drainPerSecond);
  });

  it('maxTime stable', () => {
    expect(getDifficulty(0).maxTime).toBe(getDifficulty(1000).maxTime);
  });
});
