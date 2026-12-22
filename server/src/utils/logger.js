const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const activeLevel = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

function formatLog(level, message, meta) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(meta && Object.keys(meta).length > 0 ? meta : {}),
  };
  return JSON.stringify(entry);
}

export const logger = {
  debug(msg, meta) {
    if (activeLevel <= LEVELS.debug) console.debug(formatLog('debug', msg, meta));
  },
  info(msg, meta) {
    if (activeLevel <= LEVELS.info) console.log(formatLog('info', msg, meta));
  },
  warn(msg, meta) {
    if (activeLevel <= LEVELS.warn) console.warn(formatLog('warn', msg, meta));
  },
  error(msg, meta) {
    if (activeLevel <= LEVELS.error) console.error(formatLog('error', msg, meta));
  },
};
