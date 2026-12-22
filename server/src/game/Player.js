const AVATAR_COLORS = [
  '#ff6b6b', '#4ecdc4', '#ffd166', '#6c5ce7',
  '#00b894', '#e17055', '#0984e3', '#fd79a8',
  '#55efc4', '#fab1a0', '#a29bfe', '#feca57',
];

export class Player {
  constructor({ sessionId, socketId, name, avatar = null, isHost = false }) {
    this.sessionId = sessionId;
    this.socketId = socketId;
    this.name = name;
    this.avatar = avatar || Player.createDefaultAvatar(name);
    this.score = 0;
    this.roundScore = 0;
    this.connected = true;
    this.disconnectedAt = null;
    this.hasGuessed = false;
    this.guessTime = null;
    this.isHost = isHost;
    this.joinedAt = Date.now();
  }

  static createDefaultAvatar(seed = '') {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    return {
      color: AVATAR_COLORS[hash % AVATAR_COLORS.length],
      eyes: hash % 5,
      mouth: (hash >> 3) % 5,
    };
  }

  resetForNewRound() {
    this.roundScore = 0;
    this.hasGuessed = false;
    this.guessTime = null;
  }

  resetForNewGame() {
    this.score = 0;
    this.resetForNewRound();
  }

  markDisconnected() {
    this.connected = false;
    this.disconnectedAt = Date.now();
    this.socketId = null;
  }

  markReconnected(socketId) {
    this.connected = true;
    this.disconnectedAt = null;
    this.socketId = socketId;
  }

  toPublicJSON() {
    return {
      id: this.sessionId,
      name: this.name,
      avatar: this.avatar,
      score: this.score,
      roundScore: this.roundScore,
      connected: this.connected,
      hasGuessed: this.hasGuessed,
      isHost: this.isHost,
    };
  }
}
