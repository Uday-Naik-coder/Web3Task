import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SocketProvider, useSocket } from './context/SocketContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';

function ConnectionBanner() {
  const { reconnecting, connectionStatus } = useSocket();
  if (!reconnecting || connectionStatus === 'connected') return null;
  return (
    <div className="reconnect-banner" role="status">
      <span className="status-dot connecting" />
      <span>Reconnecting to game server...</span>
    </div>
  );
}

function PlaceholderHome() {
  const { connectionStatus } = useSocket();
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
      }}
    >
      <div className="studio-card" style={{ padding: '36px 40px', textAlign: 'center', maxWidth: 440 }}>
        <h1 style={{ fontSize: '2.4rem', color: 'var(--bg-deep)' }}>DoodleDash</h1>
        <p style={{ color: 'var(--ink-soft)', fontWeight: 700, margin: '10px 0 20px' }}>
          Multiplayer drawing &amp; guessing studio
        </p>
        <div className="status-pill">
          <span className={`status-dot ${connectionStatus}`} />
          <span>{connectionStatus === 'connected' ? 'Server connected' : 'Connecting...'}</span>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SocketProvider>
          <div className="app-shell">
            <ConnectionBanner />
            <Routes>
              <Route path="/" element={<PlaceholderHome />} />
              <Route path="/room/:roomCode" element={<PlaceholderHome />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </SocketProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
