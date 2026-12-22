import { Word } from '../models/Word.js';
import { isDbConnected } from '../utils/db.js';
import { logger } from '../utils/logger.js';
import { loadLocalWords } from './seed.js';

const localFallback = loadLocalWords().map((w) => w.text);

export class WordBankService {
  constructor() {
    this.fallbackWords = localFallback;
  }

  async getRandomWords(count = 3, excludeSet = new Set()) {
    const targetCount = Math.max(1, Math.min(5, Number(count) || 3));
    let pool = null;

    if (isDbConnected()) {
      try {
        const excluded = Array.from(excludeSet);
        const docs = await Word.aggregate([
          ...(excluded.length > 0 ? [{ $match: { text: { $nin: excluded } } }] : []),
          { $sample: { size: targetCount } },
          { $project: { _id: 0, text: 1 } },
        ]);
        if (docs.length >= targetCount) {
          return docs.map((d) => d.text);
        }
        pool = docs.map((d) => d.text);
      } catch (err) {
        logger.warn('word_bank_query_failed', { error: err.message });
      }
    }

    const picked = new Set(pool || []);
    const available = this.fallbackWords.filter(
      (w) => !excludeSet.has(w) && !picked.has(w)
    );
    const source = available.length >= targetCount - picked.size ? available : this.fallbackWords;

    const shuffled = [...source];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    for (const w of shuffled) {
      if (picked.size >= targetCount) break;
      picked.add(w);
    }

    return Array.from(picked);
  }
}

export const wordBankService = new WordBankService();
