import Phaser from "phaser";
import { GameController, VISIBLE_SEGMENTS } from "../core/GameController";
import { AudioManager } from "../audio/AudioManager";
import { GameStorage } from "../storage/GameStorage";
import { InputGate } from "../input/InputGate";
import {
  GAME_WIDTH,
  GAME_HEIGHT,
  TREE_WIDTH,
  SEGMENT_HEIGHT,
} from "../constants";
import type { Side, BranchSide } from "../core/types";

const TREE_X = GAME_WIDTH / 2;
const GROUND_Y = GAME_HEIGHT - 80;
const TREE_RAISE = 18; // lift tree so safe branches clear the lumberjack's hat
const LOGICAL_TREE_BOTTOM_Y = GROUND_Y - SEGMENT_HEIGHT / 2 - TREE_RAISE; // bottom segment center
const PLAYER_Y = GROUND_Y - 32; // slightly lower than before (was -48) for comfortable gap

// Colors - original palette
const PALETTE = {
  skyTop: 0x6ec6ff,
  skyBottom: 0xc8ecff,
  mountain1: 0x9ab8d3,
  mountain2: 0x7aa0c2,
  forestBack: 0x2d6a4f,
  forestMid: 0x40916c,
  forestFront: 0x52b788,
  ground: 0x7bc67e,
  groundDark: 0x5fa55a,
  trunk: 0x8b5a2b,
  trunkDark: 0x6b4226,
  trunkLight: 0xa87c52,
  trunkRing: 0x5a3a1a,
  branch: 0x6b3a1f,
  branchDark: 0x4a2512,
  foliage: 0x2d6a4f,
  foliageLight: 0x52b788,
  foliageDark: 0x1b4332,
  lumberBody: 0xd94f30,
  lumberSkin: 0xffd6b8,
  lumberHat: 0x2b3a67,
  lumberPants: 0x2b3a67,
  lumberBoots: 0x3a2518,
  axeHandle: 0xc49a6c,
  axeHead: 0x8ea0b3,
  axeHeadDark: 0x6b7c8f,
  timeBg: 0x2b2b2b,
  timeFill: 0xffd23f,
  timeDanger: 0xff3b30,
};

export class GameScene extends Phaser.Scene {
  private controller!: GameController;
  private audio!: AudioManager;

  // rendering
  private treeContainer!: Phaser.GameObjects.Container;
  private segmentGroups: Phaser.GameObjects.Container[] = [];
  private playerContainer!: Phaser.GameObjects.Container;
  private playerBody!: Phaser.GameObjects.Graphics;
  private playerAxe!: Phaser.GameObjects.Graphics;
  private axePivot!: Phaser.GameObjects.Container;
  private shadow!: Phaser.GameObjects.Ellipse;
  private timeBarBg!: Phaser.GameObjects.Rectangle;
  private timeBarFill!: Phaser.GameObjects.Rectangle;
  private scoreText!: Phaser.GameObjects.Text;
  private highScoreText!: Phaser.GameObjects.Text;

  // html overlays
  private hudScoreEl!: HTMLElement;
  private hudHighEl!: HTMLElement;
  private startOverlay!: HTMLElement;
  private gameOverOverlay!: HTMLElement;
  private goScoreEl!: HTMLElement;
  private goHighEl!: HTMLElement;
  private goNewBadge!: HTMLElement;
  private soundBtn!: HTMLElement;
  private debugEl: HTMLElement | null = null;
  private hintEl!: HTMLElement;

  private isDebug = false;
  private chopCooldown = 0;
  private screenShakeIntensity = 0;
  private lastScore = 0;
  private timeWarningPlayed = false;
  private woodParticles: Phaser.GameObjects.Graphics[] = [];

  constructor() {
    super("GameScene");
  }

  create() {
    this.isDebug =
      new URLSearchParams(window.location.search).get("debug") === "true";
    const highScore = GameStorage.getHighScore();
    this.controller = new GameController(highScore);
    this.audio = new AudioManager();

    this.cameras.main.setBackgroundColor("#87CEEB");

    this.createBackground();
    this.createTreeContainer();
    this.createPlayer();
    this.createTimeBar();
    this.createScoreTexts();
    this.createHTMLHud();
    this.setupInput();
    this.setupSoundButton();
    this.refreshVisuals(true);
    this.updateHud();

    if (this.isDebug) this.createDebugPanel();

    // initial hint - only if not in menu mode (menu-overlay visible means we're in lobby)
    const menu = document.getElementById('menu-overlay');
    if (!menu || menu.classList.contains('hidden')) {
      this.showStartScreen();
    } else {
      // keep start overlay hidden until PLAY is pressed
      this.startOverlay.classList.add('hidden');
      this.hintEl.classList.add('hidden');
    }
  }

  private createBackground() {
    const g = this.add.graphics();
    // sky gradient
    for (let y = 0; y < GAME_HEIGHT; y++) {
      const t = y / GAME_HEIGHT;
      const r = Phaser.Math.Linear(0x6e, 0xc8, t);
      const gg = Phaser.Math.Linear(0xc6, 0xec, t);
      const b = Phaser.Math.Linear(0xff, 0xff, t);
      const col = (Math.round(r) << 16) | (Math.round(gg) << 8) | Math.round(b);
      g.fillStyle(col, 1);
      g.fillRect(0, y, GAME_WIDTH, 1);
    }

    // clouds
    const cloudG = this.add.graphics();
    cloudG.fillStyle(0xffffff, 0.85);
    const clouds = [
      { x: 80, y: 110, s: 1 },
      { x: 420, y: 90, s: 0.9 },
      { x: 280, y: 150, s: 0.7 },
      { x: 120, y: 190, s: 0.6 },
      { x: 380, y: 200, s: 0.65 },
    ];
    clouds.forEach((c) => {
      const s = c.s;
      [0, 22, 44].forEach((dx, i) => {
        cloudG.fillCircle(
          c.x + dx * s,
          c.y + (i % 2 === 0 ? 0 : 6) * s,
          (28 + i * 6) * s,
        );
      });
    });

    // mountains - back layer
    const m1 = this.add.graphics();
    m1.fillStyle(PALETTE.mountain1, 1);
    m1.beginPath();
    m1.moveTo(0, 420);
    m1.lineTo(120, 260);
    m1.lineTo(220, 360);
    m1.lineTo(320, 240);
    m1.lineTo(440, 340);
    m1.lineTo(GAME_WIDTH, 280);
    m1.lineTo(GAME_WIDTH, 420);
    m1.lineTo(0, 420);
    m1.closePath();
    m1.fillPath();
    // highlight snow caps
    m1.fillStyle(0xffffff, 0.9);
    m1.fillTriangle(120, 260, 100, 290, 140, 290);
    m1.fillTriangle(320, 240, 300, 275, 340, 275);

    const m2 = this.add.graphics();
    m2.fillStyle(PALETTE.mountain2, 1);
    m2.beginPath();
    m2.moveTo(0, 450);
    m2.lineTo(80, 340);
    m2.lineTo(180, 400);
    m2.lineTo(260, 320);
    m2.lineTo(360, 380);
    m2.lineTo(480, 330);
    m2.lineTo(GAME_WIDTH, 400);
    m2.lineTo(GAME_WIDTH, 470);
    m2.lineTo(0, 470);
    m2.closePath();
    m2.fillPath();

    // distant forest layers
    const forestBack = this.add.graphics();
    forestBack.fillStyle(PALETTE.forestBack, 1);
    this.drawForestSilhouette(forestBack, 470, 26, 18);
    const forestMid = this.add.graphics();
    forestMid.fillStyle(PALETTE.forestMid, 1);
    this.drawForestSilhouette(forestMid, 540, 34, 22);
    const forestFront = this.add.graphics();
    forestFront.fillStyle(PALETTE.forestFront, 0.95);
    this.drawForestSilhouette(forestFront, 600, 40, 26);

    // ground
    const ground = this.add.graphics();
    ground.fillStyle(PALETTE.ground, 1);
    ground.fillRect(0, GROUND_Y, GAME_WIDTH, GAME_HEIGHT - GROUND_Y);
    ground.fillStyle(PALETTE.groundDark, 1);
    ground.fillRect(0, GROUND_Y, GAME_WIDTH, 10);
    // ground texture dots
    ground.fillStyle(0xffffff, 0.12);
    for (let i = 0; i < 40; i++) {
      const x = (i * 137) % GAME_WIDTH;
      const y = GROUND_Y + 18 + (i % 4) * 12;
      ground.fillCircle(x, y, 2);
    }
  }

  private drawForestSilhouette(
    g: Phaser.GameObjects.Graphics,
    baseY: number,
    w: number,
    h: number,
  ) {
    g.beginPath();
    g.moveTo(0, baseY);
    for (let x = 0; x <= GAME_WIDTH; x += w) {
      const peak = baseY - h - (x % 60) * 0.3;
      g.lineTo(x + w / 2, peak);
      g.lineTo(x + w, baseY);
    }
    g.lineTo(GAME_WIDTH, GAME_HEIGHT);
    g.lineTo(0, GAME_HEIGHT);
    g.closePath();
    g.fillPath();
  }

  private createTreeContainer() {
    this.treeContainer = this.add.container(TREE_X, 0);
    this.treeContainer.setDepth(3);
    this.segmentGroups = [];
    for (let i = 0; i < VISIBLE_SEGMENTS; i++) {
      const cont = this.add.container(0, 0);
      this.treeContainer.add(cont);
      this.segmentGroups.push(cont);
    }
  }

  private createSegmentGraphics(
    branch: BranchSide,
  ): Phaser.GameObjects.Container {
    const cont = this.add.container(0, 0);
    const g = this.add.graphics();
    cont.add(g);

    const w = TREE_WIDTH;
    const h = SEGMENT_HEIGHT;
    const halfW = w / 2;
    // trunk rectangle
    g.fillStyle(PALETTE.trunk, 1);
    g.fillRect(-halfW, -h / 2, w, h);
    // inner shading
    g.fillStyle(PALETTE.trunkDark, 1);
    g.fillRect(-halfW, -h / 2, 14, h);
    g.fillRect(halfW - 10, -h / 2, 10, h);
    // wood grain lines
    g.lineStyle(2, PALETTE.trunkLight, 0.35);
    g.lineBetween(-halfW + 22, -h / 2 + 8, halfW - 22, -h / 2 + 8);
    g.lineBetween(-halfW + 18, 0, halfW - 18, 0);
    g.lineBetween(-halfW + 22, h / 2 - 8, halfW - 22, h / 2 - 8);
    // rings at bottom edge
    g.lineStyle(1.5, PALETTE.trunkRing, 0.5);
    g.strokeRect(-halfW + 6, -h / 2 + 2, w - 12, h - 4);
    // horizontal seam
    g.lineStyle(2, PALETTE.trunkDark, 0.6);
    g.lineBetween(-halfW, -h / 2, halfW, -h / 2);
    g.lineBetween(-halfW, h / 2, halfW, h / 2);

    if (branch !== "none") {
      const dir = branch === "left" ? -1 : 1;
      const bx = dir * (halfW - 2);
      // branch trunk
      const bg = this.add.graphics();
      bg.fillStyle(PALETTE.branch, 1);
      // branch rectangle extending outward
      const bW = 86;
      const bH = 22;
      const bY = -2;
      // main limb
      bg.fillRect(dir === -1 ? bx - bW : bx, bY - bH / 2, bW, bH);
      // taper end
      bg.fillStyle(PALETTE.branchDark, 1);
      bg.fillRect(dir === -1 ? bx - bW : bx + bW - 10, bY - bH / 2, 10, bH);
      // foliage blob
      const fx = dir === -1 ? bx - bW - 18 : bx + bW + 18;
      // shadow
      bg.fillStyle(PALETTE.foliageDark, 1);
      bg.fillCircle(fx + 3, 4, 28);
      bg.fillStyle(PALETTE.foliage, 1);
      bg.fillCircle(fx, 0, 30);
      bg.fillCircle(fx - 14, 10, 20);
      bg.fillCircle(fx + 14, 10, 20);
      bg.fillCircle(fx, -16, 18);
      bg.fillStyle(PALETTE.foliageLight, 1);
      bg.fillCircle(fx - 6, -6, 9);
      bg.fillCircle(fx + 6, 4, 6);
      cont.add(bg);

      // warning outline for readability: subtle white highlight under branch
      const outline = this.add.graphics();
      outline.lineStyle(2, 0xffffff, 0.18);
      outline.strokeRect(
        dir === -1 ? bx - bW - 1 : bx - 1,
        bY - bH / 2 - 1,
        bW + 2,
        bH + 2,
      );
      cont.add(outline);
    }

    return cont;
  }

  private createPlayer() {
    this.shadow = this.add.ellipse(
      TREE_X,
      GROUND_Y - 6,
      120,
      18,
      0x000000,
      0.18,
    );
    // stump base to hide gap when tree is raised (extends trunk to ground)
    const stump = this.add.graphics();
    stump.fillStyle(PALETTE.trunkDark, 1);
    stump.fillRect(
      TREE_X - TREE_WIDTH / 2 - 4,
      LOGICAL_TREE_BOTTOM_Y + SEGMENT_HEIGHT / 2,
      TREE_WIDTH + 8,
      GROUND_Y - (LOGICAL_TREE_BOTTOM_Y + SEGMENT_HEIGHT / 2),
    );
    stump.fillStyle(PALETTE.trunk, 1);
    stump.fillRect(
      TREE_X - TREE_WIDTH / 2,
      LOGICAL_TREE_BOTTOM_Y + SEGMENT_HEIGHT / 2,
      TREE_WIDTH,
      GROUND_Y - (LOGICAL_TREE_BOTTOM_Y + SEGMENT_HEIGHT / 2),
    );
    // roots
    stump.fillStyle(PALETTE.trunkDark, 1);
    stump.fillTriangle(
      TREE_X - TREE_WIDTH / 2,
      GROUND_Y,
      TREE_X - TREE_WIDTH / 2 - 10,
      GROUND_Y,
      TREE_X - TREE_WIDTH / 2 + 10,
      GROUND_Y - 10,
    );
    stump.fillTriangle(
      TREE_X + TREE_WIDTH / 2,
      GROUND_Y,
      TREE_X + TREE_WIDTH / 2 + 10,
      GROUND_Y,
      TREE_X + TREE_WIDTH / 2 - 10,
      GROUND_Y - 10,
    );
    stump.setDepth(1);

    this.playerContainer = this.add.container(0, 0);
    // scale slightly for readability
    this.playerContainer.setDepth(10);

    // Body graphics
    this.playerBody = this.add.graphics();
    this.axePivot = this.add.container(0, 0);
    this.playerAxe = this.add.graphics();

    this.playerContainer.add(this.playerBody);
    this.playerContainer.add(this.axePivot);
    this.axePivot.add(this.playerAxe);

    this.add.existing(this.playerContainer);

    this.renderPlayer("left", 0);
  }

  private renderPlayer(side: Side, swingProgress: number) {
    const dir = side === "left" ? -1 : 1;
    const x = TREE_X + dir * (TREE_WIDTH / 2 + 48);
    const y = PLAYER_Y;

    this.playerContainer.setPosition(x, y);
    this.playerContainer.setScale(dir, 1); // flip horizontally - but need to keep text? Just flip container

    // Since flipping container flips all, we invert scale of internal to keep? Simple: draw mirrored by dir logic, not scale.
    // Instead reset scale and draw accordingly
    this.playerContainer.setScale(1, 1);
    this.playerContainer.x = x;

    this.playerBody.clear();
    this.playerAxe.clear();

    const s = dir; // for offset calculations when flipped we already positioned x, so draw facing toward tree

    // boots
    this.playerBody.fillStyle(PALETTE.lumberBoots, 1);
    this.playerBody.fillRoundedRect(-18 + (s === -1 ? 0 : 0), 30, 16, 10, 3);
    this.playerBody.fillRoundedRect(2 + (s === -1 ? 0 : 0), 30, 16, 10, 3);
    // pants
    this.playerBody.fillStyle(PALETTE.lumberPants, 1);
    this.playerBody.fillRect(-16, 14, 32, 22);
    // body
    this.playerBody.fillStyle(PALETTE.lumberBody, 1);
    this.playerBody.fillRoundedRect(-20, -14, 40, 30, 6);
    // suspenders
    this.playerBody.lineStyle(3, 0xffd23f, 1);
    this.playerBody.lineBetween(-10, -14, -8, 14);
    this.playerBody.lineBetween(10, -14, 8, 14);
    // arms - swing anim
    const swing = swingProgress; // 0..1
    const armAngle = Phaser.Math.Linear(0, -70, Math.sin(swing * Math.PI));
    // left arm (holding axe)
    this.playerBody.fillStyle(PALETTE.lumberSkin, 1);
    // simple arm rectangle rotated - we approximate with polygon
    // We'll draw axe separately
    // head
    this.playerBody.fillStyle(PALETTE.lumberSkin, 1);
    this.playerBody.fillCircle(0, -28, 18);
    // beard
    this.playerBody.fillStyle(0x5a3a1a, 1);
    this.playerBody.fillCircle(0, -20, 14);
    this.playerBody.fillStyle(PALETTE.lumberSkin, 1);
    this.playerBody.fillCircle(0, -26, 6);
    // eyes
    this.playerBody.fillStyle(0x1a1a1a, 1);
    this.playerBody.fillCircle(-6, -32, 2.5);
    this.playerBody.fillCircle(6, -32, 2.5);
    this.playerBody.fillStyle(0xffffff, 1);
    this.playerBody.fillCircle(-5, -33, 0.9);
    this.playerBody.fillCircle(7, -33, 0.9);
    // hat
    this.playerBody.fillStyle(PALETTE.lumberHat, 1);
    this.playerBody.fillRect(-20, -48, 40, 14);
    this.playerBody.fillRect(-16, -60, 32, 16);
    this.playerBody.fillStyle(0xff3b30, 1);
    this.playerBody.fillRect(-16, -48, 32, 4);
    // nose
    this.playerBody.fillStyle(0xffa07a, 1);
    this.playerBody.fillCircle(0, -26, 2);

    // Axe - pivot at hand
    // hand position
    const handX = 18 * (side === "left" ? 1 : -1); // relative to player center, but since we flipped via x, handle
    // Actually we positioned container at x, so local coords: positive is to right in world. Tree is toward center.
    // For left side (player left of tree, tree to right), axe should be to the right of player
    // For right side, axe to left
    const axeDir = side === "left" ? 1 : -1;
    const baseX = axeDir * 16;
    const baseY = 0;

    this.axePivot.setPosition(baseX, baseY);
    this.axePivot.setRotation(Phaser.Math.DegToRad(armAngle * axeDir));

    this.playerAxe.fillStyle(PALETTE.axeHandle, 1);
    // handle
    this.playerAxe.fillRoundedRect(-4, -6, 46 * axeDir, 8, 2);
    // head
    this.playerAxe.fillStyle(PALETTE.axeHead, 1);
    // axe head polygon - at end of handle
    const headX = 38 * axeDir;
    this.playerAxe.fillRect(headX - (axeDir === 1 ? 0 : 14), -14, 14, 28);
    this.playerAxe.fillStyle(PALETTE.axeHeadDark, 1);
    this.playerAxe.fillRect(
      headX - (axeDir === 1 ? 0 : 14) + (axeDir === 1 ? 10 : 0),
      -14,
      4,
      28,
    );
    // edge shine
    this.playerAxe.fillStyle(0xffffff, 0.35);
    this.playerAxe.fillRect(
      headX - (axeDir === 1 ? 0 : 14) + (axeDir === 1 ? 12 : 0),
      -12,
      2,
      24,
    );

    // if dead, slump
    if (this.controller && this.controller.state.status === "gameOver") {
      this.playerContainer.setRotation(Phaser.Math.DegToRad(75 * axeDir));
      this.playerContainer.y += 18;
    } else {
      this.playerContainer.setRotation(0);
    }
  }

  private createTimeBar() {
    const w = 320;
    const h = 14;
    const x = GAME_WIDTH / 2;
    const y = 88;
    this.timeBarBg = this.add.rectangle(x, y, w, h, PALETTE.timeBg, 1);
    this.timeBarBg.setStrokeStyle(2, 0xffffff, 0.9);
    // inner fill
    this.timeBarFill = this.add.rectangle(
      x - w / 2 + 2,
      y,
      w - 4,
      h - 4,
      PALETTE.timeFill,
      1,
    );
    this.timeBarFill.setOrigin(0, 0.5);
  }

  private createScoreTexts() {
    this.scoreText = this.add.text(GAME_WIDTH / 2, 36, "0", {
      fontFamily: "system-ui, sans-serif",
      fontSize: "44px",
      fontStyle: "900",
      color: "#ffffff",
      stroke: "#1a1a1a",
      strokeThickness: 6,
    });
    this.scoreText.setOrigin(0.5, 0.5);
    this.scoreText.setDepth(20);

    this.highScoreText = this.add.text(GAME_WIDTH / 2, 62, "BEST 0", {
      fontFamily: "system-ui, sans-serif",
      fontSize: "13px",
      fontStyle: "700",
      color: "#ffffff",
      stroke: "#1a1a1a",
      strokeThickness: 3,
    });
    this.highScoreText.setOrigin(0.5, 0.5);
    this.highScoreText.setDepth(20);
  }

  private createHTMLHud() {
    const container = document.getElementById("hud")!;
    this.hudScoreEl = document.getElementById("hud-score")!;
    this.hudHighEl = document.getElementById("hud-high")!;
    this.startOverlay = document.getElementById("start-overlay")!;
    this.gameOverOverlay = document.getElementById("game-over-overlay")!;
    this.goScoreEl = document.getElementById("go-score")!;
    this.goHighEl = document.getElementById("go-high")!;
    this.goNewBadge = document.getElementById("go-new-badge")!;
    this.soundBtn = document.getElementById("sound-toggle")!;
    this.hintEl = document.getElementById("hint")!;
    // Ensure hud container is visible only if not in menu
    const menu = document.getElementById('menu-overlay');
    if (menu && !menu.classList.contains('hidden')) {
      container.style.display = 'none';
      this.hintEl.classList.add('hidden');
    } else {
      container.style.display = "flex";
    }
  }

  private isTyping(): boolean {
    return InputGate.isTyping();
  }

  private setupInput() {
    // prevent Phaser handling when typing in lobby inputs
    const nameInput = document.getElementById('player-name-input');
    const codeInput = document.getElementById('room-code-input');
    [nameInput, codeInput].forEach(el => {
      el?.addEventListener('keydown', (e) => e.stopPropagation());
      el?.addEventListener('keypress', (e) => e.stopPropagation());
    });

    // keyboard — gated by centralized InputGate
    this.input.keyboard?.on("keydown", (e: KeyboardEvent) => {
      if (e.repeat) return;
      const state = InputGate.getUiState();
      // single-player game-over screen: Esc = menu, Space/Enter = play again
      if (state === 'singleOver') {
        if (e.key === 'Escape') (window as any).showMenu?.();
        else if (e.key === ' ' || e.key === 'Enter') this.restart();
        return;
      }
      // single-player start screen: Space/Enter starts with the side matching the key
      if (state === 'singleStart') {
        if (e.key === ' ' || e.key === 'Enter') {
          this.audio.unlock();
          this.handleAction('left');
        }
        return;
      }
      if (!InputGate.canChop()) return;
      if (e.key === "ArrowLeft" || e.key.toLowerCase() === "a")
        this.handleAction("left");
      else if (e.key === "ArrowRight" || e.key.toLowerCase() === "d")
        this.handleAction("right");
    });

    // pointer — gated by centralized InputGate
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      // let DOM overlays/buttons handle their own taps
      const target = pointer.event?.target as HTMLElement | undefined;
      if (target?.closest && (target.closest("#sound-toggle") || target.closest("#game-over-overlay") || target.closest("#menu-overlay") || target.closest("#duel-lobby") || target.closest("#duel-result") || target.closest("#start-overlay"))) return;

      const state = InputGate.getUiState();
      if (state === 'singleStart') {
        // tap on the start screen begins the game on the tapped side
        this.audio.unlock();
        this.startOverlay.classList.add('hidden');
        this.handleAction(isLeft(pointer) ? "left" : "right");
        return;
      }
      if (state !== 'playing') return; // menu/lobby/overlays: controls inactive
      this.audio.unlock();
      this.handleAction(isLeft(pointer) ? "left" : "right");
    });

    function isLeft(pointer: Phaser.Input.Pointer) {
      return pointer.x < GAME_WIDTH / 2;
    }

    // Game over buttons: PLAY AGAIN + MENU
    const btnRestart = document.getElementById('btn-single-restart');
    const btnMenu = document.getElementById('btn-single-menu');
    btnRestart?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.restart();
    });
    btnMenu?.addEventListener('click', (e) => {
      e.stopPropagation();
      (window as any).showMenu?.();
    });

    // prevent scrolling / gestures on canvas area
    const canvas = this.game.canvas;
    canvas.addEventListener("touchmove", (e) => e.preventDefault(), {
      passive: false,
    });
  }

  private setupSoundButton() {
    const updateIcon = () => {
      this.soundBtn.textContent = this.audio.isEnabled() ? "🔊" : "🔇";
      this.soundBtn.setAttribute(
        "aria-label",
        this.audio.isEnabled() ? "Sound on" : "Sound off",
      );
    };
    updateIcon();
    this.soundBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.audio.setEnabled(!this.audio.isEnabled());
      updateIcon();
      this.audio.unlock();
      if (this.audio.isEnabled()) this.audio.chop();
    });
    // also pointerdown for touch
    this.soundBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  }

  private handleAction(side: Side) {
    if (this.chopCooldown > 0) return; // tiny debounce to avoid double fire same frame, but keep responsive
    const prevScore = this.controller.state.score;
    const result = this.controller.chop(side);

    // haptics
    try {
      if (GameStorage.getHapticsEnabled() && "vibrate" in navigator) {
        if (result.gameOver) navigator.vibrate(120);
        else navigator.vibrate(12);
      }
    } catch {}

    // audio
    if (result.gameOver && result.reason === "branch") {
      this.audio.hit();
      setTimeout(() => this.audio.gameOver(), 120);
    } else if (result.gameOver && result.reason === undefined) {
      // fallback
      this.audio.gameOver();
    } else {
      this.audio.chop();
      // milestone sound every 10
      if (
        Math.floor(this.controller.state.score / 10) >
        Math.floor(prevScore / 10)
      ) {
        setTimeout(() => this.audio.scoreMilestone(), 60);
      }
    }

    // visual feedback
    this.animateChop(side, result.gameOver);
    this.refreshVisuals(false);
    this.updateHud();
    this.lastScore = this.controller.state.score;

    if (result.gameOver) {
      this.onGameOver();
    } else {
      // hide start overlay if was visible
      this.startOverlay.classList.add("hidden");
      this.hintEl.classList.add("hidden");
    }

    // small cooldown to prevent accidental double taps within 40ms but allow rapid tapping
    this.chopCooldown = 0.04;
  }

  private animateChop(side: Side, isGameOver: boolean) {
    // axe swing tween via manual progress
    const duration = 110;
    const start = performance.now();
    const animate = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      // ease out
      const p = t < 1 ? Math.sin(t * Math.PI) : 0;
      this.renderPlayer(side, p * 1.2);
      if (t < 1) requestAnimationFrame(animate);
      else {
        if (!isGameOver) this.renderPlayer(side, 0);
      }
    };
    requestAnimationFrame(animate);

    // tree impact: quick shake of tree container
    this.tweens.add({
      targets: this.treeContainer,
      x: TREE_X + (side === "left" ? 4 : -4),
      duration: 40,
      yoyo: true,
      ease: "Quad.easeOut",
      onComplete: () => {
        this.treeContainer.x = TREE_X;
      },
    });

    // particles
    this.spawnChips(side);

    // score pop
    this.tweens.add({
      targets: this.scoreText,
      scaleX: 1.18,
      scaleY: 1.18,
      duration: 70,
      yoyo: true,
      ease: "Quad.easeOut",
    });

    if (isGameOver) {
      this.cameras.main.shake(280, 0.012);
      // flash
      const flash = this.add.rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0xff3b30,
        0.22,
      );
      flash.setDepth(50);
      this.tweens.add({
        targets: flash,
        alpha: 0,
        duration: 260,
        onComplete: () => flash.destroy(),
      });
    } else {
      // subtle shake per chop
      this.cameras.main.shake(60, 0.003);
    }
  }

  private spawnChips(side: Side) {
    const dir = side === "left" ? 1 : -1;
    const baseX = TREE_X + dir * (TREE_WIDTH / 2 - 6);
    const baseY = LOGICAL_TREE_BOTTOM_Y + 10;

    for (let i = 0; i < 5; i++) {
      const g = this.add.graphics();
      g.fillStyle(
        Phaser.Math.RND.pick([
          PALETTE.trunk,
          PALETTE.trunkLight,
          PALETTE.trunkDark,
        ]),
        1,
      );
      const sz = 4 + Math.random() * 6;
      // chip shape - small rectangle rotated
      g.fillRect(-sz / 2, -sz / 2, sz, sz * 0.6);
      g.setPosition(baseX, baseY);
      g.setDepth(15);
      this.add.existing(g);
      const vx = dir * (60 + Math.random() * 110) + (Math.random() - 0.5) * 40;
      const vy = -120 - Math.random() * 100 - Math.random() * 40;
      const rot = (Math.random() - 0.5) * 720;
      this.tweens.add({
        targets: g,
        x: baseX + vx * 0.35,
        y: baseY + vy * 0.35 + 80,
        angle: rot,
        alpha: 0,
        duration: 420 + Math.random() * 160,
        ease: "Cubic.easeOut",
        onComplete: () => g.destroy(),
      });
      // cap
      if (this.woodParticles.length > 24) {
        const old = this.woodParticles.shift();
        old?.destroy();
      }
      this.woodParticles.push(g);
    }

    // leaf puff if branch was on chopped log? visual flair - spawn leaves regardless occasionally
    if (Math.random() < 0.35) {
      for (let i = 0; i < 3; i++) {
        const leaf = this.add.graphics();
        leaf.fillStyle(
          Phaser.Math.RND.pick([PALETTE.foliage, PALETTE.foliageLight]),
          1,
        );
        leaf.fillCircle(0, 0, 5 + Math.random() * 4);
        leaf.setPosition(baseX + (Math.random() - 0.5) * 30, baseY - 10);
        leaf.setDepth(15);
        this.tweens.add({
          targets: leaf,
          x: leaf.x + (Math.random() - 0.5) * 80,
          y: leaf.y - 40 - Math.random() * 50,
          alpha: 0,
          duration: 500 + Math.random() * 300,
          onComplete: () => leaf.destroy(),
        });
      }
    }
  }

  private refreshVisuals(immediate: boolean) {
    const segs = this.controller.state.segments;
    // segs[0] is bottom (at LOGICAL_TREE_BOTTOM_Y), segs[n] goes up
    for (let i = 0; i < VISIBLE_SEGMENTS; i++) {
      const seg = segs[i];
      const cont = this.segmentGroups[i];
      cont.removeAll(true);
      if (!seg) continue;
      const graphicsCont = this.createSegmentGraphics(seg.branch as BranchSide);
      cont.add(graphicsCont);
      const y = LOGICAL_TREE_BOTTOM_Y - i * SEGMENT_HEIGHT;
      if (immediate) {
        cont.setPosition(0, y);
        cont.setAlpha(1);
        cont.setScale(1);
      } else {
        // if this is a new top segment, animate in from top
        if (i === VISIBLE_SEGMENTS - 1) {
          cont.setPosition(0, y - SEGMENT_HEIGHT);
          cont.setAlpha(0);
          this.tweens.add({
            targets: cont,
            y,
            alpha: 1,
            duration: 90,
            ease: "Quad.easeOut",
          });
        } else {
          // existing segments slide down
          const fromY = cont.y;
          cont.setPosition(0, fromY);
          this.tweens.add({
            targets: cont,
            y,
            duration: 70,
            ease: "Quad.easeOut",
          });
        }
      }
    }

    // also update player position to match current side
    this.renderPlayer(this.controller.state.playerSide, 0);
  }

  private updateHud() {
    const s = this.controller.state;
    this.scoreText.setText(String(s.score));
    this.highScoreText.setText(`BEST ${s.highScore}`);
    this.hudScoreEl.textContent = String(s.score);
    this.hudHighEl.textContent = String(s.highScore);
    // time bar
    const pct = Phaser.Math.Clamp(s.timeRemaining / s.maxTime, 0, 1);
    const w = 316; // inner width
    this.timeBarFill.width = w * pct;
    // color danger when low
    if (pct < 0.25) {
      this.timeBarFill.setFillStyle(PALETTE.timeDanger, 1);
      if (!this.timeWarningPlayed && s.status === "playing") {
        // subtle warning
        if (s.timeRemaining < 1.2) {
          this.timeWarningPlayed = true;
          // could play tick
        }
      }
    } else {
      this.timeBarFill.setFillStyle(PALETTE.timeFill, 1);
      this.timeWarningPlayed = false;
    }
    // hide time bar when not playing? keep visible but full
    this.timeBarBg.setVisible(true);
    this.timeBarFill.setVisible(true);
  }

  private showStartScreen() {
    this.startOverlay.classList.remove("hidden");
    this.gameOverOverlay.classList.add("hidden");
    this.hintEl.classList.remove("hidden");
    // update high score in start overlay
    const highEl = document.getElementById("start-high")!;
    highEl.textContent = String(this.controller.state.highScore);
  }

  private onGameOver() {
    // persist high score
    GameStorage.setHighScore(this.controller.state.highScore);

    this.goScoreEl.textContent = String(this.controller.state.score);
    this.goHighEl.textContent = String(this.controller.state.highScore);
    const isNewHigh =
      this.controller.state.score === this.controller.state.highScore &&
      this.controller.state.score > 0;
    this.goNewBadge.classList.toggle("hidden", !isNewHigh);

    // slight delay for impact
    this.time.delayedCall(220, () => {
      this.gameOverOverlay.classList.remove("hidden");
    });

    // render slumped player
    this.renderPlayer(this.controller.state.playerSide, 0);
  }

  private restart() {
    const hs = GameStorage.getHighScore();
    // keep highest
    const currentHigh = Math.max(hs, this.controller.state.highScore);
    this.controller.reset(currentHigh);
    this.lastScore = 0;
    this.gameOverOverlay.classList.add("hidden");
    this.startOverlay.classList.add("hidden");
    this.hintEl.classList.add("hidden");
    this.refreshVisuals(true);
    this.updateHud();
    // quick flash to indicate restart
    this.cameras.main.flash(120, 255, 255, 255, false);
  }

  private createDebugPanel() {
    this.debugEl = document.createElement("div");
    this.debugEl.id = "debug-panel";
    this.debugEl.style.cssText = `position:absolute;top:8px;left:8px;background:rgba(0,0,0,0.7);color:#0f0;font-family:monospace;font-size:11px;padding:8px;border-radius:6px;z-index:100;pointer-events:none;line-height:1.4;white-space:pre;`;
    document.getElementById("game-wrapper")?.appendChild(this.debugEl);
  }

  override update(_time: number, delta: number) {
    const dt = delta / 1000;

    if (this.chopCooldown > 0) this.chopCooldown -= dt;

    // Simulation only runs during actual gameplay — menu/game-over pauses it
    const ui = InputGate.getUiState();
    if (ui === 'playing' && this.controller.state.status === "playing") {
      this.controller.update(dt);
      this.updateHud();
      const after: string = this.controller.state.status;
      if (after === "gameOver") {
        this.audio.gameOver();
        try {
          if ("vibrate" in navigator) navigator.vibrate(180);
        } catch {}
        this.onGameOver();
        this.renderPlayer(this.controller.state.playerSide, 0);
      }
    }

    // Debug update
    if (this.isDebug && this.debugEl) {
      const s = this.controller.state;
      const queue = s.segments
        .slice(0, 6)
        .map((seg) => seg.branch[0].toUpperCase())
        .join(" ");
      this.debugEl.textContent =
        `FPS: ${Math.round(this.game.loop.actualFps)}\n` +
        `side: ${s.playerSide}\n` +
        `status: ${s.status}\n` +
        `score: ${s.score}\n` +
        `time: ${s.timeRemaining.toFixed(2)}/${s.maxTime.toFixed(2)}\n` +
        `queue(bottom→top): ${queue}\n` +
        `danger: ${s.segments[0]?.branch}`;
    }
  }
}
