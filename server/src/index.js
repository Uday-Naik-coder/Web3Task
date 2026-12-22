import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { logger } from './utils/logger.js';
import { connectDB, disconnectDB, isDbConnected } from './utils/db.js';
import { ensureWordsSeeded } from './words/seed.js';
import { RoomManager } from './game/RoomManager.js';
import { MessageHandler } from './game/MessageHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3001;
const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

const allowedOrigins = [
  ...(process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(','),
  ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
]
  .map((o) => o.trim())
  .filter(Boolean);

function buildCorsOptions() {
  if (isProduction) {
    return {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    };
  }
  return {
    origin: allowedOrigins,
    credentials: true,
  };
}

export function createAppServer(options = {}) {
  const app = express();
  const corsOptions = buildCorsOptions();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      env: NODE_ENV,
      dbConnected: isDbConnected(),
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Serve built React frontend in production (single-service Render deployment)
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(
      express.static(clientDistPath, {
        maxAge: isProduction ? '7d' : 0,
        index: false,
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io') || req.path === '/health') {
        return next();
      }
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    logger.error('http_error', { error: err?.message });
    res.status(500).json({ error: 'Internal server error' });
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: corsOptions,
    pingInterval: 20000,
    pingTimeout: 25000,
    maxHttpBufferSize: 256 * 1024,
  });

  const roomManager = new RoomManager(io, {
    reconnectGraceMs: options.reconnectGraceMs,
    wordBank: options.wordBank,
  });
  const messageHandler = new MessageHandler(io, roomManager);

  io.on('connection', (socket) => {
    messageHandler.attach(socket);
  });

  const port = options.port ?? PORT;
  return { app, httpServer, io, port, roomManager, messageHandler };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const { httpServer, io, port, roomManager } = createAppServer();

  (async () => {
    const dbOk = await connectDB();
    if (dbOk) {
      await ensureWordsSeeded();
    }

    httpServer.listen(port, '0.0.0.0', () => {
      logger.info('server_started', { port, env: NODE_ENV, dbConnected: dbOk });
    });
  })();

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('server_shutdown_start', { signal });

    roomManager.destroyAll();
    io.close(async () => {
      await disconnectDB().catch((err) =>
        logger.error('mongodb_disconnect_error', { error: err.message })
      );
      httpServer.close(() => {
        logger.info('server_shutdown_complete');
        process.exit(0);
      });
    });

    setTimeout(() => {
      logger.warn('server_shutdown_forced');
      process.exit(1);
    }, 8000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled_rejection', { error: String(reason) });
  });
  process.on('uncaughtException', (err) => {
    logger.error('uncaught_exception', { error: err.message, stack: err.stack });
    shutdown('uncaughtException');
  });
}
