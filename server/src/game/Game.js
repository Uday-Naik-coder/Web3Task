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
