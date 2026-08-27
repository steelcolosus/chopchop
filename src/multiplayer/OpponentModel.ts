export interface OpponentState {
  id: string;
  name: string;
  score: number;
  chopIndex: number;
  side: 'left' | 'right';
  alive: boolean;
  connected: boolean;
  heldPowerUp: string | null;
  timeRemaining?: number;
}

export class OpponentModel {
  state: OpponentState | null = null;

  updateFromSnapshot(p: any) {
    this.state = {
      id: p.id,
      name: p.name,
      score: p.score,
      chopIndex: p.chopIndex,
      side: p.side,
      alive: p.alive,
      connected: p.connected,
      heldPowerUp: p.heldPowerUp,
      timeRemaining: p.timeRemaining,
    };
  }

  updateChop(side: 'left' | 'right', score: number, chopIndex: number) {
    if (!this.state) {
      this.state = { id: 'opponent', name: 'Opponent', score, chopIndex, side, alive: true, connected: true, heldPowerUp: null };
    } else {
      this.state.side = side;
      this.state.score = score;
      this.state.chopIndex = chopIndex;
    }
  }
}
