import { describe, it, expect, vi } from 'vitest';
import { DuelRoom } from '../../server/src/rooms/DuelRoom.js'; // will be resolved via tsx? For vitest we need to import via relative to src
// Instead import via src path
import { DuelPlayerController } from '../game/core/DuelController';

// Mock ws
function mockWs() {
  const sent: any[] = [];
  const ws: any = {
    readyState: 1, // OPEN
    send: (data: string) => sent.push(JSON.parse(data)),
    sent,
    on: () => {},
    ping: () => {},
    terminate: () => {},
  };
  return ws;
}

describe('DuelRoom integration (two tabs)', () => {
  it('two players can join, get countdown, and play to 80', async () => {
    const room = new DuelRoom('TEST');
    const ws1 = mockWs();
    const ws2 = mockWs();

    const p1 = room.addPlayer(ws1, 'Alice');
    const p2 = room.addPlayer(ws2, 'Bob');

    expect(room['players'].length).toBe(2);
    // should have sent roomJoined to both
    expect(ws1.sent.some((m:any)=>m.type==='roomJoined')).toBe(true);
    expect(ws2.sent.some((m:any)=>m.type==='roomJoined')).toBe(true);
    expect(ws1.sent.some((m:any)=>m.type==='opponentJoined')).toBe(true);

    // room should be in countdown or playing after auto-start
    // Since maybeStartCountdown triggers immediately, status should be countdown
    expect(['countdown','playing','waiting']).toContain((room as any).status);

    // Fast-forward countdown: set status to playing manually for test
    (room as any).status = 'playing';
    // clear timer to avoid interference
    if ((room as any).countdownTimer) clearTimeout((room as any).countdownTimer);
    if ((room as any).timerInterval) clearInterval((room as any).timerInterval);

    // Simulate Alice chopping to 80
    // Ensure segments are safe
    for (let i=0; i<80; i++) {
      // make next danger safe
      const ctrl = p1.controller;
      // ensure next segment is not branch on side we will chop (alternate)
      const side = i % 2 === 0 ? 'left' : 'right';
      // force next danger to opposite side or none to avoid death
      if (ctrl.segments[1]) {
        ctrl.segments[1].branch = side === 'left' ? 'right' : 'left';
        // ensure not wedge/power
        ctrl.segments[1].kind = 'normal';
      }
      // also ensure current bottom is not wedge/power that would affect score
      if (ctrl.segments[0].kind !== 'normal') {
        ctrl.segments[0].kind = 'normal';
        ctrl.segments[0].branch = 'none';
      }
      room.handleChop(ws1, side as any, i);
      if ((room as any).status === 'finished') break;
    }

    expect(p1.controller.score).toBeGreaterThanOrEqual(80);
    expect((room as any).status).toBe('finished');
    expect((room as any).winnerId).toBe(p1.id);

    // check that Bob received opponentChop messages
    const oppChops = ws2.sent.filter((m:any)=>m.type==='opponentChop');
    expect(oppChops.length).toBeGreaterThan(70);

    // check that Alice received chopAccepted
    const accepted = ws1.sent.filter((m:any)=>m.type==='chopAccepted');
    expect(accepted.length).toBeGreaterThan(70);
  });

  it('powerUp: branch toss telegraphed 4 ahead and not immediate death', () => {
    const room = new DuelRoom('TEST2');
    const ws1 = mockWs();
    const ws2 = mockWs();
    const p1 = room.addPlayer(ws1,'A');
    const p2 = room.addPlayer(ws2,'B');
    (room as any).status='playing';
    if ((room as any).countdownTimer) clearTimeout((room as any).countdownTimer);
    if ((room as any).timerInterval) clearInterval((room as any).timerInterval);

    // give p1 a branchToss
    p1.controller.heldPowerUp = 'branchToss';
    // use it
    room.handleUsePowerUp(ws1, 'branchToss');
    expect(p1.controller.heldPowerUp).toBeNull();
    // p2 should have incoming
    expect(p2.controller.incomingAttacks.length).toBe(1);
    expect(p2.controller.incomingAttacks[0].inChops).toBe(4);
    // current danger should still be safe
    const danger = p2.controller.segments[0].branch;
    // after 4 chops, the branch should appear at pos0
    // simulate 3 safe chops, then 4th should be the branch
    for (let i=0;i<3;i++) {
      const side = p2.controller.segments[1].branch === 'left' ? 'right' : 'left';
      // ensure safe
      if (p2.controller.segments[1].branch === side) p2.controller.segments[1].branch = 'none';
      room.handleChop(ws2, side as any, i);
      expect(p2.controller.alive).toBe(true);
    }
    // The tossed branch (or any generated branch) must be survivable by
    // reading the tree: pick the side opposite to the NEXT bottom segment.
    let seq = 10;
    let tossedBranchReached = false;
    for (let guard = 0; guard < 8 && p2.controller.alive; guard++) {
      const incoming = p2.controller.incomingAttacks[0];
      const dangerNow = p2.controller.segments[0].branch;
      if (incoming === undefined && !tossedBranchReached) {
        // toss not yet consumed — keep chopping safely
      } else if (dangerNow !== 'none') {
        tossedBranchReached = true;
      }
      // always choose the safe side of what will become the new bottom AFTER this chop
      const upcoming = p2.controller.segments[1];
      if (upcoming && upcoming.branch !== 'none') {
        const safeSide = upcoming.branch === 'left' ? 'right' : 'left';
        room.handleChop(ws2, safeSide as any, seq++);
      } else {
        room.handleChop(ws2, 'left', seq++);
      }
      if (tossedBranchReached) break;
    }
    expect(p2.controller.alive).toBe(true);
    // the scheduled attack was consumed without unavoidable death
    expect(p2.controller.incomingAttacks.length).toBe(0);
    expect(p2.controller.alive).toBe(true);
  });

  it('rematch works', async () => {
    const room = new DuelRoom('TEST3');
    const ws1 = mockWs();
    const ws2 = mockWs();
    room.addPlayer(ws1,'A');
    room.addPlayer(ws2,'B');
    (room as any).status='finished';
    (room as any).winnerId='p1';
    // first player requests rematch → waiting state
    room.handleRematch(ws1);
    expect((room['players'][0]).wantsRematch).toBe(true);
    expect(room['players'][1].wantsRematch).toBe(false);
    // other player notified
    expect(ws2.sent.some((m:any)=>m.type==='rematchRequested' && m.playerName)).toBe(true);
    // requester told to wait
    expect(ws1.sent.some((m:any)=>m.type==='rematchRequested' && m.waitingFor)).toBe(true);

    // second player accepts → both accepted, countdown starts (after brief setTimeout)
    room.handleRematch(ws2);
    expect(ws1.sent.some((m:any)=>m.type==='rematchAccepted')).toBe(true);
    expect(ws2.sent.some((m:any)=>m.type==='rematchAccepted')).toBe(true);
    // status transitions: startCountdown happens in a 300ms setTimeout
    await new Promise(r => setTimeout(r, 500));
    expect(['countdown','playing']).toContain((room as any).status);
  });

  it('disconnect grace', async () => {
    const room = new DuelRoom('TEST4');
    const ws1 = mockWs();
    const ws2 = mockWs();
    room.addPlayer(ws1,'A');
    room.addPlayer(ws2,'B');
    (room as any).status='playing';
    // disconnect ws2
    room.handleDisconnect(ws2);
    expect(ws1.sent.some((m:any)=>m.type==='opponentDisconnected')).toBe(true);
    expect((room as any).players.find((p:any)=>p.id===room['players'][1].id).connected).toBe(false);
    // reconnect with token
    const token = room['players'][1].reconnectToken;
    const ws2b = mockWs();
    const reconnected = room.tryReconnect(ws2b, token);
    expect(reconnected).not.toBeNull();
    expect(reconnected?.connected).toBe(true);
  });
});
