import crypto from 'node:crypto';
import { Room } from './Room.js';
import { logger } from '../utils/logger.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_GRACE_MS = 60_000;

export class RoomManager {
  constructor(io, { reconnectGraceMs = RECONNECT_GRACE_MS, wordBank } = {}) {
    this.io = io;
    this.wordBank = wordBank;
    this.reconnectGraceMs = reconnectGraceMs;
    this.rooms = new Map();
    this.sessionToRoom = new Map();
    this.reconnectTimers = new Map();
  }

  generateRoomCode() {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Could not generate unique room code');
  }

  createRoom(hostPlayer, settings = {}) {
    const id = this.generateRoomCode();
    const room = new Room({
      id,
      hostPlayer,
      settings,
      io: this.io,
      ...(this.wordBank ? { wordBank: this.wordBank } : {}),
    });
    this.rooms.set(id, room);
    this.sessionToRoom.set(hostPlayer.sessionId, id);
    logger.info('room_created', { roomId: id, hostId: hostPlayer.sessionId });
    return room;
  }

  getRoom(roomId) {
    if (!roomId) return null;
    return this.rooms.get(String(roomId).toUpperCase().trim()) || null;
  }

  findRoomBySession(sessionId) {
    const roomId = this.sessionToRoom.get(sessionId);
    if (!roomId) return null;
    return this.rooms.get(roomId) || null;
  }

  registerSession(sessionId, roomId) {
    this.sessionToRoom.set(sessionId, roomId);
  }

  unregisterSession(sessionId) {
    this.clearReconnectTimer(sessionId);
    this.sessionToRoom.delete(sessionId);
  }

  clearReconnectTimer(sessionId) {
    const timer = this.reconnectTimers.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.reconnectTimers.delete(sessionId);
    }
  }

  schedulePlayerRemoval(roomId, sessionId, onExpire) {
    this.clearReconnectTimer(sessionId);
    const timer = setTimeout(() => {
      this.reconnectTimers.delete(sessionId);
      if (typeof onExpire === 'function') {
        onExpire(roomId, sessionId);
      }
    }, this.reconnectGraceMs);
    if (timer.unref) timer.unref();
    this.reconnectTimers.set(sessionId, timer);
  }

  cleanupEmptyRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    if (!room.isEmpty()) return false;

    room.destroy();
    this.rooms.delete(roomId);
    logger.info('room_cleaned_up', { roomId });
    return true;
  }

  getStats() {
    return {
      roomCount: this.rooms.size,
      sessionCount: this.sessionToRoom.size,
    };
  }

  destroyAll() {
    for (const timer of this.reconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.reconnectTimers.clear();
    for (const room of this.rooms.values()) {
      room.destroy();
    }
    this.rooms.clear();
    this.sessionToRoom.clear();
  }
}
