const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;
const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_ROOM_SETTINGS = {
  maxPlayers: 8,
  rounds: 3,
  drawTime: 80,
  wordCount: 3,
  hints: 2,
  wordMode: 'normal',
};

export const SETTING_BOUNDS = {
  maxPlayers: { min: 2, max: 20 },
  rounds: { min: 2, max: 10 },
  drawTime: { min: 15, max: 240 },
  wordCount: { min: 1, max: 5 },
  hints: { min: 0, max: 5 },
};

export function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function validateRoomSettings(input = {}, base = DEFAULT_ROOM_SETTINGS) {
  const src = input && typeof input === 'object' ? input : {};
  const wordMode =
    src.wordMode === 'hidden' || src.wordMode === 'normal'
      ? src.wordMode
      : base.wordMode;

  return {
    maxPlayers: clampInt(
      src.maxPlayers,
      SETTING_BOUNDS.maxPlayers.min,
      SETTING_BOUNDS.maxPlayers.max,
      base.maxPlayers
    ),
    rounds: clampInt(
      src.rounds,
      SETTING_BOUNDS.rounds.min,
      SETTING_BOUNDS.rounds.max,
      base.rounds
    ),
    drawTime: clampInt(
      src.drawTime,
      SETTING_BOUNDS.drawTime.min,
      SETTING_BOUNDS.drawTime.max,
      base.drawTime
    ),
    wordCount: clampInt(
      src.wordCount,
      SETTING_BOUNDS.wordCount.min,
      SETTING_BOUNDS.wordCount.max,
      base.wordCount
    ),
    hints: clampInt(
      src.hints,
      SETTING_BOUNDS.hints.min,
      SETTING_BOUNDS.hints.max,
      base.hints
    ),
    wordMode,
  };
}

export function sanitizeText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizePlayerName(value) {
  const clean = sanitizeText(value, 20);
  if (!clean) return 'Artist';
  return clean;
}

export function normalizeRoomCode(value) {
  if (typeof value !== 'string') return '';
  return value.toUpperCase().trim();
}

export function isValidRoomCode(code) {
  return ROOM_CODE_REGEX.test(code);
}

export function isValidSessionId(id) {
  return typeof id === 'string' && SESSION_ID_REGEX.test(id);
}

export function normalizeWord(value) {
  if (typeof value !== 'string') return '';
  return value.toLowerCase().trim().replace(/\s+/g, ' ');
}

export function containsSecretWord(message, secretWord) {
  const normMsg = normalizeWord(message);
  const normSecret = normalizeWord(secretWord);
  if (!normMsg || !normSecret) return false;
  if (normMsg === normSecret) return true;
  if (normSecret.length >= 3 && normMsg.includes(normSecret)) return true;
  const escaped = normSecret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(normMsg);
}

export function sanitizeColor(value) {
  if (typeof value === 'string' && HEX_COLOR_REGEX.test(value)) {
    return value.toLowerCase();
  }
  return '#1e1b2e';
}

export function sanitizeBrushSize(value) {
  return clampInt(value, 1, 48, 6);
}

export function sanitizeToolType(value) {
  return value === 'eraser' ? 'eraser' : 'pen';
}

export function sanitizePoint(pt) {
  if (!pt || typeof pt !== 'object') return null;
  const x = Number(pt.x);
  const y = Number(pt.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.max(0, Math.min(1, Number(x.toFixed(4)))),
    y: Math.max(0, Math.min(1, Number(y.toFixed(4)))),
  };
}

export class RateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  allow(socketId, bucket, maxHits, windowMs) {
    const key = `${socketId}:${bucket}`;
    const now = Date.now();
    let entry = this.buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, entry);
    }
    entry.count += 1;
    return entry.count <= maxHits;
  }

  clearSocket(socketId) {
    const prefix = `${socketId}:`;
    for (const key of this.buckets.keys()) {
      if (key.startsWith(prefix)) {
        this.buckets.delete(key);
      }
    }
  }
}
