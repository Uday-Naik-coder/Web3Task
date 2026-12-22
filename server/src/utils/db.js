import mongoose from 'mongoose';
import { logger } from './logger.js';

let connected = false;

export function isDbConnected() {
  return connected && mongoose.connection.readyState === 1;
}

export async function connectDB(uri = process.env.MONGODB_URI) {
  if (!uri) {
    logger.warn('mongodb_uri_missing', {
      fallback: 'Using local fallback word bank; game history will not be persisted',
    });
    connected = false;
    return false;
  }

  try {
    mongoose.set('strictQuery', true);
    mongoose.connection.on('connected', () => {
      connected = true;
      logger.info('mongodb_connected');
    });
    mongoose.connection.on('disconnected', () => {
      connected = false;
      logger.warn('mongodb_disconnected');
    });
    mongoose.connection.on('error', (err) => {
      connected = false;
      logger.error('mongodb_error', { error: err.message });
    });

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    connected = true;
    return true;
  } catch (err) {
    connected = false;
    logger.warn('mongodb_connection_failed', {
      error: err.message,
      fallback: 'Continuing with local fallback word bank',
    });
    return false;
  }
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    connected = false;
    logger.info('mongodb_disconnected_graceful');
  }
}
