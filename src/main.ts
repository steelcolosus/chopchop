import './styles/game.css';
import Phaser from 'phaser';
import { createGameConfig } from './game/config';
import { MultiplayerClient } from './multiplayer/MultiplayerClient';
import { DuelMatchController } from './multiplayer/DuelMatchController';

const parent = document.getElementById('phaser-root') as HTMLElement;
const config = createGameConfig(parent);
const game = new Phaser.Game(config);

// Prevent context menu / text selection / double-tap zoom on game area
document.addEventListener('contextmenu', (e) => {
  if ((e.target as HTMLElement).closest('#phaser-root')) e.preventDefault();
});
document.addEventListener('selectstart', (e) => {
  if ((e.target as HTMLElement).closest('#phaser-root')) e.preventDefault();
});
let lastTouch = 0;
document.addEventListener('touchend', (e) => {
  if ((e.target as HTMLElement).closest('#phaser-root')) {
    const now = Date.now();
    if (now - lastTouch < 300) e.preventDefault();
    lastTouch = now;
  }
}, { passive: false });

// Menu handling
const menuOverlay = document.getElementById('menu-overlay')!;
const startOverlay = document.getElementById('start-overlay')!;
const duelLobby = document.getElementById('duel-lobby')!;
const duelResult = document.getElementById('duel-result')!;
const duelHud = document.getElementById('duel-hud')!;
const powerupSlot = document.getElementById('powerup-slot')!;
const miniLane = document.getElementById('opponent-minilane')!;
const incomingBanner = document.getElementById('incoming-banner')!;
const neckBanner = document.getElementById('neck-banner')!;
const gameOverOverlay = document.getElementById('game-over-overlay')!;
const hintEl = document.getElementById('hint')!;

const btnPlay = document.getElementById('btn-play')!;
const btnDuel = document.getElementById('btn-duel')!;
const btnBack = document.getElementById('btn-back-menu')!;
const btnBackSingle = document.getElementById('btn-back-from-single')!;
const btnCreate = document.getElementById('btn-create-room')!;
const btnJoin = document.getElementById('btn-join-room')!;
const btnCopy = document.getElementById('btn-copy-code')!;
const roomCodeInput = document.getElementById('room-code-input') as HTMLInputElement;
const playerNameInput = document.getElementById('player-name-input') as HTMLInputElement;
const roomCodeDisplay = document.getElementById('room-code-display')!;
const roomCodeValue = document.getElementById('room-code-value')!;
const lobbyStatus = document.getElementById('lobby-status')!;
const btnRematch = document.getElementById('btn-rematch')!;
const btnExit = document.getElementById('btn-exit-duel')!;

let mpClient: MultiplayerClient | null = null;
let matchCtrl: DuelMatchController | null = null;
let currentMode: 'menu' | 'single' | 'duel' = 'menu';

// remember name
playerNameInput.value = localStorage.getItem('lumberjack_playerName') || '';
playerNameInput.addEventListener('input', () => {
  localStorage.setItem('lumberjack_playerName', playerNameInput.value);
});

function showMenu() {
  currentMode = 'menu';
  menuOverlay.classList.remove('hidden');
  startOverlay.classList.add('hidden');
  duelLobby.classList.add('hidden');
  duelResult.classList.add('hidden');
  gameOverOverlay.classList.add('hidden');
  duelHud.classList.add('hidden');
  powerupSlot.classList.add('hidden');
  miniLane.classList.add('hidden');
  incomingBanner.classList.add('hidden');
  neckBanner.classList.add('hidden');
  hintEl.classList.add('hidden');
  document.getElementById('duel-countdown')!.classList.add('hidden');
  document.getElementById('hud')!.style.display = 'none';
  // update menu high
  const mh = document.getElementById('menu-high') as HTMLElement;
  const sh = localStorage.getItem('lumberjack_highScore') || '0';
  if (mh) mh.textContent = sh;
  const sh2 = document.getElementById('start-high');
  if (sh2) sh2.textContent = sh;
  // ensure GameScene is active, DuelScene stopped
  if (game.scene.isActive('DuelScene')) game.scene.stop('DuelScene');
  if (!game.scene.isActive('GameScene')) game.scene.start('GameScene');
}

function startSinglePlayer() {
  currentMode = 'single';
  menuOverlay.classList.add('hidden');
  startOverlay.classList.remove('hidden');
  duelLobby.classList.add('hidden');
  duelHud.classList.add('hidden');
  powerupSlot.classList.add('hidden');
  miniLane.classList.add('hidden');
  incomingBanner.classList.add('hidden');
  neckBanner.classList.add('hidden');
  duelResult.classList.add('hidden');
  document.getElementById('duel-countdown')!.classList.add('hidden');
  if (!game.scene.isActive('GameScene')) {
    try { game.scene.stop('DuelScene'); } catch {}
    game.scene.start('GameScene');
  } else {
    // reset GameScene to show start screen
    const sc: any = game.scene.getScene('GameScene');
    if (sc && sc.showStartScreen) {
      // need to refresh high display
      const high = localStorage.getItem('lumberjack_highScore') || '0';
      const el = document.getElementById('start-high');
      if (el) el.textContent = high;
      sc.showStartScreen?.();
    }
  }
  document.getElementById('hud')!.style.display = 'flex';
  hintEl.classList.remove('hidden');
}

// set initial menu high
const menuHigh = document.getElementById('menu-high');
if (menuHigh) menuHigh.textContent = localStorage.getItem('lumberjack_highScore') || '0';

btnPlay.addEventListener('click', () => {
  startSinglePlayer();
});

btnDuel.addEventListener('click', () => {
  menuOverlay.classList.add('hidden');
  startOverlay.classList.add('hidden');
  duelLobby.classList.remove('hidden');
  // init lobby client if not yet
  ensureMpClient();
});

btnBack.addEventListener('click', () => {
  if (mpClient) {
    try { mpClient.send({ type: 'leaveRoom' }); } catch {}
    mpClient.disconnect(true);
    mpClient = null;
    matchCtrl = null;
  }
  roomCodeDisplay.classList.add('hidden');
  lobbyStatus.textContent = '';
  lobbyStatus.style.color = '#6b7280';
  showMenu();
});
if (btnBackSingle) {
  btnBackSingle.addEventListener('click', () => {
    startOverlay.classList.add('hidden');
    showMenu();
  });
}

// Duel items toggle (lobby)
const btnItemsToggle = document.getElementById('btn-items-toggle');
const itemsGrid = document.getElementById('items-grid');
if (btnItemsToggle && itemsGrid) {
  const set = (open: boolean) => {
    btnItemsToggle.setAttribute('aria-expanded', String(open));
    itemsGrid.classList.toggle('hidden', !open);
    btnItemsToggle.querySelector('.chev')!.textContent = open ? '▴' : '▾';
  };
  btnItemsToggle.addEventListener('click', () => {
    const open = itemsGrid.classList.contains('hidden');
    set(open);
  });
  // prevent lobby chops when interacting with toggle
  btnItemsToggle.addEventListener('pointerdown', (e) => e.stopPropagation());
  btnItemsToggle.addEventListener('keydown', (e) => e.stopPropagation());
}

function ensureMpClient(): MultiplayerClient {
  if (mpClient) return mpClient;
  mpClient = new MultiplayerClient();
  matchCtrl = new DuelMatchController();
  // bind
  mpClient.onMessage((msg: any) => {
    // reduce noise: only log important
    if (msg.type !== 'pong') console.log('[MP recv]', msg.type);
    matchCtrl!.handleServerMessage(msg);
    handleMpMessage(msg);
  });
  // initial connect with user-visible error handling
  mpClient.connect()
    .then(() => {
      lobbyStatus.textContent = 'Connected to duel server.';
      lobbyStatus.style.color = '#16a34a';
      setTimeout(() => { if (lobbyStatus.textContent === 'Connected to duel server.') lobbyStatus.textContent = ''; }, 1500);
    })
    .catch((e) => {
      console.warn('[MP] connect failed', e);
      lobbyStatus.textContent = `Cannot reach duel server at ${(mpClient as any).url || 'ws://localhost:3001'}. Run npm run dev (or npm run dev:server) and retry.`;
      lobbyStatus.style.color = '#dc2626';
    });
  return mpClient;
}

function ensureConnected(client: MultiplayerClient, onReady: () => void) {
  const ws: any = (client as any).ws;
  if (ws && ws.readyState === WebSocket.OPEN) {
    onReady();
    return;
  }
  lobbyStatus.textContent = 'Connecting to duel server...';
  lobbyStatus.style.color = '#6b7280';
  client.connect()
    .then(() => {
      lobbyStatus.textContent = '';
      lobbyStatus.style.color = '#6b7280';
      onReady();
    })
    .catch(() => {
      lobbyStatus.textContent = `Server offline at ${(client as any).url}. Run: npm run dev  (starts client + server)  or  npm run dev:server  then retry.`;
      lobbyStatus.style.color = '#dc2626';
    });
}

function handleMpMessage(msg: any) {
  switch (msg.type) {
    case 'roomJoined':
      roomCodeDisplay.classList.remove('hidden');
      roomCodeValue.textContent = msg.roomCode;
      lobbyStatus.textContent = `Joined as ${msg.playerId}. Waiting...`;
      lobbyStatus.style.color = '#16a34a';
      break;
    case 'opponentJoined':
      lobbyStatus.textContent = `Opponent ${msg.playerName} joined! Starting...`;
      lobbyStatus.style.color = '#16a34a';
      break;
    case 'matchCountdown': {
      // New match announced (first game or rematch) — fresh tree, countdown
      duelLobby.classList.add('hidden');
      menuOverlay.classList.add('hidden');
      startOverlay.classList.add('hidden');
      duelResult.classList.add('hidden');
      {
        const rs = document.getElementById('rematch-status')!;
        rs.textContent = '';
        rs.style.color = '';
        const btn = btnRematch as HTMLButtonElement;
        btn.disabled = false;
        btn.textContent = '↻ REMATCH';
        btn.classList.remove('invite');
      }
      lobbyStatus.textContent = '';
      // (Re)start DuelScene for the fresh match. matchCtrl was already re-initialized
      // on matchCountdown with the new seed, so the new scene will show the identical fresh tree.
      if (!game.scene.isActive('DuelScene')) {
        game.scene.stop('GameScene');
        game.scene.start('DuelScene', { client: mpClient, matchCtrl });
      } else {
        game.scene.stop('DuelScene');
        game.scene.start('DuelScene', { client: mpClient, matchCtrl });
      }
      duelHud.classList.remove('hidden');
      miniLane.classList.remove('hidden');
      powerupSlot.classList.remove('hidden');
      break;
    }
    case 'matchStart': {
      // matchStart carries the same seed as matchCountdown — no need to restart the scene again.
      // Just ensure HUD is visible and the scene knows we're now playing.
      duelLobby.classList.add('hidden');
      menuOverlay.classList.add('hidden');
      startOverlay.classList.add('hidden');
      duelResult.classList.add('hidden');
      duelHud.classList.remove('hidden');
      miniLane.classList.remove('hidden');
      powerupSlot.classList.remove('hidden');
      // If for some reason the scene wasn't started on countdown (race), start it now
      if (!game.scene.isActive('DuelScene')) {
        game.scene.stop('GameScene');
        game.scene.start('DuelScene', { client: mpClient, matchCtrl });
      }
      break;
    }
    case 'opponentDisconnected':
      lobbyStatus.textContent = `Opponent disconnected. Waiting ${msg.graceMs/1000}s...`;
      lobbyStatus.style.color = '#f59e0b';
      break;
    case 'opponentLeft':
      // opponent explicitly left (not disconnect)
      if (!duelResult.classList.contains('hidden')) {
        // was in retry scene — kick remaining after showing message
        document.getElementById('rematch-status')!.textContent = 'Opponent left the duel.';
        lobbyStatus.textContent = 'Opponent left — returning to menu...';
        lobbyStatus.style.color = '#dc2626';
        setTimeout(() => {
          duelResult.classList.add('hidden');
          if (mpClient) {
            mpClient.disconnect(true);
            mpClient = null;
            matchCtrl = null;
          }
          roomCodeDisplay.classList.add('hidden');
          showMenu();
        }, 2500);
      } else if (!duelLobby.classList.contains('hidden')) {
        lobbyStatus.textContent = 'Opponent left. Room closed.';
        lobbyStatus.style.color = '#dc2626';
        roomCodeDisplay.classList.add('hidden');
        // keep lobby open for new create/join
      } else if (msg.shouldExit) {
        // server says we should exit from retry
        duelResult.classList.add('hidden');
        if (mpClient) {
          mpClient.disconnect(true);
          mpClient = null;
          matchCtrl = null;
        }
        showMenu();
        // show a toast
        setTimeout(() => alert('Opponent left the duel.'), 100);
      }
      break;
    case 'error':
      lobbyStatus.textContent = `Error: ${msg.message}`;
      lobbyStatus.style.color = '#dc2626';
      break;
    case 'matchFinished':
      // result will be handled via DuelMatchController onMatchFinished which shows duelResult
      break;
    case 'rematchRequested': {
      const rs = document.getElementById('rematch-status')!;
      if (msg.waitingFor) {
        // this is the requester being told to wait
        rs.textContent = `Waiting for ${msg.waitingForName || 'opponent'} to accept…`;
        rs.style.color = '#f59e0b';
      } else {
        // the other player wants a rematch — show prompt on their screen
        rs.textContent = `${msg.playerName || 'Opponent'} wants a rematch! Tap REMATCH to accept.`;
        rs.style.color = '#ffd23f';
        // pulse the rematch button to invite acceptance
        const btn = btnRematch as HTMLButtonElement;
        btn.classList.add('invite');
        try { navigator.vibrate?.([40, 60, 40]); } catch {}
      }
      break;
    }
    case 'rematchAccepted': {
      // both accepted, new match starting (matchCountdown/matchStart will follow)
      document.getElementById('rematch-status')!.textContent = 'Rematch accepted! Starting…';
      break;
    }
  }
}

btnCreate.addEventListener('click', () => {
  const name = playerNameInput.value.trim() || `Player${Math.floor(Math.random()*999)}`;
  const c = ensureMpClient();
  lobbyStatus.textContent = 'Creating room...';
  lobbyStatus.style.color = '#6b7280';
  ensureConnected(c, () => c.joinRoom(undefined, name));
});

btnJoin.addEventListener('click', () => {
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code || code.length !== 4) { lobbyStatus.textContent = 'Enter 4-char code'; lobbyStatus.style.color = '#dc2626'; return; }
  const name = playerNameInput.value.trim() || `Player${Math.floor(Math.random()*999)}`;
  const c = ensureMpClient();
  lobbyStatus.textContent = `Joining ${code}...`;
  lobbyStatus.style.color = '#6b7280';
  ensureConnected(c, () => c.joinRoom(code, name));
});

btnCopy.addEventListener('click', () => {
  const code = roomCodeValue.textContent || '';
  navigator.clipboard.writeText(code).then(()=> lobbyStatus.textContent='Copied!');
});

btnRematch.addEventListener('click', () => {
  const btn = btnRematch as HTMLButtonElement;
  if (btn.disabled) return;
  if (!mpClient) return;
  mpClient.rematch();
  // local waiting state
  btn.disabled = true;
  btn.textContent = '⏳ WAITING…';
  const rs = document.getElementById('rematch-status')!;
  rs.textContent = 'You want a rematch — waiting for opponent to accept…';
  rs.style.color = '#f59e0b';
});

btnExit.addEventListener('click', () => {
  duelResult.classList.add('hidden');
  if (mpClient) {
    try { mpClient.send({ type: 'leaveRoom' }); } catch {}
    mpClient.disconnect(true);
    mpClient = null;
    matchCtrl = null;
  }
  roomCodeDisplay.classList.add('hidden');
  lobbyStatus.textContent = '';
  showMenu();
});

// Handle duel result rematch ready (new match)
if (mpClient) {
  // will be set later
}

// Expose for debug
(window as any).showMenu = showMenu;
(window as any).mpClient = () => mpClient;
(window as any).matchCtrl = () => matchCtrl;

console.log('Chop Chop — ready');
