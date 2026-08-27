import { DuelRoom } from './DuelRoom.js';

function genCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export class RoomManager {
  private rooms = new Map<string, DuelRoom>();
  private playerToRoom = new Map<string, string>(); // playerId -> roomCode

  handleJoin(ws: any, roomCode: string | undefined, playerName: string, reconnectToken?: string) {
    // Reconnect only when joining a specific room (code provided) and token matches a disconnected player in that room.
    // Do NOT try reconnect when creating a new room (roomCode undefined) — that would prevent two tabs in same browser from getting distinct identities.
    if (reconnectToken && roomCode) {
      const code = roomCode.toUpperCase();
      const room = this.rooms.get(code);
      if (room) {
        const p = room.tryReconnect(ws, reconnectToken);
        if (p) {
          this.playerToRoom.set(p.id, room.roomCode);
          return;
        }
      }
      // if token didn't match that room, fall through to normal join as new player
    } else if (reconnectToken && !roomCode) {
      // Creating new room — ignore stale token even if it matches an existing room, to allow same-browser second tab to create separate game.
      // Optionally try to reconnect to any room where player was previously in? But that would be confusing for "create".
      // So we intentionally skip reconnect for create.
    }

    if (!roomCode) {
      // create
      let code = genCode();
      while (this.rooms.has(code)) code = genCode();
      const room = new DuelRoom(code);
      this.rooms.set(code, room);
      const player = room.addPlayer(ws, playerName || 'Player');
      this.playerToRoom.set(player.id, code);
      // auto cleanup when empty?
      room.onEmpty = () => this.rooms.delete(code);
      return;
    } else {
      const code = roomCode.toUpperCase();
      let room = this.rooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room not found' }));
        return;
      }
      if (room.isFull()) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room full' }));
        return;
      }
      const player = room.addPlayer(ws, playerName || 'Player');
      this.playerToRoom.set(player.id, code);
    }
  }

  handleReady(ws: any) {
    const room = this.getRoomForWs(ws);
    if (room) room.handleReady(ws);
  }

  handleChop(ws: any, side: 'left' | 'right', sequence: number) {
    const room = this.getRoomForWs(ws);
    if (room) room.handleChop(ws, side, sequence);
  }

  handleUsePowerUp(ws: any, type: string) {
    const room = this.getRoomForWs(ws);
    if (room) room.handleUsePowerUp(ws, type as any);
  }

  handleRematch(ws: any) {
    const room = this.getRoomForWs(ws);
    if (room) room.handleRematch(ws);
  }

  handleRequestState(ws: any) {
    const room = this.getRoomForWs(ws);
    if (room) room.handleRequestState(ws);
  }

  handleLeave(ws: any) {
    const room = this.getRoomForWs(ws);
    if (room) room.removePlayer(ws);
  }

  handleDisconnect(ws: any) {
    const room = this.getRoomForWs(ws);
    if (room) room.handleDisconnect(ws);
    // don't delete playerToRoom mapping immediately for reconnect grace
  }

  private getRoomForWs(ws: any): DuelRoom | null {
    const code = ws.roomCode as string | null;
    if (code && this.rooms.has(code)) return this.rooms.get(code)!;
    // fallback search
    for (const r of this.rooms.values()) {
      if (r.hasWs(ws)) return r;
    }
    return null;
  }
}
