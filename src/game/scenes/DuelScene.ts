import Phaser from 'phaser';
import { VISIBLE_SEGMENTS } from '../core/DuelController';
import { DuelPlayerController } from '../core/DuelController';
import { MultiplayerClient } from '../../multiplayer/MultiplayerClient';
import { DuelMatchController } from '../../multiplayer/DuelMatchController';
import { AudioManager } from '../audio/AudioManager';
import { InputGate } from '../input/InputGate';
import { GAME_WIDTH, GAME_HEIGHT, TREE_WIDTH, SEGMENT_HEIGHT } from '../constants';
import type { Side, BranchSide } from '../core/types';
import type { PowerUpType } from '../../shared/protocol/types';

const TREE_X = GAME_WIDTH / 2;
const GROUND_Y = GAME_HEIGHT - 80;
const TREE_RAISE = 18;
const LOGICAL_TREE_BOTTOM_Y = GROUND_Y - SEGMENT_HEIGHT / 2 - TREE_RAISE;
const PLAYER_Y = GROUND_Y - 32;

const PALETTE = {
  skyTop: 0x6ec6ff, skyBottom: 0xc8ecff, mountain1: 0x9ab8d3, mountain2: 0x7aa0c2,
  forestBack: 0x2d6a4f, forestMid: 0x40916c, forestFront: 0x52b788,
  ground: 0x7bc67e, groundDark: 0x5fa55a,
  trunk: 0x8b5a2b, trunkDark: 0x6b4226, trunkLight: 0xa87c52, trunkRing: 0x5a3a1a,
  branch: 0x6b3a1f, branchDark: 0x4a2512,
  foliage: 0x2d6a4f, foliageLight: 0x52b788, foliageDark: 0x1b4332,
  lumberBody: 0xd94f30, lumberSkin: 0xffd6b8, lumberHat: 0x2b3a67, lumberPants: 0x2b3a67, lumberBoots: 0x3a2518,
  axeHandle: 0xc49a6c, axeHead: 0x8ea0b3, axeHeadDark: 0x6b7c8f,
  timeBg: 0x2b2b2b, timeFill: 0xffd23f, timeDanger: 0xff3b30,
  power: 0xffd23f, powerDark: 0xcc9900, wedge: 0x9ca3af,
};

const POWER_ICONS: Record<PowerUpType, string> = {
  branchToss: '🌿', wedge: '🔩', sap: '🍯', helmet: '🪖',
};
const POWER_NAMES: Record<PowerUpType, string> = {
  branchToss: 'BRANCH TOSS', wedge: 'WEDGE', sap: 'SAP', helmet: 'HELMET',
};

export class DuelScene extends Phaser.Scene {
  private matchCtrl!: DuelMatchController;
  private mpClient!: MultiplayerClient;
  private treeContainer!: Phaser.GameObjects.Container;
  private segmentGroups: Phaser.GameObjects.Container[] = [];
  private playerContainer!: Phaser.GameObjects.Container;
  private playerBody!: Phaser.GameObjects.Graphics;
  private playerAxe!: Phaser.GameObjects.Graphics;
  private axePivot!: Phaser.GameObjects.Container;
  private timeBarBg!: Phaser.GameObjects.Rectangle;
  private timeBarFill!: Phaser.GameObjects.Rectangle;
  private scoreText!: Phaser.GameObjects.Text;

  private duelHud!: HTMLElement;
  private youScoreEl!: HTMLElement;
  private oppScoreEl!: HTMLElement;
  private youBar!: HTMLElement;
  private oppBar!: HTMLElement;
  private oppNameEl!: HTMLElement;
  private duelStatusEl!: HTMLElement;
  private incomingBanner!: HTMLElement;
  private incomingText!: HTMLElement;
  private powerupSlot!: HTMLElement;
  private powerupIcon!: HTMLElement;
  private powerupLabel!: HTMLElement;
  private miniLane!: HTMLElement;
  private miniTree!: HTMLElement;
  private miniPlayer!: HTMLElement;
  private miniScore!: HTMLElement;
  private attackAnim!: HTMLElement;
  private neckBanner!: HTMLElement;
  private countdownOverlay!: HTMLElement;
  private countdownNum!: HTMLElement;

  private chopCooldown = 0;
  private woodParticles: Phaser.GameObjects.Graphics[] = [];
  private isDebug = false;
  private debugEl: HTMLElement | null = null;
  private audio!: import('../audio/AudioManager').AudioManager;
  private sapOverlay?: Phaser.GameObjects.Graphics;
  private helmetRing?: Phaser.GameObjects.Arc;
  private mpUnsub?: () => void;

  constructor() { super('DuelScene'); }

  init(data: { client?: MultiplayerClient; matchCtrl?: DuelMatchController }) {
    if (data.client) this.mpClient = data.client;
    if (data.matchCtrl) this.matchCtrl = data.matchCtrl;
  }

  create() {
    this.isDebug = new URLSearchParams(window.location.search).get('debug') === 'true';
    // fallback if not injected
    if (!this.matchCtrl) {
      this.matchCtrl = new DuelMatchController();
      // init with dummy seed for preview if needed
      this.matchCtrl.seed = 'DEMO';
      this.matchCtrl.playerId = 'local';
      this.matchCtrl.initLocal('DEMO', 'local');
      this.matchCtrl.status = 'playing';
    }
    if (!this.mpClient) {
      this.mpClient = new MultiplayerClient();
    }

    this.cameras.main.setBackgroundColor('#87CEEB');
    this.audio = new AudioManager();
    this.createBackground();
    this.createTreeContainer();
    this.createPlayer();
    this.createTimeBar();
    this.createScoreText();
    this.bindDom();
    this.setupInput();
    this.setupMpListeners();
    this.refreshVisuals(true);
    this.updateHud();

    if (this.isDebug) this.createDebugPanel();

    // DEFENSIVE: if the local simulation is missing (e.g. matchStart was lost or
    // processed before playerId existed), build it now from the known seed so
    // the player is never left with dead controls.
    if (!this.matchCtrl.getLocalState()) {
      const seed = this.matchCtrl.seed || 'RECOVERY';
      const pid = this.mpClient.getPlayerId() || this.matchCtrl.playerId || 'local';
      console.warn('[DuelScene] local state missing — recovering with seed', seed);
      this.matchCtrl.initLocal(seed, pid);
    }

    // Sync overlay to the ACTUAL match state. Messages may have arrived before
    // this scene existed (lobby -> matchStart race), so onCountdown/onMatchStart
    // callbacks may have missed. Derive from status, never assume.
    this.syncToMatchState();
  }

  /** Bring countdown overlay + tree in line with matchCtrl's current status. */
  private syncToMatchState() {
    const st = this.matchCtrl.status;
    if (st === 'countdown' && this.matchCtrl.startsAt) {
      this.showCountdown(this.matchCtrl.startsAt);
    } else {
      // playing / finished / waiting — countdown must never stay stuck on screen
      this.countdownOverlay.classList.add('hidden');
      if (st === 'playing') {
        this.refreshVisuals(true);
        this.updateHud();
      }
    }
  }

  private bindDom() {
    this.duelHud = document.getElementById('duel-hud')!;
    this.youScoreEl = document.getElementById('duel-you-score')!;
    this.oppScoreEl = document.getElementById('duel-opp-score')!;
    this.youBar = document.getElementById('duel-you-bar')!;
    this.oppBar = document.getElementById('duel-opp-bar')!;
    this.oppNameEl = document.getElementById('duel-opp-name')!;
    this.duelStatusEl = document.getElementById('duel-status')!;
    this.incomingBanner = document.getElementById('incoming-banner')!;
    this.incomingText = document.getElementById('incoming-text')!;
    this.powerupSlot = document.getElementById('powerup-slot')!;
    this.powerupIcon = document.getElementById('powerup-icon')!;
    this.powerupLabel = document.getElementById('powerup-label')!;
    this.miniLane = document.getElementById('opponent-minilane')!;
    this.miniTree = document.getElementById('mini-tree')!;
    this.miniPlayer = document.getElementById('mini-player')!;
    this.miniScore = document.getElementById('mini-score')!;
    this.attackAnim = document.getElementById('attack-anim')!;
    this.neckBanner = document.getElementById('neck-banner')!;
    this.countdownOverlay = document.getElementById('duel-countdown')!;
    this.countdownNum = document.getElementById('countdown-number')!;

    this.duelHud.classList.remove('hidden');
    this.miniLane.classList.remove('hidden');
    this.powerupSlot.classList.remove('hidden');
    this.powerupSlot.addEventListener('click', () => this.tryUsePowerUp());
    this.powerupSlot.addEventListener('pointerdown', (e) => e.stopPropagation());

    // hide single-player hud
    const hud = document.getElementById('hud');
    if (hud) hud.style.display = 'none';
  }

  private setupMpListeners() {
    this.matchCtrl.onCountdown = (startsAt) => this.showCountdown(startsAt);
    this.matchCtrl.onMatchStart = () => {
      this.countdownOverlay.classList.add('hidden');
      this.duelStatusEl.classList.add('hidden');
      this.refreshVisuals(true);
      this.updateHud();
    };
    this.matchCtrl.onStateCorrection = () => {
      // snap immediately (no tween) so corrections don't animate-jump the tree
      this.tweens.killAll();
      this.treeContainer.x = TREE_X;
      this.refreshVisuals(true);
      this.updateHud();
    };
    this.matchCtrl.onRequestState = () => {
      // hard divergence detected — pull the authoritative state
      this.mpClient.requestState();
    };
    this.matchCtrl.onOpponentChop = (side, score) => {
      this.updateOpponentHud();
      this.animateMiniChop(side);
      this.checkNeckAndNeck();
    };
    this.matchCtrl.onIncomingAttack = (type, inChops) => {
      this.showIncoming(type, inChops);
    };
    this.matchCtrl.onPowerUpAcquired = (type) => {
      this.updatePowerupSlot();
      this.showAcquisitionFeedback(type);
      this.cameras.main.flash(120, 255, 210, 63, false);
      try { if ('vibrate' in navigator) navigator.vibrate([30,40,30]); } catch {}
    };
    (this.matchCtrl as any).onInventoryFull = () => {
      this.showAttackAnim('INVENTORY FULL! Use SPACE first', false);
      this.powerupSlot.classList.add('shake');
      setTimeout(()=> this.powerupSlot.classList.remove('shake'), 400);
      this.cameras.main.shake(80, 0.005);
      try { if ('vibrate' in navigator) navigator.vibrate(20); } catch {}
    };
    (this.matchCtrl as any).onPowerUpUsed = (type: PowerUpType, bySelf: boolean) => {
      if (bySelf) {
        this.showAttackAnim(`${POWER_ICONS[type]} SENT!`, true);
        this.updatePowerupSlot();
        try { if ('vibrate' in navigator) navigator.vibrate(40); } catch {}
      } else {
        this.showIncoming(type, 4);
      }
    };
    this.matchCtrl.onHelmetTriggered = () => {
      this.cameras.main.shake(200, 0.01);
      this.showAttackAnim('🪖 HELMET SAVED YOU!', false);
      this.cameras.main.flash(100, 255, 255, 255, false);
      try { if ('vibrate' in navigator) navigator.vibrate([60,30,60]); } catch {}
    };
    this.matchCtrl.onMatchFinished = (winnerId, reason) => {
      this.showDuelResult(winnerId, reason);
    };
    this.matchCtrl.onSnapshot = () => this.updateHud();

    // Remove any previous direct listener (scene restarts would otherwise stack
    // stale closures pointing at destroyed scenes).
    if (this.mpUnsub) { try { this.mpUnsub(); } catch {} }
    this.mpUnsub = this.mpClient.onMessage((msg: any) => {
      if (msg.type === 'matchSnapshot') {
        this.updateHud();
      }
      if (msg.type === 'error' && typeof msg.message === 'string' && msg.message.toLowerCase().includes('inventory')) {
        (this.matchCtrl as any).onInventoryFull?.();
      }
      if (msg.type === 'powerUpUsed') {
        const bySelf = msg.byPlayerId === this.matchCtrl.playerId;
        (this.matchCtrl as any).onPowerUpUsed?.(msg.powerUpType, bySelf);
      }
    });
  }

  private showAcquisitionFeedback(type: PowerUpType) {
    const icon = POWER_ICONS[type];
    const name = POWER_NAMES[type];
    this.attackAnim.innerHTML = `<span style="font-size:28px">${icon}</span><br/>GOT ${name}!`;
    this.attackAnim.style.background = 'rgba(255,210,63,0.96)';
    this.attackAnim.style.color = '#1a2a3a';
    this.attackAnim.style.fontSize = '16px';
    this.attackAnim.style.padding = '14px 18px';
    this.attackAnim.style.border = '3px solid #1a2a3a';
    this.attackAnim.classList.remove('hidden');
    this.attackAnim.classList.remove('show');
    void (this.attackAnim as any).offsetWidth;
    this.attackAnim.classList.add('show');
    // pulse powerup slot
    this.powerupSlot.classList.add('has-item');
    this.powerupSlot.style.transform = 'translateX(-50%) scale(1.15)';
    setTimeout(()=> { this.powerupSlot.style.transform = 'translateX(-50%) scale(1)'; }, 220);
    setTimeout(() => {
      this.attackAnim.classList.add('hidden');
      this.attackAnim.style.background = '';
      this.attackAnim.style.color = '';
      this.attackAnim.style.fontSize = '';
      this.attackAnim.style.padding = '';
      this.attackAnim.style.border = '';
    }, 1800);
  }

  private showCountdown(startsAt: number) {
    this.countdownOverlay.classList.remove('hidden');
    const tick = () => {
      const remain = startsAt - Date.now();
      if (remain <= 0) {
        this.countdownNum.textContent = 'CHOP!';
        setTimeout(() => {
          this.countdownOverlay.classList.add('hidden');
          // if scene restarted for rematch, make sure visuals reflect fresh state
          this.refreshVisuals(true);
          this.updateHud();
        }, 500);
        return;
      }
      const sec = Math.ceil(remain / 1000);
      this.countdownNum.textContent = String(sec);
      this.countdownNum.style.animation = 'none';
      // force reflow
      void (this.countdownNum as any).offsetWidth;
      this.countdownNum.style.animation = '';
      setTimeout(tick, 300);
    };
    tick();
  }

  private showIncoming(type: PowerUpType, inChops: number) {
    const names: Record<string,string> = { branchToss:'BRANCH', wedge:'WEDGE', sap:'SAP' };
    this.incomingText.textContent = `⚠ ${names[type]||type.toUpperCase()} IN ${inChops}`;
    this.incomingBanner.classList.remove('hidden');
    this.incomingBanner.classList.remove('animate');
    void (this.incomingBanner as any).offsetWidth;
    this.incomingBanner.classList.add('animate');
    try { if ('vibrate' in navigator) navigator.vibrate(20); } catch {}
    // auto hide after a bit, but will be updated each chop
    setTimeout(() => {
      // keep visible until resolved; refresh will update
    }, 2000);
  }

  private showAttackAnim(text: string, isOutgoing: boolean) {
    this.attackAnim.textContent = text;
    this.attackAnim.classList.remove('hidden');
    this.attackAnim.classList.remove('show');
    void (this.attackAnim as any).offsetWidth;
    this.attackAnim.classList.add('show');
    setTimeout(() => this.attackAnim.classList.add('hidden'), 1000);
  }

  private checkNeckAndNeck() {
    const me = this.matchCtrl.getLocalState();
    const opp = this.matchCtrl.opponent.state;
    if (!me || !opp) return;
    const diff = Math.abs(me.score - opp.score);
    const nearFinish = me.score > 60 || opp.score > 60;
    if (diff <= 5 && nearFinish) {
      this.neckBanner.classList.remove('hidden');
      setTimeout(()=>this.neckBanner.classList.add('hidden'), 1500);
    }
  }

  private tryUsePowerUp() {
    const type = this.matchCtrl.getLocalState()?.heldPowerUp;
    if (!type || type==='helmet') return;
    const used = this.matchCtrl.usePowerUp();
    if (used) {
      this.mpClient.usePowerUp(used as any);
      this.updatePowerupSlot();
      this.showAttackAnim(`${POWER_ICONS[used]} → OPPONENT`, true);
      try { if ('vibrate' in navigator) navigator.vibrate(40);} catch{}
    }
  }

  private updatePowerupSlot() {
    const held = this.matchCtrl.getLocalState()?.heldPowerUp;
    if (!held) {
      this.powerupIcon.textContent = '—';
      this.powerupLabel.textContent = 'NO TOOL';
      this.powerupSlot.classList.remove('has-item');
    } else {
      this.powerupIcon.textContent = POWER_ICONS[held];
      this.powerupLabel.textContent = POWER_NAMES[held];
      this.powerupSlot.classList.add('has-item');
    }
  }

  private updateOpponentHud() {
    const opp = this.matchCtrl.opponent.state;
    const me = this.matchCtrl.getLocalState();
    if (opp) {
      this.oppNameEl.textContent = opp.name.toUpperCase();
      this.oppScoreEl.textContent = `${opp.score}/80`;
      this.oppBar.style.width = `${(opp.score/80)*100}%`;
      this.miniScore.textContent = String(opp.score);
      // connection
      if (!opp.connected) {
        this.duelStatusEl.textContent = `${opp.name} RECONNECTING…`;
        this.duelStatusEl.classList.remove('hidden');
      } else {
        this.duelStatusEl.classList.add('hidden');
      }
    }
    if (me) {
      this.youScoreEl.textContent = `${me.score}/80`;
      this.youBar.style.width = `${(me.score/80)*100}%`;
      // incoming attack banner (power-approach banner is handled in updatePowerApproach)
      const inc = (me as any).incomingAttacks as any[];
      const powerNear = this.nearestPowerIndex(me);
      if (inc && inc.length) {
        this.incomingText.style.background = '';
        const nearest = inc.reduce((a,b)=> a.inChops < b.inChops ? a : b);
        this.incomingText.textContent = `⚠ ${nearest.type.toUpperCase()} IN ${nearest.inChops}`;
        this.incomingBanner.classList.remove('hidden');
      } else if (powerNear === -1 || powerNear > 3) {
        this.incomingBanner.classList.add('hidden');
      }
    }
  }

  /** index of nearest uncollected power segment, or -1 */
  private nearestPowerIndex(me: any): number {
    const segs = me?.segments || [];
    for (let i=0;i<6;i++){
      const s = segs[i];
      if (s && s.kind==='power' && !s.collected) return i;
    }
    return -1;
  }

  private animateMiniChop(side: Side) {
    this.miniPlayer.classList.remove('left','right');
    void (this.miniPlayer as any).offsetWidth;
    this.miniPlayer.classList.add(side);
    // animate mini tree shake
    this.miniTree.style.transform = `translateX(${side==='left'?2:-2}px)`;
    setTimeout(()=> this.miniTree.style.transform='', 80);
    // update mini branches visualization (simple)
    this.renderMiniTree();
  }

  private renderMiniTree() {
    const meOpp = this.matchCtrl.opponent.state;
    // For mini, we could approximate using opponent's known score vs local? But we don't have opponent segments.
    // We'll just show random branches based on score
    this.miniTree.innerHTML = '';
    for (let i=0;i<6;i++) {
      const has = Math.random() < 0.35;
      if (!has) continue;
      const d = document.createElement('div');
      d.className = `mini-branch ${Math.random()<0.5?'left':'right'}`;
      d.style.top = `${20 + i*22}px`;
      this.miniTree.appendChild(d);
    }
  }

  private showDuelResult(winnerId: string | null, reason: string) {
    const res = document.getElementById('duel-result')!;
    const title = document.getElementById('duel-result-title')!;
    const sub = document.getElementById('duel-result-sub')!;
    const youEl = document.getElementById('duel-result-you')!;
    const oppEl = document.getElementById('duel-result-opp')!;
    const reasonEl = document.getElementById('duel-result-reason')!;
    const me = this.matchCtrl.getLocalState();
    const opp = this.matchCtrl.opponent.state;
    const isWin = winnerId === this.matchCtrl.playerId;
    title.textContent = isWin ? 'VICTORY!' : 'DEFEAT';
    title.style.color = isWin ? '#ffd23f' : '#ff3b30';
    // Side-aware reason: whose branch/time actually ended the match
    let subText = '';
    switch (reason) {
      case 'target': subText = 'First to 80 — race won!'; break;
      case 'branch': subText = isWin ? 'Opponent hit a branch' : 'You hit a branch'; break;
      case 'time': subText = isWin ? 'Opponent ran out of time' : 'You ran out of time'; break;
      case 'disconnect': subText = isWin ? 'Opponent disconnected' : 'Disconnected'; break;
      case 'opponentLeft': subText = 'Opponent left the duel'; break;
      default: subText = '';
    }
    sub.textContent = subText;
    youEl.textContent = String(me?.score ?? 0);
    oppEl.textContent = String(opp?.score ?? 0);
    reasonEl.textContent = '';
    res.classList.remove('hidden');
    // freeze inputs
  }

  // ---- Rendering (copied from GameScene with power/wedge support) ----
  private createBackground() {
    const g = this.add.graphics();
    for (let y=0;y<GAME_HEIGHT;y++){ const t=y/GAME_HEIGHT; const r=Phaser.Math.Linear(0x6e,0xc8,t); const gg=Phaser.Math.Linear(0xc6,0xec,t); const b=Phaser.Math.Linear(0xff,0xff,t); const col=(Math.round(r)<<16)|(Math.round(gg)<<8)|Math.round(b); g.fillStyle(col,1); g.fillRect(0,y,GAME_WIDTH,1);}
    const cloudG=this.add.graphics(); cloudG.fillStyle(0xffffff,0.85); [{x:80,y:110,s:1},{x:420,y:90,s:0.9},{x:280,y:150,s:0.7},{x:120,y:190,s:0.6},{x:380,y:200,s:0.65}].forEach(c=>{ const s=c.s; [0,22,44].forEach((dx,i)=> cloudG.fillCircle(c.x+dx*s,c.y+(i%2===0?0:6)*s,(28+i*6)*s));});
    const m1=this.add.graphics(); m1.fillStyle(PALETTE.mountain1,1); m1.beginPath(); m1.moveTo(0,420); m1.lineTo(120,260); m1.lineTo(220,360); m1.lineTo(320,240); m1.lineTo(440,340); m1.lineTo(GAME_WIDTH,280); m1.lineTo(GAME_WIDTH,420); m1.lineTo(0,420); m1.closePath(); m1.fillPath(); m1.fillStyle(0xffffff,0.9); m1.fillTriangle(120,260,100,290,140,290); m1.fillTriangle(320,240,300,275,340,275);
    const m2=this.add.graphics(); m2.fillStyle(PALETTE.mountain2,1); m2.beginPath(); m2.moveTo(0,450); m2.lineTo(80,340); m2.lineTo(180,400); m2.lineTo(260,320); m2.lineTo(360,380); m2.lineTo(480,330); m2.lineTo(GAME_WIDTH,400); m2.lineTo(GAME_WIDTH,470); m2.lineTo(0,470); m2.closePath(); m2.fillPath();
    const fb=this.add.graphics(); fb.fillStyle(PALETTE.forestBack,1); this.drawForestSilhouette(fb,470,26,18);
    const fm=this.add.graphics(); fm.fillStyle(PALETTE.forestMid,1); this.drawForestSilhouette(fm,540,34,22);
    const ff=this.add.graphics(); ff.fillStyle(PALETTE.forestFront,0.95); this.drawForestSilhouette(ff,600,40,26);
    const ground=this.add.graphics(); ground.fillStyle(PALETTE.ground,1); ground.fillRect(0,GROUND_Y,GAME_WIDTH,GAME_HEIGHT-GROUND_Y); ground.fillStyle(PALETTE.groundDark,1); ground.fillRect(0,GROUND_Y,GAME_WIDTH,10); ground.fillStyle(0xffffff,0.12); for(let i=0;i<40;i++){ const x=(i*137)%GAME_WIDTH; const y=GROUND_Y+18+i%4*12; ground.fillCircle(x,y,2);}
  }
  private drawForestSilhouette(g:Phaser.GameObjects.Graphics,baseY:number,w:number,h:number){ g.beginPath(); g.moveTo(0,baseY); for(let x=0;x<=GAME_WIDTH;x+=w){ const peak=baseY-h-(x%60)*0.3; g.lineTo(x+w/2,peak); g.lineTo(x+w,baseY);} g.lineTo(GAME_WIDTH,GAME_HEIGHT); g.lineTo(0,GAME_HEIGHT); g.closePath(); g.fillPath(); }
  private createTreeContainer(){ this.treeContainer=this.add.container(TREE_X,0); this.treeContainer.setDepth(3); this.segmentGroups=[]; for(let i=0;i<VISIBLE_SEGMENTS;i++){ const c=this.add.container(0,0); this.treeContainer.add(c); this.segmentGroups.push(c);} }
  private createSegmentGraphics(seg:any): Phaser.GameObjects.Container {
    const cont=this.add.container(0,0); const g=this.add.graphics(); cont.add(g);
    const w=TREE_WIDTH, h=SEGMENT_HEIGHT, halfW=w/2;
    // wedge visual: cracked
    if (seg.kind==='wedge') {
      g.fillStyle(0x6b7280,1); g.fillRect(-halfW,-h/2,w,h);
      g.fillStyle(PALETTE.trunkDark,1); g.fillRect(-halfW,-h/2,14,h); g.fillRect(halfW-10,-h/2,10,h);
      // crack
      g.lineStyle(3,0x1f2937,1); g.lineBetween(-halfW+10,-h/2+6, halfW-10, h/2-6); g.lineBetween(-halfW+20,h/2-6, halfW-20,-h/2+6);
      // wedge hits indicator
      const hits=seg.wedgeHits||0;
      g.fillStyle(0xffffff,0.9); g.fillCircle(0,0,10); g.fillStyle(0x1a2a3a,1); g.fillCircle(0,0,8);
      const txt=this.add.text(0,0, hits===0?'2':'1', {fontFamily:'system-ui',fontSize:'12px',color:'#fff',fontStyle:'900'}); txt.setOrigin(0.5); cont.add(txt);
      // label
      const label=this.add.text(0,-h/2-10,'WEDGE', {fontFamily:'system-ui',fontSize:'9px',color:'#ff3b30',fontStyle:'800', backgroundColor:'#fff'} as any); label.setOrigin(0.5); cont.add(label);
    } else if (seg.kind==='power') {
      const collected = !!seg.collected;
      // golden trunk
      g.fillStyle(PALETTE.power,1); g.fillRect(-halfW,-h/2,w,h);
      g.fillStyle(PALETTE.powerDark,1); g.fillRect(-halfW,-h/2,14,h); g.fillRect(halfW-10,-h/2,10,h);
      g.lineStyle(2,0xffffff,0.5); g.strokeRect(-halfW+6,-h/2+2,w-12,h-4);
      if (seg.powerOffer) {
        const leftIcon=POWER_ICONS[seg.powerOffer.left as PowerUpType]||'?'; const rightIcon=POWER_ICONS[seg.powerOffer.right as PowerUpType]||'?';
        if (collected) {
          // already caught — show ✓ over the caught side, dim the other
          const caughtLeft = (seg as any).caughtSide === 'left';
          const win = caughtLeft ? seg.powerOffer.left : seg.powerOffer.right;
          const badge=this.add.text(0,0,`${POWER_ICONS[win as PowerUpType]} ✓`,{fontSize:'16px'} as any); badge.setOrigin(0.5); cont.add(badge);
        } else {
          // left side box
          const lg=this.add.graphics(); lg.fillStyle(0xffffff,0.96); lg.fillRoundedRect(-halfW-18-36,-14,36,28,6); lg.lineStyle(2,0x1a2a3a,1); lg.strokeRoundedRect(-halfW-18-36,-14,36,28,6); cont.add(lg);
          const lt=this.add.text(-halfW-18-18,0,leftIcon,{fontSize:'18px'} as any); lt.setOrigin(0.5); cont.add(lt);
          const rg=this.add.graphics(); rg.fillStyle(0xffffff,0.96); rg.fillRoundedRect(halfW+18,-14,36,28,6); rg.lineStyle(2,0x1a2a3a,1); rg.strokeRoundedRect(halfW+18,-14,36,28,6); cont.add(rg);
          const rt=this.add.text(halfW+18+18,0,rightIcon,{fontSize:'18px'} as any); rt.setOrigin(0.5); cont.add(rt);
          // labels
          const ll=this.add.text(-halfW-18-18,-22, (seg.powerOffer.left||'').slice(0,5).toUpperCase(),{fontFamily:'system-ui',fontSize:'7px',color:'#1a2a3a',fontStyle:'800'}as any); ll.setOrigin(0.5); cont.add(ll);
          const rl=this.add.text(halfW+18+18,-22, (seg.powerOffer.right||'').slice(0,5).toUpperCase(),{fontFamily:'system-ui',fontSize:'7px',color:'#1a2a3a',fontStyle:'800'}as any); rl.setOrigin(0.5); cont.add(rl);
        }
      }
    } else {
      // normal trunk
      g.fillStyle(PALETTE.trunk,1); g.fillRect(-halfW,-h/2,w,h);
      g.fillStyle(PALETTE.trunkDark,1); g.fillRect(-halfW,-h/2,14,h); g.fillRect(halfW-10,-h/2,10,h);
      g.lineStyle(2,PALETTE.trunkLight,0.35); g.lineBetween(-halfW+22,-h/2+8,halfW-22,-h/2+8); g.lineBetween(-halfW+18,0,halfW-18,0); g.lineBetween(-halfW+22,h/2-8,halfW-22,h/2-8);
      g.lineStyle(1.5,PALETTE.trunkRing,0.5); g.strokeRect(-halfW+6,-h/2+2,w-12,h-4); g.lineStyle(2,PALETTE.trunkDark,0.6); g.lineBetween(-halfW,-h/2,halfW,-h/2); g.lineBetween(-halfW,h/2,halfW,h/2);
      if (seg.branch!=='none'){
        const dir=seg.branch==='left'?-1:1; const bx=dir*(halfW-2); const bg=this.add.graphics(); bg.fillStyle(PALETTE.branch,1); const bW=86,bH=22,bY=-2; bg.fillRect(dir===-1?bx-bW:bx,bY-bH/2,bW,bH); bg.fillStyle(PALETTE.branchDark,1); bg.fillRect(dir===-1?bx-bW:bx+bW-10,bY-bH/2,10,bH); const fx=dir===-1?bx-bW-18:bx+bW+18; bg.fillStyle(PALETTE.foliageDark,1); bg.fillCircle(fx+3,4,28); bg.fillStyle(PALETTE.foliage,1); bg.fillCircle(fx,0,30); bg.fillCircle(fx-14,10,20); bg.fillCircle(fx+14,10,20); bg.fillCircle(fx,-16,18); bg.fillStyle(PALETTE.foliageLight,1); bg.fillCircle(fx-6,-6,9); bg.fillCircle(fx+6,4,6); cont.add(bg);
        const outline=this.add.graphics(); outline.lineStyle(2,0xffffff,0.18); outline.strokeRect(dir===-1?bx-bW-1:bx-1,bY-bH/2-1,bW+2,bH+2); cont.add(outline);
      }
    }
    return cont;
  }
  private createPlayer(){
    const shadow=this.add.ellipse(TREE_X,GROUND_Y-6,120,18,0x000000,0.18);
    const stump=this.add.graphics(); stump.fillStyle(PALETTE.trunkDark,1); stump.fillRect(TREE_X-TREE_WIDTH/2-4,LOGICAL_TREE_BOTTOM_Y+SEGMENT_HEIGHT/2,TREE_WIDTH+8,GROUND_Y-(LOGICAL_TREE_BOTTOM_Y+SEGMENT_HEIGHT/2)); stump.fillStyle(PALETTE.trunk,1); stump.fillRect(TREE_X-TREE_WIDTH/2,LOGICAL_TREE_BOTTOM_Y+SEGMENT_HEIGHT/2,TREE_WIDTH,GROUND_Y-(LOGICAL_TREE_BOTTOM_Y+SEGMENT_HEIGHT/2)); stump.fillStyle(PALETTE.trunkDark,1); stump.fillTriangle(TREE_X-TREE_WIDTH/2,GROUND_Y,TREE_X-TREE_WIDTH/2-10,GROUND_Y,TREE_X-TREE_WIDTH/2+10,GROUND_Y-10); stump.fillTriangle(TREE_X+TREE_WIDTH/2,GROUND_Y,TREE_X+TREE_WIDTH/2+10,GROUND_Y,TREE_X+TREE_WIDTH/2-10,GROUND_Y-10); stump.setDepth(1);
    this.playerContainer=this.add.container(0,0); this.playerContainer.setDepth(10);
    this.playerBody=this.add.graphics(); this.axePivot=this.add.container(0,0); this.playerAxe=this.add.graphics();
    this.playerContainer.add(this.playerBody); this.playerContainer.add(this.axePivot); this.axePivot.add(this.playerAxe); this.add.existing(this.playerContainer); this.renderPlayer('left',0);
  }
  private renderPlayer(side:Side,swing:number){
    const dir=side==='left'?-1:1; const x=TREE_X+dir*(TREE_WIDTH/2+48); const y=PLAYER_Y;
    this.playerContainer.setPosition(x,y); this.playerContainer.setScale(1,1); this.playerContainer.x=x;
    this.playerBody.clear(); this.playerAxe.clear();
    const s=dir;
    this.playerBody.fillStyle(PALETTE.lumberBoots,1); this.playerBody.fillRoundedRect(-18,30,16,10,3); this.playerBody.fillRoundedRect(2,30,16,10,3);
    this.playerBody.fillStyle(PALETTE.lumberPants,1); this.playerBody.fillRect(-16,14,32,22);
    this.playerBody.fillStyle(PALETTE.lumberBody,1); this.playerBody.fillRoundedRect(-20,-14,40,30,6);
    this.playerBody.lineStyle(3,0xffd23f,1); this.playerBody.lineBetween(-10,-14,-8,14); this.playerBody.lineBetween(10,-14,8,14);
    const armAngle=Phaser.Math.Linear(0,-70,Math.sin(swing*Math.PI));
    this.playerBody.fillStyle(PALETTE.lumberSkin,1); this.playerBody.fillCircle(0,-28,18);
    this.playerBody.fillStyle(0x5a3a1a,1); this.playerBody.fillCircle(0,-20,14); this.playerBody.fillStyle(PALETTE.lumberSkin,1); this.playerBody.fillCircle(0,-26,6);
    this.playerBody.fillStyle(0x1a1a1a,1); this.playerBody.fillCircle(-6,-32,2.5); this.playerBody.fillCircle(6,-32,2.5); this.playerBody.fillStyle(0xffffff,1); this.playerBody.fillCircle(-5,-33,0.9); this.playerBody.fillCircle(7,-33,0.9);
    this.playerBody.fillStyle(PALETTE.lumberHat,1); this.playerBody.fillRect(-20,-48,40,14); this.playerBody.fillRect(-16,-60,32,16); this.playerBody.fillStyle(0xff3b30,1); this.playerBody.fillRect(-16,-48,32,4); this.playerBody.fillStyle(0xffa07a,1); this.playerBody.fillCircle(0,-26,2);
    // if has helmet, draw helmet glow
    const held=this.matchCtrl?.getLocalState()?.heldPowerUp;
    if(held==='helmet'){ this.playerBody.lineStyle(3,0xffd23f,0.9); this.playerBody.strokeCircle(0,-32,22);}
    const axeDir=side==='left'?1:-1; this.axePivot.setPosition(axeDir*16,0); this.axePivot.setRotation(Phaser.Math.DegToRad(armAngle*axeDir));
    this.playerAxe.fillStyle(PALETTE.axeHandle,1); this.playerAxe.fillRoundedRect(-4,-6,46*axeDir,8,2); this.playerAxe.fillStyle(PALETTE.axeHead,1); const headX=38*axeDir; this.playerAxe.fillRect(headX-(axeDir===1?0:14),-14,14,28); this.playerAxe.fillStyle(PALETTE.axeHeadDark,1); this.playerAxe.fillRect(headX-(axeDir===1?0:14)+(axeDir===1?10:0),-14,4,28); this.playerAxe.fillStyle(0xffffff,0.35); this.playerAxe.fillRect(headX-(axeDir===1?0:14)+(axeDir===1?12:0),-12,2,24);
    const st=this.matchCtrl?.getLocalState();
    if(st && !st.alive){ this.playerContainer.setRotation(Phaser.Math.DegToRad(75*axeDir)); this.playerContainer.y+=18; } else this.playerContainer.setRotation(0);
  }
  private createTimeBar(){ this.timeBarBg=this.add.rectangle(GAME_WIDTH/2,88,320,14,PALETTE.timeBg,1); this.timeBarBg.setStrokeStyle(2,0xffffff,0.9); this.timeBarFill=this.add.rectangle(GAME_WIDTH/2-160+2,88,316,10,PALETTE.timeFill,1); this.timeBarFill.setOrigin(0,0.5); }
  private createScoreText(){ this.scoreText=this.add.text(GAME_WIDTH/2,36,'0',{fontFamily:'system-ui, sans-serif',fontSize:'44px',fontStyle:'900',color:'#ffffff',stroke:'#1a1a1a',strokeThickness:6}); this.scoreText.setOrigin(0.5); this.scoreText.setDepth(20); }

  private refreshVisuals(immediate:boolean){
    const segs=this.matchCtrl.getLocalState()?.segments || [];
    for(let i=0;i<VISIBLE_SEGMENTS;i++){ const seg=segs[i]; const cont=this.segmentGroups[i]; cont.removeAll(true); if(!seg) continue; const gc=this.createSegmentGraphics(seg); cont.add(gc); const y=LOGICAL_TREE_BOTTOM_Y - i*SEGMENT_HEIGHT; if(immediate){ cont.setPosition(0,y); cont.setAlpha(1);} else { if(i===VISIBLE_SEGMENTS-1){ cont.setPosition(0,y-SEGMENT_HEIGHT); cont.setAlpha(0); this.tweens.add({targets:cont,y,alpha:1,duration:90,ease:'Quad.easeOut'});} else { const fromY=cont.y; cont.setPosition(0,fromY); this.tweens.add({targets:cont,y,duration:70,ease:'Quad.easeOut'});} } }
    const side=this.matchCtrl.getLocalState()?.side || 'left';
    this.renderPlayer(side,0);
  }
  private updateHud(){
    const me=this.matchCtrl.getLocalState();
    if(!me) return;
    this.scoreText.setText(String(me.score));
    const pct=Phaser.Math.Clamp(me.timeRemaining/me.maxTime,0,1); this.timeBarFill.width=316*pct; this.timeBarFill.setFillStyle(pct<0.25?PALETTE.timeDanger:PALETTE.timeFill,1);
    this.youScoreEl.textContent=`${me.score}/80`; this.youBar.style.width=`${(me.score/80)*100}%`;
    this.updatePowerupSlot();
    this.updateOpponentHud();
    this.updatePowerApproach();
  }

  /** Pre-warning banner while a power segment approaches the chop zone. */
  private updatePowerApproach(){
    const me=this.matchCtrl.getLocalState();
    if(!me || this.matchCtrl.status!=='playing'){ return; }
    const segs = me.segments || [];
    // find nearest uncollected power segment
    let idx = -1;
    for (let i=0;i<6;i++){
      const s = segs[i];
      if (s && s.kind==='power' && !(s as any).collected){ idx=i; break; }
    }
    if (idx===-1){ return; } // banner handled by incoming attacks; leave as-is
    if (idx===0){
      // IN THE ZONE — must be standing on desired side NOW
      this.incomingText.textContent = '🛒 PICK A SIDE — NOW!';
      this.incomingText.style.background = '#16a34a';
      this.incomingBanner.classList.remove('hidden');
    } else if (idx<=3){
      this.incomingText.textContent = `🛒 POWER IN ${idx} — PICK A SIDE`;
      this.incomingText.style.background = 'rgba(255,140,0,0.92)';
      this.incomingBanner.classList.remove('hidden');
    }
  }
  private isTyping(): boolean {
    const el = document.activeElement as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  /**
   * Single gate for whether chops are accepted in this scene.
   * Overlays must be clear (InputGate) AND the local simulation must exist,
   * be alive, and not be in a terminal/waiting server state.
   */
  private canAcceptChop(): boolean {
    if (!InputGate.canChop()) return false;
    const local = this.matchCtrl.getLocalState();
    if (!local) return false;
    const st = this.matchCtrl.status;
    if (st === 'waiting' || st === 'finished') return false;
    if (!local.alive) return false;
    return true;
  }

  private setupInput(){
    this.input.keyboard?.on('keydown',(e:KeyboardEvent)=>{
      if(e.repeat) return;
      if(e.code==='Space'){
        // Space uses power-up only while actively playing
        if (InputGate.canUsePowerUp()) { e.preventDefault(); this.tryUsePowerUp(); }
        else { e.preventDefault(); }
        return;
      }
      if(!this.canAcceptChop()) return;
      if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a') this.handleAction('left');
      else if(e.key==='ArrowRight'||e.key.toLowerCase()==='d') this.handleAction('right');
    });
    this.input.on('pointerdown',(pointer:Phaser.Input.Pointer)=>{
      // let DOM overlays/buttons handle their own taps
      const target=pointer.event?.target as HTMLElement|undefined;
      if(target?.closest && (target.closest('#powerup-slot')|| target.closest('#sound-toggle')|| target.closest('#duel-result')|| target.closest('#duel-lobby')|| target.closest('#menu-overlay'))) return;
      if(!this.canAcceptChop()) return;
      const isLeft=pointer.x < GAME_WIDTH/2;
      this.handleAction(isLeft?'left':'right');
    });
  }
  private handleAction(side:Side){
    if(this.chopCooldown>0) return;
    if(!this.canAcceptChop()) return;
    const before = this.matchCtrl.getLocalState();
    const beforeHeld = before?.heldPowerUp ?? null;
    const seq=this.matchCtrl.chop(side);
    if(seq===null) return;
    this.mpClient.chop(side, seq);
    // entry-based catch feedback: the chop that pulls the power segment into
    // the chop zone grants the item for the side we're standing on
    const after = this.matchCtrl.getLocalState();
    const enteredPower = after?.segments[0]?.kind === 'power';
    if (enteredPower) {
      if (!beforeHeld && after?.heldPowerUp) {
        // caught on entry!
        this.showAcquisitionFeedback(after.heldPowerUp as PowerUpType);
      } else if (beforeHeld && after?.heldPowerUp === beforeHeld) {
        // inventory full — item wasted
        this.showAttackAnim('INVENTORY FULL!', false);
        this.powerupSlot.classList.add('shake');
        setTimeout(()=> this.powerupSlot.classList.remove('shake'), 400);
      }
    }
    // local animate
    this.animateChop(side);
    this.refreshVisuals(false);
    this.updateHud();
    this.chopCooldown=0.04;
    // check local win/dead before server confirms
    const me=this.matchCtrl.getLocalState();
    if(me && !me.alive){
      this.cameras.main.shake(280,0.012);
    }
  }
  private animateChop(side:Side){
    const dur=110, start=performance.now();
    const anim=(now:number)=>{ const t=Math.min((now-start)/dur,1); const p=t<1?Math.sin(t*Math.PI):0; this.renderPlayer(side,p*1.2); if(t<1) requestAnimationFrame(anim); else this.renderPlayer(side,0);};
    requestAnimationFrame(anim);
    this.tweens.add({targets:this.treeContainer,x:TREE_X+(side==='left'?4:-4),duration:40,yoyo:true,ease:'Quad.easeOut',onComplete:()=>this.treeContainer.x=TREE_X});
    // particles
    const dir=side==='left'?1:-1; const baseX=TREE_X+dir*(TREE_WIDTH/2-6), baseY=LOGICAL_TREE_BOTTOM_Y+10;
    for(let i=0;i<5;i++){ const g=this.add.graphics(); g.fillStyle(Phaser.Math.RND.pick([PALETTE.trunk,PALETTE.trunkLight,PALETTE.trunkDark]),1); const sz=4+Math.random()*6; g.fillRect(-sz/2,-sz/2,sz,sz*0.6); g.setPosition(baseX,baseY); g.setDepth(15); this.add.existing(g); const vx=dir*(60+Math.random()*110)+(Math.random()-0.5)*40; const vy=-120-Math.random()*100-Math.random()*40; const rot=(Math.random()-0.5)*720; this.tweens.add({targets:g,x:baseX+vx*0.35,y:baseY+vy*0.35+80,angle:rot,alpha:0,duration:420+Math.random()*160,ease:'Cubic.easeOut',onComplete:()=>g.destroy()}); if(this.woodParticles.length>24){this.woodParticles.shift()?.destroy();} this.woodParticles.push(g);}
    this.tweens.add({targets:this.scoreText,scaleX:1.18,scaleY:1.18,duration:70,yoyo:true,ease:'Quad.easeOut'});
    this.cameras.main.shake(60,0.003);
  }
  private createDebugPanel(){ this.debugEl=document.createElement('div'); this.debugEl.id='debug-panel'; this.debugEl.style.cssText=`position:absolute;top:8px;left:8px;background:rgba(0,0,0,0.7);color:#0f0;font-family:monospace;font-size:11px;padding:8px;border-radius:6px;z-index:100;pointer-events:none;line-height:1.4;white-space:pre;`; document.getElementById('game-wrapper')?.appendChild(this.debugEl); }
  override update(_t:number, delta:number){
    const dt=delta/1000; if(this.chopCooldown>0) this.chopCooldown-=dt;

    // SELF-HEAL: if the server already flipped to playing (or the countdown
    // start time has clearly passed) but our status is stuck on 'countdown'
    // (lost matchStart), flip locally so controls come alive.
    if (this.matchCtrl.status === 'countdown') {
      const startsAt = this.matchCtrl.startsAt ?? 0;
      if (!startsAt || Date.now() > startsAt + 1500) {
        this.matchCtrl.status = 'playing';
        this.countdownOverlay.classList.add('hidden');
        this.refreshVisuals(true);
        this.updateHud();
      }
    }
    // If a countdown overlay is somehow visible while playing, clear it.
    if (this.matchCtrl.status === 'playing' && !this.countdownOverlay.classList.contains('hidden')) {
      if (Date.now() > (this.matchCtrl.startsAt ?? 0) + 1500) {
        this.countdownOverlay.classList.add('hidden');
      }
    }

    this.matchCtrl.update(dt);
    this.updateHud();
    // timer death check local
    const me=this.matchCtrl.getLocalState();
    if(me && this.matchCtrl.status==='playing' && !me.alive){
      // will be confirmed by server, but show locally
    }
    if(this.isDebug && this.debugEl && me){
      this.debugEl.textContent=`FPS:${Math.round(this.game.loop.actualFps)}\n` +
        `ui:${InputGate.getUiState()} canChop:${this.canAcceptChop()}\n` +
        `mpStatus:${this.matchCtrl.status} local:${!!me} alive:${me.alive}\n` +
        `side:${me.side} score:${me.score} time:${me.timeRemaining.toFixed(2)}\n` +
        `held:${me.heldPowerUp||'none'} seq:${this.matchCtrl.sequence}\n` +
        `opp:${this.matchCtrl.opponent.state?.score??0} conn:${this.matchCtrl.opponent.state?.connected??'-'}\n` +
        `incoming:${(me as any).incomingAttacks?.map((a:any)=>a.type+':'+a.inChops).join(',')||''}`;
    }
  }
}
