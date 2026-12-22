import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const SESSION_KEY = 'doodledash_session_id';
const PROFILE_KEY = 'doodledash_profile';

const SocketContext = createContext(null);

function getStoredSessionId() {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function saveSessionId(id) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function loadStoredProfile() {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveStoredProfile(profile) {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function SocketProvider({ children }) {
  const [socket, setSocket] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting'); // connecting | connected | disconnected
  const [sessionId, setSessionId] = useState(getStoredSessionId);
  const [reconnecting, setReconnecting] = useState(false);
  const serverOffsetRef = useRef(0);

  useEffect(() => {
    const initialSession = getStoredSessionId();
    const s = io(window.location.origin, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      auth: initialSession ? { sessionId: initialSession } : {},
    });

    const onConnect = () => {
      setConnectionStatus('connected');
      setReconnecting(false);
    };

    const onDisconnect = () => {
      setConnectionStatus('disconnected');
      setReconnecting(true);
    };

    const onConnectError = () => {
      setConnectionStatus('disconnected');
    };

    const onSessionInit = (payload) => {
      if (payload?.sessionId) {
        setSessionId(payload.sessionId);
        saveSessionId(payload.sessionId);
        s.auth = { sessionId: payload.sessionId };
      }
    };

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('connect_error', onConnectError);
    s.on('session_init', onSessionInit);
    s.io.on('reconnect_attempt', () => {
      setConnectionStatus('connecting');
      setReconnecting(true);
    });

    setSocket(s);

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('connect_error', onConnectError);
      s.off('session_init', onSessionInit);
      s.disconnect();
    };
  }, []);

  const syncServerClock = useCallback((serverNow) => {
    if (typeof serverNow === 'number' && Number.isFinite(serverNow)) {
      serverOffsetRef.current = serverNow - Date.now();
    }
  }, []);

  const getServerNow = useCallback(() => Date.now() + serverOffsetRef.current, []);

  const value = useMemo(
    () => ({
      socket,
      connectionStatus,
      sessionId,
      reconnecting,
      syncServerClock,
      getServerNow,
    }),
    [socket, connectionStatus, sessionId, reconnecting, syncServerClock, getServerNow]
  );

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used within SocketProvider');
  return ctx;
}
