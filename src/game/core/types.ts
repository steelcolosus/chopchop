export type Side = 'left' | 'right';
export type BranchSide = Side | 'none';

export interface TreeSegment {
  id: number;
  branch: BranchSide;
}

export type GameStatus = 'ready' | 'playing' | 'gameOver';

export interface GameState {
  playerSide: Side;
  segments: TreeSegment[];
  score: number;
  highScore: number;
  timeRemaining: number;
  maxTime: number;
  status: GameStatus;
}

export const GameAction = {
  ChopLeft: 'ChopLeft',
  ChopRight: 'ChopRight',
  Restart: 'Restart',
} as const;
export type GameAction = typeof GameAction[keyof typeof GameAction];
