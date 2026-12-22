import { logger } from '../utils/logger.js';

export class Game {
  constructor(room, wordBank) {
    this.room = room;
    this.wordBank = wordBank;
    this.phase = 'lobby'; // lobby | choosing_word | drawing | round_end | game_over
    this.round = 0;
    this.totalRounds = room.settings.rounds;
    this.turnOrder = [];
    this.turnIndex = -1;
    this.drawerSessionId = null;
    this.wordOptions = [];
    this.secretWord = null;
    this.revealedIndices = new Set();
    this.usedWords = new Set();
    this.phaseStartedAt = null;
    this.phaseEndsAt = null;
    this.startedAt = null;
    this.endedAt = null;
    this.phaseTimer = null;
    this.hintTimers = [];
    this.phaseId = 0;
    this.roundTransitioning = false;
    this.guessOrder = [];
    this.lastRoundSummary = null;
    this.finalResults = null;
    this.wordSelectionSeconds = 15;
    this.roundEndSeconds = 5;
  }

  clearTimers() {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    for (const t of this.hintTimers) {
      clearTimeout(t);
    }
    this.hintTimers = [];
  }

  destroy() {
    this.clearTimers();
    this.phaseId += 1;
  }

  isActive() {
    return this.phase === 'choosing_word' || this.phase === 'drawing' || this.phase === 'round_end';
  }

  isDrawer(sessionId) {
    return Boolean(sessionId && this.drawerSessionId === sessionId);
  }

  async startGame() {
    if (this.isActive() || this.roundTransitioning) {
      return { ok: false, code: 'GAME_ALREADY_STARTED', message: 'A game is already in progress.' };
    }
    const connected = this.room.getConnectedPlayers();
    if (connected.length < 2) {
      return { ok: false, code: 'NOT_ENOUGH_PLAYERS', message: 'Need at least 2 players to start.' };
    }

    this.clearTimers();
    this.phaseId += 1;
    this.round = 1;
    this.totalRounds = this.room.settings.rounds;
    this.turnOrder = connected.map((p) => p.sessionId);
    this.turnIndex = -1;
    this.usedWords.clear();
    this.lastRoundSummary = null;
    this.finalResults = null;
    this.startedAt = new Date();
    this.endedAt = null;
    this.roundTransitioning = false;

    for (const player of this.room.players.values()) {
      player.resetForNewGame();
    }

    this.room.clearStrokes();
    this.room.chatHistory = [];
    this.room.bumpVersion();

    logger.info('game_started', {
      roomId: this.room.id,
      players: this.turnOrder.length,
      rounds: this.totalRounds,
    });

    await this.beginNextTurn();
    return { ok: true };
  }

  async beginNextTurn() {
    this.clearTimers();
    const myPhaseId = ++this.phaseId;
    this.roundTransitioning = false;

    // Reset per-round state
    this.room.clearStrokes();
    this.secretWord = null;
    this.wordOptions = [];
    this.revealedIndices.clear();
    this.guessOrder = [];

    for (const player of this.room.players.values()) {
      player.resetForNewRound();
      if (player.socketId) {
        const sock = this.room.io.sockets.sockets.get(player.socketId);
        if (sock) sock.leave(this.room.getGuessedChannelName());
      }
    }

    // Find next connected drawer
    let nextDrawerId = null;
    while (true) {
      this.turnIndex += 1;
      if (this.turnIndex >= this.turnOrder.length) {
        // Advance to next round
        this.round += 1;
        if (this.round > this.totalRounds) {
          await this.finishGame();
          return;
        }
        const connected = this.room.getConnectedPlayers();
        if (connected.length < 2) {
          await this.finishGame('insufficient_players');
          return;
        }
        this.turnOrder = connected.map((p) => p.sessionId);
        this.turnIndex = 0;
      }

      const candidateId = this.turnOrder[this.turnIndex];
      const candidate = this.room.getPlayer(candidateId);
      if (candidate && candidate.connected) {
        nextDrawerId = candidateId;
        break;
      }
    }

    if (this.phaseId !== myPhaseId) return;

    this.drawerSessionId = nextDrawerId;
    this.phase = 'choosing_word';
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = this.phaseStartedAt + this.wordSelectionSeconds * 1000;

    const options = await this.wordBank.getRandomWords(
      this.room.settings.wordCount,
      this.usedWords
    );
    if (this.phaseId !== myPhaseId) return;

    this.wordOptions = options;
    this.room.bumpVersion();

    const drawer = this.room.getPlayer(this.drawerSessionId);
    // Broadcast round_start WITHOUT word options to everyone
    this.room.broadcast('round_start', {
      round: this.round,
      totalRounds: this.totalRounds,
      turnIndex: this.turnIndex,
      turnsInRound: this.turnOrder.length,
      drawerId: this.drawerSessionId,
      drawerName: drawer?.name || 'Player',
      phase: this.phase,
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      players: this.room.getPlayersList(),
      stateVersion: this.room.stateVersion,
    });

    // Unicast word options strictly to the drawer
    this.room.emitToPlayer(this.drawerSessionId, 'word_options', {
      options: this.wordOptions,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      stateVersion: this.room.stateVersion,
    });

    this.room.broadcastGameState();

    // Auto-select first word if drawer doesn't pick in time
    this.phaseTimer = setTimeout(() => {
      if (this.phaseId !== myPhaseId || this.phase !== 'choosing_word') return;
      const autoWord = this.wordOptions[Math.floor(Math.random() * this.wordOptions.length)];
      if (autoWord) {
        this.chooseWord(this.drawerSessionId, autoWord);
      }
    }, this.wordSelectionSeconds * 1000);
    if (this.phaseTimer.unref) this.phaseTimer.unref();

    logger.info('turn_started', {
      roomId: this.room.id,
      round: this.round,
      drawerId: this.drawerSessionId,
    });
  }

  chooseWord(sessionId, chosenWord) {
    if (this.phase !== 'choosing_word') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Not choosing a word right now.' };
    }
    if (!this.isDrawer(sessionId)) {
      return { ok: false, code: 'FORBIDDEN', message: 'Only the drawer can choose a word.' };
    }
    if (typeof chosenWord !== 'string' || !this.wordOptions.includes(chosenWord)) {
      return { ok: false, code: 'INVALID_WORD', message: 'Invalid word selection.' };
    }

    this.clearTimers();
    const myPhaseId = ++this.phaseId;

    this.secretWord = chosenWord;
    this.usedWords.add(chosenWord);
    this.wordOptions = [];
    this.revealedIndices.clear();
    this.phase = 'drawing';
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = this.phaseStartedAt + this.room.settings.drawTime * 1000;
    this.room.bumpVersion();

    // Send secret word ONLY to drawer
    this.room.emitToPlayer(this.drawerSessionId, 'word_chosen', {
      drawerId: this.drawerSessionId,
      word: this.secretWord,
      maskedWord: this.secretWord,
      wordLengths: this.getWordLengths(),
      wordHidden: false,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      stateVersion: this.room.stateVersion,
    });

    // Send masked info (NO secret word) to all other connected players
    for (const player of this.room.players.values()) {
      if (player.sessionId === this.drawerSessionId || !player.connected || !player.socketId) {
        continue;
      }
      this.room.emitToPlayer(player.sessionId, 'word_chosen', {
        drawerId: this.drawerSessionId,
        maskedWord: this.getMaskedWord(player.sessionId),
        wordLengths: this.getWordLengths(),
        wordHidden: this.room.settings.wordMode === 'hidden',
        phaseEndsAt: this.phaseEndsAt,
        serverNow: Date.now(),
        stateVersion: this.room.stateVersion,
      });
    }

    this.room.broadcastGameState();

    // Schedule hints (implemented in Step 6)
    if (typeof this.scheduleHints === 'function') {
      this.scheduleHints(myPhaseId);
    }

    // Authoritative draw countdown timer
    this.phaseTimer = setTimeout(() => {
      if (this.phaseId !== myPhaseId || this.phase !== 'drawing') return;
      this.endRound('time_up');
    }, this.room.settings.drawTime * 1000);
    if (this.phaseTimer.unref) this.phaseTimer.unref();

    logger.info('word_chosen', {
      roomId: this.room.id,
      round: this.round,
      drawerId: this.drawerSessionId,
      drawTime: this.room.settings.drawTime,
    });

    return { ok: true };
  }

  endRound(_reason = 'time_up') {
    this.clearTimers();
  }

  async finishGame(_reason = 'completed') {
    this.clearTimers();
    this.phase = 'game_over';
    this.room.bumpVersion();
    this.room.broadcastGameState();
  }

  resetToLobby() {
    this.clearTimers();
    this.phaseId += 1;
    this.phase = 'lobby';
    this.round = 0;
    this.turnOrder = [];
    this.turnIndex = -1;
    this.drawerSessionId = null;
    this.wordOptions = [];
    this.secretWord = null;
    this.revealedIndices.clear();
    this.phaseStartedAt = null;
    this.phaseEndsAt = null;
    this.lastRoundSummary = null;
    this.finalResults = null;
    this.roundTransitioning = false;
    this.guessOrder = [];

    for (const player of this.room.players.values()) {
      player.resetForNewGame();
    }

    this.room.clearStrokes();
    this.room.chatHistory = [];
    this.room.bumpVersion();
    this.room.broadcastGameState();
    return { ok: true };
  }

  getMaskedWord(forSessionId = null) {
    if (!this.secretWord) return '';
    if (this.phase === 'round_end' || this.phase === 'game_over') {
      return this.secretWord;
    }
    if (forSessionId) {
      const player = this.room.getPlayer(forSessionId);
      if (this.isDrawer(forSessionId) || player?.hasGuessed) {
        return this.secretWord;
      }
    }
    // Hidden mode: hide word completely from non-drawers until at least one hint reveals
    if (this.room.settings.wordMode === 'hidden' && this.revealedIndices.size === 0) {
      return '';
    }
    return this.secretWord
      .split('')
      .map((ch, idx) => {
        if (ch === ' ') return '  ';
        if (ch === '-') return '-';
        return this.revealedIndices.has(idx) ? ch : '_';
      })
      .join(' ');
  }

  getWordLengths() {
    if (!this.secretWord) return [];
    if (this.room.settings.wordMode === 'hidden' && this.revealedIndices.size === 0) {
      return [];
    }
    return this.secretWord.split(' ').map((part) => part.replace(/-/g, '').length);
  }

  toPublicSnapshot(forSessionId = null) {
    const isHidden =
      this.room.settings.wordMode === 'hidden' &&
      this.revealedIndices.size === 0 &&
      !this.isDrawer(forSessionId) &&
      !this.room.getPlayer(forSessionId)?.hasGuessed &&
      this.phase === 'drawing';

    return {
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      turnIndex: this.turnIndex,
      turnsInRound: this.turnOrder.length,
      drawerId: this.drawerSessionId,
      drawerName: this.room.getPlayer(this.drawerSessionId)?.name || null,
      maskedWord: this.getMaskedWord(forSessionId),
      wordLengths: this.getWordLengths(),
      wordHidden: isHidden,
      revealedCount: this.revealedIndices.size,
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      wordOptions:
        this.phase === 'choosing_word' && this.isDrawer(forSessionId)
          ? this.wordOptions
          : null,
      lastRoundSummary: this.phase === 'round_end' ? this.lastRoundSummary : null,
      finalResults: this.phase === 'game_over' ? this.finalResults : null,
    };
  }
}
