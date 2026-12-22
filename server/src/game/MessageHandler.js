import crypto from 'node:crypto';
import { Player } from './Player.js';
import {
  isValidRoomCode,
  isValidSessionId,
  normalizeRoomCode,
  sanitizeColor,
  sanitizePlayerName,
  clampInt,
  RateLimiter,
} from '../utils/validate.js';
import { logger } from '../utils/logger.js';

function sanitizeAvatar(input, fallbackName) {
  if (!input || typeof input !== 'object') {
    return Player.createDefaultAvatar(fallbackName);
  }
  return {
    color: sanitizeColor(input.color),
    eyes: clampInt(input.eyes, 0, 4, 0),
    mouth: clampInt(input.mouth, 0, 4, 0),
  };
}

export class MessageHandler {
  constructor(io, roomManager) {
    this.io = io;
    this.roomManager = roomManager;
    this.rateLimiter = new RateLimiter();
  }

  attach(socket) {
    const providedSessionId = socket.handshake?.auth?.sessionId;
    const sessionId = isValidSessionId(providedSessionId)
      ? providedSessionId
      : crypto.randomUUID();

    socket.data.sessionId = sessionId;
    socket.data.roomId = null;

    socket.emit('session_init', { sessionId });

    // Inform client if their session belongs to an active room (reconnection prompt / auto-restore)
    const existingRoom = this.roomManager.findRoomBySession(sessionId);
    if (existingRoom && existingRoom.getPlayer(sessionId)) {
      socket.emit('session_room', { roomId: existingRoom.id });
    }

    logger.info('socket_connected', { socketId: socket.id, sessionId });

    this.registerListeners(socket);

    socket.on('disconnect', (reason) => {
      this.rateLimiter.clearSocket(socket.id);
      this.handleDisconnect(socket, reason);
    });
  }

  registerListeners(socket) {
    socket.on('create_room', (payload, ack) => this.handleCreateRoom(socket, payload, ack));
    socket.on('join_room', (payload, ack) => this.handleJoinRoom(socket, payload, ack));
    socket.on('rejoin_room', (payload, ack) => this.handleRejoinRoom(socket, payload, ack));
    socket.on('leave_room', (ack) => this.handleLeaveRoom(socket, ack));
    socket.on('update_settings', (payload, ack) => this.handleUpdateSettings(socket, payload, ack));
    socket.on('start_game', (ack) => this.handleStartGame(socket, ack));
    socket.on('word_chosen', (payload, ack) => this.handleWordChosen(socket, payload, ack));
    socket.on('play_again', (ack) => this.handlePlayAgain(socket, ack));
  }

  getActiveContext(socket) {
    const sessionId = socket.data.sessionId;
    const roomId = socket.data.roomId;
    if (!roomId) return { room: null, player: null, sessionId };
    const room = this.roomManager.getRoom(roomId);
    if (!room) {
      socket.data.roomId = null;
      return { room: null, player: null, sessionId };
    }
    const player = room.getPlayer(sessionId);
    if (!player) {
      socket.data.roomId = null;
      return { room: null, player: null, sessionId };
    }
    return { room, player, sessionId };
  }

  detachFromPreviousRoom(socket) {
    const sessionId = socket.data.sessionId;
    const prevRoom = this.roomManager.findRoomBySession(sessionId);
    if (!prevRoom) return;
    this.removePlayerImmediately(prevRoom, sessionId, socket);
  }

  handleCreateRoom(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 8, 5000, ack)) return;

    const sessionId = socket.data.sessionId;
    const name = sanitizePlayerName(payload?.playerName);
    const avatar = sanitizeAvatar(payload?.avatar, name);
    const settings = payload?.settings && typeof payload.settings === 'object' ? payload.settings : {};

    // Cleanly leave any prior room tied to this session
    this.detachFromPreviousRoom(socket);

    const hostPlayer = new Player({
      sessionId,
      socketId: socket.id,
      name,
      avatar,
      isHost: true,
    });

    const room = this.roomManager.createRoom(hostPlayer, settings);
    socket.data.roomId = room.id;
    socket.join(room.getSocketRoomName());

    const state = room.toGameStateFor(sessionId);
    socket.emit('game_state', state);
    if (typeof ack === 'function') {
      ack({ ok: true, roomId: room.id, state });
    }
  }

  handleJoinRoom(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 12, 5000, ack)) return;

    const sessionId = socket.data.sessionId;
    const roomId = normalizeRoomCode(payload?.roomId);
    if (!isValidRoomCode(roomId)) {
      return this.emitError(socket, 'INVALID_ROOM_CODE', 'Please enter a valid 6-character room code.', ack);
    }

    const room = this.roomManager.getRoom(roomId);
    if (!room) {
      return this.emitError(socket, 'ROOM_NOT_FOUND', 'Room not found. Check the code and try again.', ack);
    }

    // Reconnecting existing player in this room
    const existing = room.getPlayer(sessionId);
    if (existing) {
      return this.restorePlayerToRoom(socket, room, existing, payload, ack);
    }

    if (room.isFull()) {
      return this.emitError(socket, 'ROOM_FULL', 'This room is full.', ack);
    }

    // Leaving any other room first
    this.detachFromPreviousRoom(socket);

    const name = sanitizePlayerName(payload?.playerName);
    const avatar = sanitizeAvatar(payload?.avatar, name);
    const player = new Player({
      sessionId,
      socketId: socket.id,
      name,
      avatar,
      isHost: false,
    });

    room.addPlayer(player);
    this.roomManager.registerSession(sessionId, room.id);
    socket.data.roomId = room.id;
    socket.join(room.getSocketRoomName());

    const playerPayload = player.toPublicJSON();
    room.broadcast('player_joined', {
      player: playerPayload,
      players: room.getPlayersList(),
      stateVersion: room.stateVersion,
    });

    const state = room.toGameStateFor(sessionId);
    socket.emit('game_state', state);

    // Replay canvas strokes and chat history to late joiners
    if (room.strokes.length > 0) {
      socket.emit('draw_data', {
        type: 'replay',
        strokes: room.strokes,
        stateVersion: room.stateVersion,
      });
    }
    if (room.chatHistory.length > 0) {
      socket.emit('chat_history', {
        messages: room.chatHistory.filter((m) => !m.private),
      });
    }

    logger.info('player_joined', { roomId: room.id, sessionId, name });

    if (typeof ack === 'function') {
      ack({ ok: true, roomId: room.id, state });
    }
  }

  handleRejoinRoom(socket, payload = {}, ack) {
    const sessionId = socket.data.sessionId;
    const requestedId = normalizeRoomCode(payload?.roomId);
    const room = requestedId
      ? this.roomManager.getRoom(requestedId)
      : this.roomManager.findRoomBySession(sessionId);

    if (!room) {
      return this.emitError(socket, 'ROOM_NOT_FOUND', 'Previous room is no longer available.', ack);
    }

    const existing = room.getPlayer(sessionId);
    if (!existing) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Session is not a member of this room.', ack);
    }

    return this.restorePlayerToRoom(socket, room, existing, payload, ack);
  }

  restorePlayerToRoom(socket, room, player, payload, ack) {
    const sessionId = player.sessionId;
    this.roomManager.clearReconnectTimer(sessionId);

    // Update socket reference and disconnect old socket if still lingering
    if (player.socketId && player.socketId !== socket.id) {
      const oldSocket = this.io.sockets.sockets.get(player.socketId);
      if (oldSocket) {
        oldSocket.leave(room.getSocketRoomName());
        oldSocket.leave(room.getGuessedChannelName());
        oldSocket.data.roomId = null;
      }
    }

    // Optionally update name only while in lobby
    if (room.game.phase === 'lobby' && payload?.playerName) {
      player.name = sanitizePlayerName(payload.playerName);
      if (payload?.avatar) {
        player.avatar = sanitizeAvatar(payload.avatar, player.name);
      }
    }

    player.markReconnected(socket.id);
    this.roomManager.registerSession(sessionId, room.id);
    socket.data.roomId = room.id;
    socket.join(room.getSocketRoomName());
    if (player.hasGuessed) {
      socket.join(room.getGuessedChannelName());
    }

    room.bumpVersion();

    room.broadcast('player_reconnected', {
      player: player.toPublicJSON(),
      players: room.getPlayersList(),
      stateVersion: room.stateVersion,
    });

    const state = room.toGameStateFor(sessionId);
    socket.emit('game_state', state);

    // Always restore canvas state on reconnection
    socket.emit('draw_data', {
      type: 'replay',
      strokes: room.strokes,
      stateVersion: room.stateVersion,
    });

    const visibleChat = room.chatHistory.filter(
      (m) => !m.private || player.hasGuessed || room.game.isDrawer(sessionId)
    );
    if (visibleChat.length > 0) {
      socket.emit('chat_history', { messages: visibleChat });
    }

    logger.info('player_reconnected', { roomId: room.id, sessionId, name: player.name });

    if (typeof ack === 'function') {
      ack({ ok: true, roomId: room.id, state, reconnected: true });
    }
  }

  handleUpdateSettings(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 15, 5000, ack)) return;

    const { room, sessionId } = this.getActiveContext(socket);
    if (!room) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
    }
    if (!room.isHost(sessionId)) {
      return this.emitError(socket, 'FORBIDDEN', 'Only the host can change room settings.', ack);
    }
    if (room.game.phase !== 'lobby') {
      return this.emitError(socket, 'GAME_IN_PROGRESS', 'Settings can only be changed in the lobby.', ack);
    }

    const updated = room.updateSettings(payload?.settings || payload);
    room.broadcastGameState();
    logger.info('settings_updated', { roomId: room.id, settings: updated });

    if (typeof ack === 'function') {
      ack({ ok: true, settings: updated, stateVersion: room.stateVersion });
    }
  }

  async handleStartGame(socket, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 6, 5000, ack)) return;

    const { room, sessionId } = this.getActiveContext(socket);
    if (!room) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
    }
    if (!room.isHost(sessionId)) {
      return this.emitError(socket, 'FORBIDDEN', 'Only the host can start the game.', ack);
    }

    const result = await room.game.startGame();
    if (!result.ok) {
      return this.emitError(socket, result.code, result.message, ack);
    }
    if (typeof ack === 'function') ack({ ok: true });
  }

  handleWordChosen(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 10, 5000, ack)) return;

    const { room, sessionId } = this.getActiveContext(socket);
    if (!room) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
    }

    const word = typeof payload === 'string' ? payload : payload?.word;
    const result = room.game.chooseWord(sessionId, word);
    if (!result.ok) {
      return this.emitError(socket, result.code, result.message, ack);
    }
    if (typeof ack === 'function') ack({ ok: true });
  }

  handlePlayAgain(socket, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 6, 5000, ack)) return;

    const { room, sessionId } = this.getActiveContext(socket);
    if (!room) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
    }
    if (!room.isHost(sessionId)) {
      return this.emitError(socket, 'FORBIDDEN', 'Only the host can restart the lobby.', ack);
    }
    if (room.game.phase !== 'game_over') {
      return this.emitError(socket, 'INVALID_PHASE', 'Game is not finished yet.', ack);
    }

    room.game.resetToLobby();
    if (typeof ack === 'function') ack({ ok: true });
  }

  handleLeaveRoom(socket, ack) {
    const { room, sessionId } = this.getActiveContext(socket);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }

    this.removePlayerImmediately(room, sessionId, socket);
    if (typeof ack === 'function') ack({ ok: true });
  }

  handleDisconnect(socket, reason) {
    const sessionId = socket.data.sessionId;
    const roomId = socket.data.roomId;
    logger.info('socket_disconnected', { socketId: socket.id, sessionId, roomId, reason });

    if (!roomId) return;
    const room = this.roomManager.getRoom(roomId);
    if (!room) return;

    const player = room.getPlayer(sessionId);
    if (!player || player.socketId !== socket.id) return;

    player.markDisconnected();
    room.bumpVersion();

    const newHost = room.transferHostIfNeeded();

    room.broadcast('player_disconnected', {
      playerId: sessionId,
      playerName: player.name,
      players: room.getPlayersList(),
      graceSeconds: Math.round(this.roomManager.reconnectGraceMs / 1000),
      stateVersion: room.stateVersion,
    });

    if (newHost) {
      room.broadcast('host_changed', {
        hostId: newHost.sessionId,
        hostName: newHost.name,
        players: room.getPlayersList(),
        stateVersion: room.stateVersion,
      });
      logger.info('host_transferred', { roomId: room.id, newHostId: newHost.sessionId });
    }

    // 60-second grace period before permanently removing the player
    this.roomManager.schedulePlayerRemoval(room.id, sessionId, (expiredRoomId, expiredSessionId) => {
      const targetRoom = this.roomManager.getRoom(expiredRoomId);
      if (!targetRoom) return;
      const targetPlayer = targetRoom.getPlayer(expiredSessionId);
      if (!targetPlayer || targetPlayer.connected) return;
      this.removePlayerImmediately(targetRoom, expiredSessionId, null);
    });
  }

  removePlayerImmediately(room, sessionId, socket = null) {
    this.roomManager.unregisterSession(sessionId);
    const removed = room.removePlayer(sessionId);

    if (socket) {
      socket.leave(room.getSocketRoomName());
      socket.leave(room.getGuessedChannelName());
      socket.data.roomId = null;
    }

    if (!removed) return;

    if (room.isEmpty()) {
      this.roomManager.cleanupEmptyRoom(room.id);
      return;
    }

    const newHost = room.transferHostIfNeeded();

    room.broadcast('player_left', {
      playerId: sessionId,
      playerName: removed.name,
      players: room.getPlayersList(),
      stateVersion: room.stateVersion,
    });

    if (newHost) {
      room.broadcast('host_changed', {
        hostId: newHost.sessionId,
        hostName: newHost.name,
        players: room.getPlayersList(),
        stateVersion: room.stateVersion,
      });
    }

    if (typeof room.game.handlePlayerRemoved === 'function') {
      room.game.handlePlayerRemoved(sessionId);
    }

    logger.info('player_left', { roomId: room.id, sessionId, name: removed.name });
  }

  emitError(socket, code, message, ack) {
    const payload = { code, message };
    socket.emit('error_message', payload);
    if (typeof ack === 'function') {
      ack({ ok: false, error: payload });
    }
  }

  checkRateLimit(socket, bucket, maxHits, windowMs, ack) {
    if (!this.rateLimiter.allow(socket.id, bucket, maxHits, windowMs)) {
      this.emitError(socket, 'RATE_LIMITED', 'Too many requests, slow down.', ack);
      return false;
    }
    return true;
  }
}
