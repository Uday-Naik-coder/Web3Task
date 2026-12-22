import { Game } from './Game.js';
import { validateRoomSettings, DEFAULT_ROOM_SETTINGS } from '../utils/validate.js';
import { wordBankService } from '../words/wordBank.js';

const MAX_STROKES = 1500;
const MAX_CHAT_HISTORY = 120;

export class Room {
  constructor({ id, hostPlayer, settings = {}, io, wordBank = wordBankService }) {
    this.id = id;
    this.io = io;
    this.hostSessionId = hostPlayer.sessionId;
    this.settings = validateRoomSettings(settings, DEFAULT_ROOM_SETTINGS);
    this.players = new Map();
    this.players.set(hostPlayer.sessionId, hostPlayer);
    this.stateVersion = 1;
    this.strokes = [];
    this.chatHistory = [];
    this.createdAt = Date.now();
    this.game = new Game(this, wordBank);
  }

  getSocketRoomName() {
    return `room:${this.id}`;
  }

  getGuessedChannelName() {
    return `room:${this.id}:guessed`;
  }

  bumpVersion() {
    this.stateVersion += 1;
    return this.stateVersion;
  }

  addPlayer(player) {
    this.players.set(player.sessionId, player);
    this.bumpVersion();
  }

  getPlayer(sessionId) {
    return this.players.get(sessionId) || null;
  }

  removePlayer(sessionId) {
    const removed = this.players.get(sessionId);
    if (!removed) return null;
    this.players.delete(sessionId);
    this.bumpVersion();
    return removed;
  }

  getPlayersList() {
    return Array.from(this.players.values()).map((p) => p.toPublicJSON());
  }

  getConnectedPlayers() {
    return Array.from(this.players.values()).filter((p) => p.connected);
  }

  getLeaderboard() {
    return this.getPlayersList().sort((a, b) => b.score - a.score);
  }

  isEmpty() {
    return this.players.size === 0;
  }

  hasConnectedPlayers() {
    return this.getConnectedPlayers().length > 0;
  }

  isFull() {
    return this.players.size >= this.settings.maxPlayers;
  }

  isHost(sessionId) {
    return Boolean(sessionId && this.hostSessionId === sessionId);
  }

  updateSettings(newSettings) {
    const validated = validateRoomSettings(newSettings, this.settings);
    if (validated.maxPlayers < this.players.size) {
      validated.maxPlayers = Math.min(20, this.players.size);
    }
    this.settings = validated;
    this.game.totalRounds = validated.rounds;
    this.bumpVersion();
    return this.settings;
  }

  transferHostIfNeeded() {
    const currentHost = this.players.get(this.hostSessionId);
    if (currentHost && currentHost.connected) return null;

    const nextHost = this.getConnectedPlayers()[0] || null;
    if (!nextHost || nextHost.sessionId === this.hostSessionId) return null;

    if (currentHost) currentHost.isHost = false;
    nextHost.isHost = true;
    this.hostSessionId = nextHost.sessionId;
    this.bumpVersion();
    return nextHost;
  }

  addStroke(stroke) {
    if (this.strokes.length >= MAX_STROKES) {
      this.strokes.shift();
    }
    this.strokes.push(stroke);
  }

  getStroke(strokeId) {
    return this.strokes.find((s) => s.strokeId === strokeId) || null;
  }

  undoLastCompletedStroke() {
    for (let i = this.strokes.length - 1; i >= 0; i--) {
      if (this.strokes[i].completed) {
        const [removed] = this.strokes.splice(i, 1);
        this.bumpVersion();
        return removed;
      }
    }
    return null;
  }

  clearStrokes() {
    this.strokes = [];
    this.bumpVersion();
  }

  addChatMessage(msg) {
    this.chatHistory.push(msg);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.shift();
    }
  }

  broadcast(event, payload) {
    this.io.to(this.getSocketRoomName()).emit(event, payload);
  }

  emitToPlayer(sessionId, event, payload) {
    const player = this.players.get(sessionId);
    if (player?.connected && player.socketId) {
      this.io.to(player.socketId).emit(event, payload);
    }
  }

  broadcastGameState() {
    for (const player of this.players.values()) {
      if (player.connected && player.socketId) {
        this.io.to(player.socketId).emit('game_state', this.toGameStateFor(player.sessionId));
      }
    }
  }

  toGameStateFor(sessionId) {
    return {
      roomId: this.id,
      stateVersion: this.stateVersion,
      hostId: this.hostSessionId,
      settings: this.settings,
      players: this.getPlayersList(),
      game: this.game.toPublicSnapshot(sessionId),
      strokeCount: this.strokes.length,
    };
  }

  destroy() {
    this.game.destroy();
    this.strokes = [];
    this.chatHistory = [];
    this.players.clear();
  }
}
