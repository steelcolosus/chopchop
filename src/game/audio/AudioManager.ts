import { GameStorage } from '../storage/GameStorage';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private enabled = true;

  constructor() {
    this.enabled = GameStorage.getSoundEnabled();
  }

  isEnabled() {
    return this.enabled;
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    GameStorage.setSoundEnabled(v);
    if (v && !this.ctx) this.ensureContext();
    if (v && this.ctx?.state === 'suspended') this.ctx.resume();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
      if (!Ctx) return null;
      this.ctx = new Ctx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  unlock() {
    const c = this.ensureContext();
    if (c && c.state === 'suspended') c.resume();
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.18, slideTo?: number) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    if (slideTo !== undefined) {
      osc.frequency.linearRampToValueAtTime(slideTo, ctx.currentTime + duration * 0.8);
    }
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  }

  private noise(duration: number, gain = 0.18) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = gain;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1200;
    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start();
  }

  chop() {
    this.tone(180, 0.09, 'square', 0.18, 90);
    this.noise(0.07, 0.12);
  }

  hit() {
    this.tone(120, 0.35, 'sawtooth', 0.22, 40);
  }

  gameOver() {
    this.tone(220, 0.25, 'sawtooth', 0.20, 110);
    setTimeout(() => this.tone(165, 0.4, 'sine', 0.18, 90), 180);
  }

  scoreMilestone() {
    this.tone(620, 0.15, 'sine', 0.16, 880);
  }

  timeWarning() {
    this.tone(880, 0.08, 'square', 0.08);
  }

  // ---- Multiplayer power-up cues ----
  powerUpCollect() {
    // bright ascending arpeggio
    this.tone(523, 0.08, 'sine', 0.14);
    setTimeout(() => this.tone(659, 0.08, 'sine', 0.14), 60);
    setTimeout(() => this.tone(784, 0.14, 'sine', 0.16), 120);
  }

  powerUpThrow() {
    // whoosh: descending noise-ish sweep
    this.tone(700, 0.22, 'sawtooth', 0.10, 160);
  }

  incomingWarn() {
    this.tone(988, 0.07, 'square', 0.10);
    setTimeout(() => this.tone(988, 0.07, 'square', 0.10), 110);
  }

  wedgeBreak() {
    this.noise(0.12, 0.2);
    this.tone(140, 0.1, 'square', 0.16, 70);
  }

  sapSplash() {
    this.tone(300, 0.18, 'sine', 0.13, 90);
    this.noise(0.1, 0.08);
  }

  helmetBlock() {
    this.tone(1200, 0.06, 'square', 0.14, 500);
    this.noise(0.09, 0.18);
  }
}
