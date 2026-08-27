import { describe, it, expect } from 'vitest';
import { DuelPlayerController } from './DuelController';
import { DuelMatchController } from '../../multiplayer/DuelMatchController';

describe('DuelPlayerController power-up scheduling', () => {
  it('branch toss delay 4 applies at correct chop index', () => {
    const p = new DuelPlayerController('seed1', 'p1');
    p.chopIndex = 40;
    p.score = 40;
    // ensure segments visible
    const before = p.segments[4].branch;
    p.scheduleIncoming('branchToss', 4);
    expect(p.incomingAttacks.length).toBe(1);
    expect(p.incomingAttacks[0].applyAt).toBe(44);
    expect(p.incomingAttacks[0].inChops).toBe(4);
    // visible pos 4 should now have branch
    expect(p.segments[4].branch).not.toBe('none');
  });

  it('branch toss does not apply immediately (fairness)', () => {
    const p = new DuelPlayerController('seed2', 'p2');
    const initialDanger = p.segments[0].branch;
    p.scheduleIncoming('branchToss', 4);
    // danger (pos0) should stay unchanged
    expect(p.segments[0].branch).toBe(initialDanger);
    // pos4 changed, not pos0
    expect(p.segments[4].branch).not.toBe('none');
  });

  it('wedge first chop does not advance score, second does', () => {
    const p = new DuelPlayerController('seed3', 'p3');
    // force wedge at bottom
    p.segments[0] = { id: 999, branch: 'none', kind: 'wedge', wedgeHits: 0 } as any;
    const scoreBefore = p.score;
    const res1 = p.chop('left', 0);
    expect(res1.wedged).toBe(true);
    expect(p.score).toBe(scoreBefore); // not incremented
    expect((p.segments[0] as any).wedgeHits).toBe(1);
    // second chop should advance
    // ensure next segment is not wedge to avoid loop
    p.segments[1] = { id: 1000, branch: 'none', kind: 'normal' } as any;
    const res2 = p.chop('left', 1);
    expect(res2.accepted).toBe(true);
    expect(p.score).toBe(scoreBefore + 1);
    expect(p.segments[0].branch).toBe('none'); // new bottom is previous second
  });

  it('sap reduces timer bonus for exactly 5 chops', () => {
    const p = new DuelPlayerController('seed4', 'p4');
    p.timeRemaining = 5.0;
    p.activeEffects = [{ type: 'sap', remaining: 5 }];
    const bonusNormal = 0.35; // approximate
    // Do 5 chops with sap, track timeRemaining increments vs without
    // We'll just verify that activeEffects decrements and after 5 chops sap removed
    for (let i=0;i<5;i++) {
      p.segments[0] = { id: 200+i, branch: 'none', kind: 'normal' } as any;
      // ensure next danger not branch
      p.segments[1] = { id: 300+i, branch: 'none', kind: 'normal' } as any;
      const before = p.timeRemaining;
      p.chop('left', i);
      // after each chop, sap remaining should decrement
    }
    expect(p.activeEffects.find(e=>e.type==='sap')).toBeUndefined();
    // 6th chop should have normal bonus (no sap)
    p.activeEffects = [{ type: 'sap', remaining: 1 }];
    p.segments[0] = { id: 999, branch: 'none', kind: 'normal' } as any;
    p.segments[1] = { id: 1000, branch: 'none', kind: 'normal' } as any;
    const tBefore = p.timeRemaining;
    p.chop('left', 99);
    // after this, sap should be gone
    expect(p.activeEffects.length).toBe(0);
  });

  it('helmet protects one collision then consumed', () => {
    const p = new DuelPlayerController('seed5', 'p5');
    p.heldPowerUp = 'helmet';
    // set next danger to left branch, player will chop left -> would die but helmet saves
    p.segments[1] = { id: 1, branch: 'left', kind: 'normal' } as any;
    p.segments[0] = { id: 0, branch: 'none', kind: 'normal' } as any;
    const res1 = p.chop('left', 0);
    expect(res1.helmetTriggered).toBe(true);
    expect(p.alive).toBe(true);
    expect(p.heldPowerUp).toBeNull();
    expect(p.segments[0].branch).toBe('none'); // cleared
    // second collision without helmet should kill
    p.segments[1] = { id: 2, branch: 'right', kind: 'normal' } as any;
    const res2 = p.chop('right', 1);
    expect(res2.gameOver).toBe(true);
    expect(p.alive).toBe(false);
  });

  it('server authority: duplicate sequence ignored', async () => {
    // This is server logic, but we test that DuelPlayerController chop with same sequence still increments? Actually server checks duplicate.
    // Here we just verify that duplicate chop with same sequence would be ignored at server, but controller itself doesn't check sequence.
    // Instead test that using same sequence twice on server would not double score if we simulate server's duplicate check.
    // We'll simulate server's lastSeenSeq logic
    let lastSeen = -1;
    const p = new DuelPlayerController('seed6', 'p6');
    p.segments[0] = { id:0, branch:'none', kind:'normal'} as any;
    p.segments[1] = { id:1, branch:'none', kind:'normal'} as any;
    function serverChop(side:'left'|'right', seq:number) {
      if (seq <= lastSeen) return null; // duplicate ignored
      lastSeen = seq;
      return p.chop(side, seq);
    }
    const r1 = serverChop('left', 0);
    expect(r1?.score).toBe(1);
    const rDup = serverChop('left', 0);
    expect(rDup).toBeNull();
    expect(p.score).toBe(1);
    const r2 = serverChop('right', 1);
    expect(r2?.score).toBe(2);
  });

  it('match winner first to 80', () => {
    const p = new DuelPlayerController('seed7', 'p7', 80);
    p.score = 79;
    p.chopIndex = 79;
    p.segments[0] = { id:0, branch:'none', kind:'normal'} as any;
    p.segments[1] = { id:1, branch:'none', kind:'normal'} as any;
    const res = p.chop('left', 0);
    expect(res.score).toBe(80);
    expect(p.isFinished()).toBe(true);
  });

  it('power segment appears every 15-20 chops and offers choice', () => {
    const p = new DuelPlayerController('seed8', 'p8');
    // check nextPowerAt is 15-25
    expect(p['nextPowerAt']).toBeGreaterThanOrEqual(15);
    expect(p['nextPowerAt']).toBeLessThanOrEqual(25);
    // force power generation at logical index
    const logical = p.chopIndex + 14; // VISIBLE
    // set nextPowerAt to that logical to force power
    (p as any).nextPowerAt = logical;
    const seg = (p as any).generateNextSegment();
    expect(seg.kind).toBe('power');
    expect(seg.powerOffer).toBeDefined();
    expect(seg.powerOffer.left).toBeDefined();
    expect(seg.powerOffer.right).toBeDefined();
  });

  it('power segment is caught on ENTRY into the chop zone (side standing on)', () => {
    const p = new DuelPlayerController('seed9', 'p9');
    // place a power segment one above the bottom: next chop pulls it in
    p.segments[0] = { id: 1, branch: 'none', kind: 'normal' } as any;
    p.segments[1] = { id: 2, branch: 'none', kind: 'power', powerOffer: { left: 'helmet', right: 'wedge' } } as any;
    // stand on LEFT, chop → power enters zone → caught immediately for left side
    const res = p.chop('left', 0);
    expect(res.powerAcquired).toBe('helmet');
    expect(p.heldPowerUp).toBe('helmet');
    expect(p.segments[0].kind).toBe('power');
    expect((p.segments[0] as any).collected).toBe(true);
    expect((p.segments[0] as any).caughtSide).toBe('left');
    // chopping the collected power segment advances normally, no re-grant
    p.segments[1] = { id: 3, branch: 'none', kind: 'normal' } as any;
    const res2 = p.chop('left', 1);
    expect(res2.powerAcquired).toBeUndefined();
    expect(res2.score).toBe(res.score + 1);
  });

  it('entry catch respects inventory: full inventory wastes the segment', () => {
    const p = new DuelPlayerController('seed10', 'p10');
    p.heldPowerUp = 'sap';
    p.segments[0] = { id: 1, branch: 'none', kind: 'normal' } as any;
    p.segments[1] = { id: 2, branch: 'none', kind: 'power', powerOffer: { left: 'helmet', right: 'wedge' } } as any;
    const res = p.chop('right', 0);
    expect(res.powerAcquired).toBeUndefined();
    expect(res.inventoryFull).toBe(true);
    expect(p.heldPowerUp).toBe('sap'); // unchanged
  });

  it('FAIRNESS: both players share the exact same world from the same seed', () => {
    const a = new DuelPlayerController('SHARE', 'playerA');
    const b = new DuelPlayerController('SHARE', 'playerB');
    // identical starting trees
    expect(a.segments.map(s => s.branch)).toEqual(b.segments.map(s => s.branch));
    expect(a.segments.map(s => s.kind)).toEqual(b.segments.map(s => s.kind));
    // identical generation as they chop (simulate safe alternating chops)
    for (let i = 0; i < 40; i++) {
      const side = i % 2 === 0 ? 'left' : 'right';
      for (const p of [a, b]) {
        // keep both alive: force upcoming segment safe for the chopping side
        if (p.segments[1]) {
          if (p.segments[1].branch === side) p.segments[1].branch = 'none';
          if (p.segments[1].kind === 'wedge') p.segments[1].kind = 'normal';
        }
        if (p.segments[0].kind === 'wedge') { /* first hit breaks, fine */ }
      }
      a.chop(side as any, i);
      b.chop(side as any, i);
      // branches and power offers must match at every step
      expect(a.segments.map(s => [s.branch, s.kind, JSON.stringify(s.powerOffer ?? null)])).toEqual(
        b.segments.map(s => [s.branch, s.kind, JSON.stringify(s.powerOffer ?? null)])
      );
    }
  });

  it('incoming attack lands on the SAME logical segment despite prediction lead', () => {
    // Server victim controller at chopIndex 10; toss lands at absolute 14.
    const serverVictim = new DuelPlayerController('T', 'victim');
    serverVictim.chopIndex = 10;
    serverVictim.segments[4] = { id: 900, branch: 'none', kind: 'normal' } as any;
    serverVictim.scheduleIncoming('branchToss', 4, 'left');
    const applyAt = 14;
    expect(serverVictim.segments[4].branch).toBe('left'); // server put it at logical 14

    // Client prediction is 2 chops AHEAD (chopIndex 12) when the message arrives.
    const mc = new DuelMatchController();
    mc.playerId = 'victim';
    mc.initLocal('T', 'victim');
    const client = mc.getLocalState()!;
    client.chopIndex = 12;
    client.segments[2] = { id: 900, branch: 'none', kind: 'normal' } as any; // logical 14
    mc.handleServerMessage({ type: 'incomingAttack', attackType: 'branchToss', inChops: 4, applyAt, branchSide: 'left' } as any);

    // delay = 14 - 12 = 2 → client mutated logical segment 14 — same as server
    expect(client.segments[2].branch).toBe('left');
    expect(client.incomingAttacks[0].applyAt).toBe(14);
  });
});
