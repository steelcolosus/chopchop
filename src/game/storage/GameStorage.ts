const HIGH_SCORE_KEY = 'lumberjack_highScore';
const SOUND_KEY = 'lumberjack_soundEnabled';
const HAPTICS_KEY = 'lumberjack_hapticsEnabled';

export const GameStorage = {
  getHighScore(): number {
    try {
      const v = localStorage.getItem(HIGH_SCORE_KEY);
      return v ? parseInt(v, 10) || 0 : 0;
    } catch {
      return 0;
    }
  },
  setHighScore(v: number) {
    try {
      localStorage.setItem(HIGH_SCORE_KEY, String(v));
    } catch {}
  },
  getSoundEnabled(): boolean {
    try {
      const v = localStorage.getItem(SOUND_KEY);
      if (v === null) return true;
      return v === 'true';
    } catch {
      return true;
    }
  },
  setSoundEnabled(v: boolean) {
    try {
      localStorage.setItem(SOUND_KEY, String(v));
    } catch {}
  },
  getHapticsEnabled(): boolean {
    try {
      const v = localStorage.getItem(HAPTICS_KEY);
      if (v === null) return true;
      return v === 'true';
    } catch {
      return true;
    }
  },
  setHapticsEnabled(v: boolean) {
    try {
      localStorage.setItem(HAPTICS_KEY, String(v));
    } catch {}
  },
};
