import { describe, it, expect } from 'vitest';
import { GameController } from './GameController';

describe('GameController collision', () => {
  it('player LEFT + branch LEFT -> game over', () => {
    const c = new GameController(0, 1);
    // force bottom segment to left branch
    c.state.segments[0] = { id: 999, branch: 'left' };
    // need to ensure after chop the *new* bottom is left, so set index 1 also left
    // After chop: shift removes index 0, then push new top, new bottom is old index 1
    c.state.segments[1] = { id: 1000, branch: 'left' };
    c.state.status = 'playing';
    const res = c.chop('left');
    expect(res.gameOver).toBe(true);
    expect(c.state.status).toBe('gameOver');
  });

  it('player LEFT + branch RIGHT -> safe', () => {
    const c = new GameController(0, 2);
    c.state.segments[0] = { id: 999, branch: 'left' };
    c.state.segments[1] = { id: 1000, branch: 'right' };
    c.state.status = 'playing';
    const res = c.chop('left');
    expect(res.gameOver).toBe(false);
    expect(c.state.status).toBe('playing');
  });

  it('player RIGHT + branch RIGHT -> game over', () => {
    const c = new GameController(0, 3);
    c.state.segments[0] = { id: 999, branch: 'none' };
    c.state.segments[1] = { id: 1000, branch: 'right' };
    c.state.status = 'playing';
    const res = c.chop('right');
    expect(res.gameOver).toBe(true);
  });

  it('player RIGHT + branch LEFT -> safe', () => {
    const c = new GameController(0, 4);
    c.state.segments[0] = { id: 999, branch: 'none' };
    c.state.segments[1] = { id: 1000, branch: 'left' };
    c.state.status = 'playing';
    const res = c.chop('right');
    expect(res.gameOver).toBe(false);
  });

  it('NONE branch always safe', () => {
    const c = new GameController(0, 5);
    c.state.segments[1] = { id: 1000, branch: 'none' };
    c.state.status = 'playing';
    expect(c.chop('left').gameOver).toBe(false);
    c.state.segments[1] = { id: 1001, branch: 'none' };
    expect(c.chop('right').gameOver).toBe(false);
  });

  it('each chop increases score by 1', () => {
    const c = new GameController(0, 10);
    c.state.status = 'playing';
    // make safe chops by setting upcoming branches to opposite side
    for (let i = 0; i < 5; i++) {
      c.state.segments[1] = { id: 2000 + i, branch: 'none' };
      c.chop('left');
    }
    expect(c.state.score).toBe(5);
  });

  it('timer decreases and causes game over', () => {
    const c = new GameController(0, 11);
    c.state.status = 'playing';
    c.state.timeRemaining = 0.5;
    c.update(2.0);
    expect(c.state.status).toBe('gameOver');
  });

  it('chopping restores time', () => {
    const c = new GameController(0, 12);
    c.state.status = 'playing';
    c.state.timeRemaining = 2.0;
    c.state.segments[1] = { id: 99, branch: 'none' };
    const before = c.state.timeRemaining;
    c.chop('left');
    expect(c.state.timeRemaining).toBeGreaterThan(before);
  });

  it('segments always maintain VISIBLE_SEGMENTS count after chop', () => {
    const c = new GameController(0, 13);
    const n = c.state.segments.length;
    c.state.status = 'playing';
    c.state.segments[1] = { id: 99, branch: 'none' };
    c.chop('left');
    expect(c.state.segments.length).toBe(n);
  });
});
