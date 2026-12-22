import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Word } from '../models/Word.js';
import { connectDB, disconnectDB, isDbConnected } from '../utils/db.js';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function loadLocalWords() {
  const filePath = path.join(__dirname, 'words.json');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  const seen = new Set();
  const deduped = [];
  for (const item of raw) {
    const text = String(item.text || '').toLowerCase().trim().replace(/\s+/g, ' ');
    if (text.length >= 2 && !seen.has(text)) {
      seen.add(text);
      deduped.push({
        text,
        category: item.category || 'general',
        difficulty: Number(item.difficulty) || 1,
      });
    }
  }
  return deduped;
}

export async function ensureWordsSeeded() {
  if (!isDbConnected()) return 0;

  try {
    const count = await Word.estimatedDocumentCount();
    const localWords = loadLocalWords();

    if (count >= localWords.length) {
      logger.info('word_bank_ready', { source: 'mongodb', count });
      return count;
    }

    const ops = localWords.map((w) => ({
      updateOne: {
        filter: { text: w.text },
        update: { $setOnInsert: w },
        upsert: true,
      },
    }));

    const result = await Word.bulkWrite(ops, { ordered: false });
    const finalCount = await Word.estimatedDocumentCount();
    logger.info('word_bank_seeded', {
      inserted: result.upsertedCount,
      total: finalCount,
    });
    return finalCount;
  } catch (err) {
    logger.warn('word_bank_seed_failed', { error: err.message });
    return 0;
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  (async () => {
    const ok = await connectDB();
    if (!ok) {
      logger.error('seed_aborted_no_db');
      process.exit(1);
    }
    await ensureWordsSeeded();
    await disconnectDB();
    process.exit(0);
  })();
}
