export type Side = 'left' | 'right';
export type BranchSide = Side | 'none';

export type PowerUpType = 'branchToss' | 'wedge' | 'sap' | 'helmet';

export interface PowerOffer {
  left: PowerUpType;
  right: PowerUpType;
}

export type SegmentKind = 'normal' | 'power' | 'wedge';

export interface TreeSegmentMP {
  id: number;
  branch: BranchSide;
  kind: SegmentKind;
  powerOffer?: PowerOffer; // if kind === 'power'
  wedgeHits?: number; // 0 or 1 for wedge segments
}

export type EffectType = PowerUpType;

export interface ActiveEffect {
  type: EffectType;
  remaining?: number; // for sap
}

export interface FutureModifier {
  applyAtChopIndex: number;
  type: 'branch' | 'wedge' | 'sap' | 'power';
  branchSide?: BranchSide; // for branch toss
  powerOffer?: PowerOffer;
}

// Match config
export const TARGET_SCORE = 80;
export const COUNTDOWN_MS = 3000;
export const RECONNECT_GRACE_MS = 10000;
