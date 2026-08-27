import { WebSocketServer } from 'ws';
import { RoomManager } from './rooms/RoomManager.js';

const PORT = Number(process.env.PORT || 3001);
const wss = new WebSocketServer({ port: PORT });
const rooms = new RoomManager();

console.log(`[server] listening on ws://localhost:${PORT}`);

wss.on('connection', (ws: any) => {
  (ws as any).playerId = null;
  (ws as any).roomCode = null;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      handleMessage(ws, msg);
    } catch (e) {
      console.error('bad msg', e);
    }
  });

  ws.on('close', () => {
    rooms.handleDisconnect(ws);
  });

  ws.on('error', (e) => console.error('ws error', e));
});

function handleMessage(ws: any, msg: any) {
  switch (msg.type) {
    case 'joinRoom':
      rooms.handleJoin(ws, msg.roomCode, msg.playerName, msg.reconnectToken);
      break;
    case 'ready':
      rooms.handleReady(ws);
      break;
    case 'chop':
      rooms.handleChop(ws, msg.side, msg.sequence);
      break;
    case 'usePowerUp':
      rooms.handleUsePowerUp(ws, msg.powerUpType);
      break;
    case 'rematch':
      rooms.handleRematch(ws);
      break;
    case 'requestState':
      rooms.handleRequestState(ws);
      break;
    case 'ping':
      ws.send(JSON.stringify({ type: 'pong', ts: msg.ts }));
      break;
    case 'leaveRoom':
      rooms.handleLeave(ws);
      break;
    default:
      ws.send(JSON.stringify({ type: 'error', message: 'unknown message type' }));
  }
}

// keepalive
setInterval(() => {
  wss.clients.forEach((ws: any) => {
    if (ws.isAlive === false) {
      rooms.handleDisconnect(ws);
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);
