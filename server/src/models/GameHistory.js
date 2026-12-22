import mongoose from 'mongoose';

const playerResultSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 24 },
    score: { type: Number, required: true, default: 0 },
    rank: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const gameHistorySchema = new mongoose.Schema(
  {
    roomId: { type: String, required: true, uppercase: true, trim: true, index: true },
    settings: {
      maxPlayers: Number,
      rounds: Number,
      drawTime: Number,
      wordCount: Number,
      hints: Number,
      wordMode: { type: String, enum: ['normal', 'hidden'], default: 'normal' },
    },
    players: { type: [playerResultSchema], default: [] },
    winnerName: { type: String, default: '' },
    roundsPlayed: { type: Number, default: 0 },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

export const GameHistory =
  mongoose.models.GameHistory || mongoose.model('GameHistory', gameHistorySchema);
