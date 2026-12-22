import crypto from 'node:crypto';
import { isValidSessionId, RateLimiter } from '../utils/validate.js';
import { logger } from '../utils/logger.js';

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
    logger.info('socket_connected', { socketId: socket.id, sessionId });

    this.registerListeners(socket);

    socket.on('disconnect', (reason) => {
      this.rateLimiter.clearSocket(socket.id);
      this.handleDisconnect(socket, reason);
    });
  }

  registerListeners(_socket) {
    // Event handlers wired incrementally in Steps 4–8
  }

  handleDisconnect(socket, reason) {
    logger.info('socket_disconnected', {
      socketId: socket.id,
      sessionId: socket.data.sessionId,
      reason,
    });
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
