import mongoose from 'mongoose';

const wordSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 2,
      maxlength: 32,
    },
    category: {
      type: String,
      default: 'general',
      trim: true,
      lowercase: true,
    },
    difficulty: {
      type: Number,
      default: 1,
      min: 1,
      max: 3,
    },
  },
  { timestamps: true }
);

export const Word = mongoose.models.Word || mongoose.model('Word', wordSchema);
