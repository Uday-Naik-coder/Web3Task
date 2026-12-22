import crypto from 'node:crypto';
import { Player } from './Player.js';
import {
  containsSecretWord,
  isValidRoomCode,
  isValidSessionId,
  normalizeRoomCode,
  normalizeWord,
  sanitizeBrushSize,
  sanitizeColor,
  sanitizePlayerName,
  sanitizePoint,
  sanitizeText,
  sanitizeToolType,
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
    socket.on('draw_start', (payload, ack) => this.handleDrawStart(socket, payload, ack));
    socket.on('draw_move', (payload) => this.handleDrawMove(socket, payload));
    socket.on('draw_end', (payload) => this.handleDrawEnd(socket, payload));
    socket.on('canvas_clear', (ack) => this.handleCanvasClear(socket, ack));
    socket.on('draw_undo', (ack) => this.handleDrawUndo(socket, ack));
    socket.on('guess', (payload, ack) => this.handleGuess(socket, payload, ack));
    socket.on('chat', (payload, ack) => this.handleChat(socket, payload, ack));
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

  verifyDrawer(socket, ack, silent = false) {
    const { room, sessionId } = this.getActiveContext(socket);
    if (!room) {
      if (!silent) this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
      return null;
    }
    if (room.game.phase !== 'drawing') {
      if (!silent) this.emitError(socket, 'INVALID_PHASE', 'Drawing is only allowed during the drawing phase.', ack);
      return null;
    }
    if (!room.game.isDrawer(sessionId)) {
      if (!silent) this.emitError(socket, 'FORBIDDEN', 'Only the current drawer can draw.', ack);
      return null;
    }
    return { room, sessionId };
  }

  handleDrawStart(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'draw_ctrl', 40, 1000, ack)) return;
    const ctx = this.verifyDrawer(socket, ack);
    if (!ctx) return;

    const { room, sessionId } = ctx;
    const rawId = typeof payload?.strokeId === 'string' ? payload.strokeId.trim().slice(0, 64) : '';
    const strokeId = rawId || crypto.randomUUID();
    const startPoint = sanitizePoint(payload?.point || (Array.isArray(payload?.points) ? payload.points[0] : null));
    if (!startPoint) {
      return this.emitError(socket, 'INVALID_PAYLOAD', 'Invalid stroke start coordinates.', ack);
    }

    const stroke = {
      strokeId,
      playerId: sessionId,
      color: sanitizeColor(payload?.color),
      brushSize: sanitizeBrushSize(payload?.brushSize),
      toolType: sanitizeToolType(payload?.toolType),
      points: [startPoint],
      completed: false,
    };

    room.addStroke(stroke);
    socket.to(room.getSocketRoomName()).emit('draw_start', stroke);
    if (typeof ack === 'function') ack({ ok: true, strokeId });
  }

  handleDrawMove(socket, payload = {}) {
    if (!this.rateLimiter.allow(socket.id, 'draw_move', 160, 1000)) return;
    const ctx = this.verifyDrawer(socket, null, true);
    if (!ctx) return;

    const { room } = ctx;
    const strokeId = typeof payload?.strokeId === 'string' ? payload.strokeId.trim().slice(0, 64) : '';
    if (!strokeId) return;

    const stroke = room.getStroke(strokeId);
    if (!stroke || stroke.completed || stroke.playerId !== ctx.sessionId) return;

    const rawPoints = Array.isArray(payload?.points)
      ? payload.points.slice(0, 80)
      : payload?.point
        ? [payload.point]
        : [];

    const validPoints = [];
    for (const raw of rawPoints) {
      if (stroke.points.length + validPoints.length >= 2000) break;
      const pt = sanitizePoint(raw);
      if (pt) validPoints.push(pt);
    }
    if (validPoints.length === 0) return;

    stroke.points.push(...validPoints);
    socket.to(room.getSocketRoomName()).emit('draw_move', {
      strokeId,
      points: validPoints,
    });
  }

  handleDrawEnd(socket, payload = {}) {
    if (!this.rateLimiter.allow(socket.id, 'draw_ctrl', 60, 1000)) return;
    const ctx = this.verifyDrawer(socket, null, true);
    if (!ctx) return;

    const { room } = ctx;
    const strokeId = typeof payload?.strokeId === 'string' ? payload.strokeId.trim().slice(0, 64) : '';
    if (!strokeId) return;

    const stroke = room.getStroke(strokeId);
    if (!stroke || stroke.playerId !== ctx.sessionId) return;

    // Flush any trailing points attached to draw_end
    if (Array.isArray(payload?.points) && payload.points.length > 0) {
      const trailing = [];
      for (const raw of payload.points.slice(0, 80)) {
        if (stroke.points.length + trailing.length >= 2000) break;
        const pt = sanitizePoint(raw);
        if (pt) trailing.push(pt);
      }
      if (trailing.length > 0) {
        stroke.points.push(...trailing);
        socket.to(room.getSocketRoomName()).emit('draw_move', {
          strokeId,
          points: trailing,
        });
      }
    }

    stroke.completed = true;
    room.bumpVersion();
    socket.to(room.getSocketRoomName()).emit('draw_end', {
      strokeId,
      completed: true,
    });
  }

  handleCanvasClear(socket, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 15, 5000, ack)) return;
    const ctx = this.verifyDrawer(socket, ack);
    if (!ctx) return;

    const { room } = ctx;
    room.clearStrokes();
    room.broadcast('canvas_clear', { stateVersion: room.stateVersion });
    room.broadcast('draw_data', {
      type: 'sync',
      strokes: [],
      stateVersion: room.stateVersion,
    });
    if (typeof ack === 'function') ack({ ok: true });
  }

  handleDrawUndo(socket, ack) {
    if (!this.checkRateLimit(socket, 'room_admin', 20, 5000, ack)) return;
    const ctx = this.verifyDrawer(socket, ack);
    if (!ctx) return;

    const { room } = ctx;
    const removed = room.undoLastCompletedStroke();
    const payload = {
      removedStrokeId: removed?.strokeId || null,
      strokes: room.strokes,
      stateVersion: room.stateVersion,
    };
    room.broadcast('draw_undo', payload);
    room.broadcast('draw_data', {
      type: 'sync',
      strokes: room.strokes,
      stateVersion: room.stateVersion,
    });
    if (typeof ack === 'function') ack({ ok: true, removedStrokeId: payload.removedStrokeId });
  }

  isCloseGuess(guessNorm, secretNorm) {
    if (!guessNorm || !secretNorm || secretNorm.length < 4) return false;
    if (Math.abs(guessNorm.length - secretNorm.length) > 1) return false;
    const m = guessNorm.length;
    const n = secretNorm.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = guessNorm[i - 1] === secretNorm[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n] === 1;
  }

  handleGuess(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'chat_guess', 10, 3000, ack)) return;

    const { room, player, sessionId } = this.getActiveContext(socket);
    if (!room || !player) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
    }

    const rawText = typeof payload === 'string' ? payload : payload?.guess ?? payload?.text ?? '';
    const text = sanitizeText(rawText, 120);
    if (!text) {
      return this.emitError(socket, 'EMPTY_MESSAGE', 'Enter a guess.', ack);
    }

    return this.processGuess(socket, room, player, sessionId, text, ack);
  }

  processGuess(socket, room, player, sessionId, text, ack) {
    // Outside active drawing, route as regular chat
    if (room.game.phase !== 'drawing' || !room.game.secretWord) {
      return this.deliverPublicChat(room, player, text, ack);
    }

    if (room.game.isDrawer(sessionId)) {
      socket.emit('guess_result', {
        correct: false,
        blocked: true,
        message: 'You cannot guess while drawing.',
      });
      if (typeof ack === 'function') ack({ ok: false, blocked: true });
      return;
    }

    if (player.hasGuessed) {
      return this.deliverPrivateGuessedChat(room, player, text, ack);
    }

    const guessNorm = normalizeWord(text);
    const secretNorm = normalizeWord(room.game.secretWord);

    if (guessNorm === secretNorm) {
      const awarded = room.game.awardCorrectGuess(player);
      if (!awarded) {
        if (typeof ack === 'function') ack({ ok: false });
        return;
      }

      socket.join(room.getGuessedChannelName());

      // Private confirmation to the guesser (reveals confirmed word)
      socket.emit('guess_result', {
        correct: true,
        self: true,
        playerId: sessionId,
        playerName: player.name,
        order: awarded.order,
        points: awarded.guesserPoints,
        drawerPoints: awarded.drawerPoints,
        word: room.game.secretWord,
        players: room.getPlayersList(),
        stateVersion: room.stateVersion,
      });

      // Notify everyone else WITHOUT revealing the secret word
      socket.to(room.getSocketRoomName()).emit('guess_result', {
        correct: true,
        self: false,
        playerId: sessionId,
        playerName: player.name,
        order: awarded.order,
        points: awarded.guesserPoints,
        drawerPoints: awarded.drawerPoints,
        players: room.getPlayersList(),
        stateVersion: room.stateVersion,
      });

      const sysMsg = {
        id: crypto.randomUUID(),
        type: 'correct',
        playerId: sessionId,
        playerName: player.name,
        text: `${player.name} guessed the word! (+${awarded.guesserPoints})`,
        timestamp: Date.now(),
        private: false,
      };
      room.addChatMessage(sysMsg);
      room.broadcast('chat_message', sysMsg);

      logger.info('correct_guess', {
        roomId: room.id,
        sessionId,
        order: awarded.order,
        points: awarded.guesserPoints,
      });

      if (awarded.allGuessed) {
        room.game.endRound('all_guessed');
      } else {
        room.broadcastGameState();
      }

      if (typeof ack === 'function') {
        ack({ ok: true, correct: true, points: awarded.guesserPoints });
      }
      return;
    }

    // Wrong guess — check if close (1 edit away) and avoid leaking secret word
    if (containsSecretWord(text, room.game.secretWord)) {
      socket.emit('guess_result', {
        correct: false,
        close: true,
        message: 'Very close! Try typing just the word.',
      });
      if (typeof ack === 'function') ack({ ok: true, correct: false, close: true });
      return;
    }

    const close = this.isCloseGuess(guessNorm, secretNorm);
    const chatMsg = this.createUserChatMessage(player, text, false);
    room.addChatMessage(chatMsg);
    room.broadcast('chat_message', chatMsg);

    socket.emit('guess_result', {
      correct: false,
      close,
      message: close ? `"${text}" is close!` : null,
    });

    if (typeof ack === 'function') {
      ack({ ok: true, correct: false, close });
    }
  }

  handleChat(socket, payload = {}, ack) {
    if (!this.checkRateLimit(socket, 'chat_guess', 10, 3000, ack)) return;

    const { room, player, sessionId } = this.getActiveContext(socket);
    if (!room || !player) {
      return this.emitError(socket, 'NOT_IN_ROOM', 'Join a room first.', ack);
    }

    const rawText = typeof payload === 'string' ? payload : payload?.text ?? payload?.message ?? '';
    const text = sanitizeText(rawText, 160);
    if (!text) {
      return this.emitError(socket, 'EMPTY_MESSAGE', 'Message cannot be empty.', ack);
    }

    if (room.game.phase === 'drawing' && room.game.secretWord) {
      // Block drawer from accidentally leaking the secret word
      if (room.game.isDrawer(sessionId)) {
        if (containsSecretWord(text, room.game.secretWord)) {
          socket.emit('chat_message', {
            id: crypto.randomUUID(),
            type: 'system',
            text: 'Your message was blocked because it contains the secret word.',
            timestamp: Date.now(),
            private: true,
          });
          if (typeof ack === 'function') ack({ ok: false, blocked: true });
          return;
        }
        // Drawer chats stay in the private guessed channel so they don't give hints to unguessed players
        return this.deliverPrivateGuessedChat(room, player, text, ack);
      }

      // Players who already guessed chat privately among themselves + drawer
      if (player.hasGuessed) {
        return this.deliverPrivateGuessedChat(room, player, text, ack);
      }

      // Route unguessed players' messages through guess checker (exact match awards points!)
      return this.processGuess(socket, room, player, sessionId, text, ack);
    }

    return this.deliverPublicChat(room, player, text, ack);
  }

  createUserChatMessage(player, text, isPrivate = false) {
    return {
      id: crypto.randomUUID(),
      type: isPrivate ? 'guessed_chat' : 'chat',
      playerId: player.sessionId,
      playerName: player.name,
      avatar: player.avatar,
      text,
      timestamp: Date.now(),
      private: isPrivate,
    };
  }

  deliverPublicChat(room, player, text, ack) {
    const msg = this.createUserChatMessage(player, text, false);
    room.addChatMessage(msg);
    room.broadcast('chat_message', msg);
    if (typeof ack === 'function') ack({ ok: true });
  }

  deliverPrivateGuessedChat(room, player, text, ack) {
    const msg = this.createUserChatMessage(player, text, true);
    room.addChatMessage(msg);

    const recipients = new Set();
    for (const p of room.players.values()) {
      if (!p.connected || !p.socketId) continue;
      if (p.hasGuessed || room.game.isDrawer(p.sessionId)) {
        recipients.add(p.socketId);
      }
    }
    for (const socketId of recipients) {
      this.io.to(socketId).emit('chat_message', msg);
    }
    if (typeof ack === 'function') ack({ ok: true, private: true });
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
