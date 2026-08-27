export interface DifficultyParams {
  drainPerSecond: number;
  timeBonus: number;
  maxTime: number;
}

export function getDifficulty(score: number): DifficultyParams {
  // Smooth progression
  // drain increases, bonus decreases slightly
  let drain: number;
  let bonus: number;
  const maxTime = 5.2;

  if (score < 20) {
    const t = score / 20;
    drain = 0.30 + t * 0.10; // 0.30 -> 0.40
    bonus = 0.38 - t * 0.03; // 0.38 -> 0.35
  } else if (score < 50) {
    const t = (score - 20) / 30;
    drain = 0.40 + t * 0.18; // 0.40 -> 0.58
    bonus = 0.35 - t * 0.05; // 0.35 -> 0.30
  } else if (score < 100) {
    const t = (score - 50) / 50;
    drain = 0.58 + t * 0.22; // 0.58 -> 0.80
    bonus = 0.30 - t * 0.05; // 0.30 -> 0.25
  } else {
    const t = Math.min((score - 100) / 100, 1);
    drain = 0.80 + t * 0.35; // 0.80 -> 1.15
    bonus = 0.25 - t * 0.05; // 0.25 -> 0.20
  }

  return { drainPerSecond: drain, timeBonus: bonus, maxTime };
}

export function getBranchProb(score: number): number {
  const t = Math.min(score / 120, 1);
  return 0.4 + t * 0.3;
}
