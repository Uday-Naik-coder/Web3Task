import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SocketProvider, useSocket } from './context/SocketContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import Home from './components/Home.jsx';
import RoomPage from './components/RoomPage.jsx';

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

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SocketProvider>
          <div className="app-shell">
            <ConnectionBanner />
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/room/:roomCode" element={<RoomPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </SocketProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
