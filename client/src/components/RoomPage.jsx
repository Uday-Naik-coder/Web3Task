import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Home from './Home.jsx';
import Lobby from './Lobby.jsx';
import GameBoard from './GameBoard.jsx';

export default function RoomPage() {
  const { roomCode } = useParams();
  const normalizedCode = (roomCode || '').toUpperCase().trim();
  const location = useLocation();
  const navigate = useNavigate();
  const { socket, connectionStatus, sessionId, syncServerClock } = useSocket();
  const { addToast } = useToast();

  const [roomState, setRoomState] = useState(location.state?.initialState || null);
  const [joining, setJoining] = useState(false);
  const [starting, setStarting] = useState(false);
  const [needsJoinPrompt, setNeedsJoinPrompt] = useState(false);
  const [bufferedStrokes, setBufferedStrokes] = useState(null);

  const stateVersionRef = useRef(location.state?.initialState?.stateVersion || 0);
  const joinedRef = useRef(Boolean(location.state?.initialState));

  const applyRoomState = useCallback(
    (incoming) => {
      if (!incoming) return;
      if (
        typeof incoming.stateVersion === 'number' &&
        incoming.stateVersion < stateVersionRef.current
      ) {
        return; // ignore stale state
      }
      if (typeof incoming.stateVersion === 'number') {
        stateVersionRef.current = incoming.stateVersion;
      }
      if (incoming.game?.serverNow) {
        syncServerClock(incoming.game.serverNow);
      }
      setRoomState(incoming);
      setNeedsJoinPrompt(false);
    },
    [syncServerClock]
  );

  // Attempt automatic rejoin on refresh or socket reconnect
  useEffect(() => {
    if (!socket || connectionStatus !== 'connected' || !normalizedCode) return;

    const currentRoomMatches = roomState?.roomId === normalizedCode;
    if (currentRoomMatches && joinedRef.current) {
      // Re-sync after reconnect
      socket.emit('rejoin_room', { roomId: normalizedCode }, (res) => {
        if (res?.ok && res.state) {
          applyRoomState(res.state);
        }
      });
      return;
    }

    if (joining) return;
    setJoining(true);
    socket.emit('rejoin_room', { roomId: normalizedCode }, (res) => {
      setJoining(false);
      if (res?.ok && res.state) {
        joinedRef.current = true;
        applyRoomState(res.state);
      } else {
        setNeedsJoinPrompt(true);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, connectionStatus, normalizedCode]);

  useEffect(() => {
    if (!socket) return;

    const onGameState = (state) => {
      if (state?.roomId === normalizedCode) {
        joinedRef.current = true;
        applyRoomState(state);
      }
    };

    const onPlayerJoined = (payload) => {
      if (payload?.player?.name && payload.player.id !== sessionId) {
        addToast(`${payload.player.name} joined!`, 'info', 2200);
      }
      setRoomState((prev) =>
        prev ? { ...prev, players: payload.players, stateVersion: payload.stateVersion } : prev
      );
    };

    const onPlayerLeft = (payload) => {
      if (payload?.playerName) {
        addToast(`${payload.playerName} left the room.`, 'warning', 2200);
      }
      setRoomState((prev) =>
        prev ? { ...prev, players: payload.players, stateVersion: payload.stateVersion } : prev
      );
    };

    const onPlayerDisconnected = (payload) => {
      if (payload?.playerName && payload.playerId !== sessionId) {
        addToast(`${payload.playerName} disconnected (60s to rejoin).`, 'warning', 2600);
      }
      setRoomState((prev) =>
        prev ? { ...prev, players: payload.players, stateVersion: payload.stateVersion } : prev
      );
    };

    const onPlayerReconnected = (payload) => {
      if (payload?.player?.name && payload.player.id !== sessionId) {
        addToast(`${payload.player.name} reconnected!`, 'success', 2200);
      }
      setRoomState((prev) =>
        prev ? { ...prev, players: payload.players, stateVersion: payload.stateVersion } : prev
      );
    };

    const onHostChanged = (payload) => {
      addToast(`${payload.hostName} is now the host.`, 'info', 2600);
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              hostId: payload.hostId,
              players: payload.players,
              stateVersion: payload.stateVersion,
            }
          : prev
      );
    };

    const onDrawDataBuffer = (payload) => {
      if (payload?.type === 'replay' && Array.isArray(payload.strokes)) {
        setBufferedStrokes(payload.strokes);
      }
    };

    const onError = (err) => {
      if (err?.message) {
        addToast(err.message, 'error', 3000);
      }
    };

    socket.on('game_state', onGameState);
    socket.on('player_joined', onPlayerJoined);
    socket.on('player_left', onPlayerLeft);
    socket.on('player_disconnected', onPlayerDisconnected);
    socket.on('player_reconnected', onPlayerReconnected);
    socket.on('host_changed', onHostChanged);
    socket.on('draw_data', onDrawDataBuffer);
    socket.on('error_message', onError);

    return () => {
      socket.off('game_state', onGameState);
      socket.off('player_joined', onPlayerJoined);
      socket.off('player_left', onPlayerLeft);
      socket.off('player_disconnected', onPlayerDisconnected);
      socket.off('player_reconnected', onPlayerReconnected);
      socket.off('host_changed', onHostChanged);
      socket.off('draw_data', onDrawDataBuffer);
      socket.off('error_message', onError);
    };
  }, [socket, normalizedCode, sessionId, applyRoomState, addToast]);

  const handleUpdateSettings = (settings) => {
    socket?.emit('update_settings', { settings });
  };

  const handleStartGame = () => {
    if (!socket) return;
    setStarting(true);
    socket.emit('start_game', (res) => {
      setStarting(false);
      if (!res?.ok && res?.error?.message) {
        addToast(res.error.message, 'error');
      }
    });
  };

  const handleLeave = () => {
    joinedRef.current = false;
    socket?.emit('leave_room', () => {
      navigate('/');
    });
  };

  const clearBufferedStrokes = useCallback(() => setBufferedStrokes(null), []);

  if (needsJoinPrompt && !roomState) {
    return <Home prefillCode={normalizedCode} />;
  }

  if (!roomState) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="studio-card" style={{ padding: '32px 38px', textAlign: 'center' }}>
          <h2 style={{ fontSize: '1.5rem', marginBottom: 8 }}>Joining room {normalizedCode}...</h2>
          <p style={{ color: 'var(--ink-soft)', fontWeight: 700, margin: 0 }}>
            Syncing with the game server
          </p>
        </div>
      </div>
    );
  }

  const isHost = roomState.hostId === sessionId;
  const selfPlayer = roomState.players.find((p) => p.id === sessionId);
  const isDrawer = roomState.game?.drawerId === sessionId;
  const hasGuessed = Boolean(selfPlayer?.hasGuessed);

  if (roomState.game?.phase === 'lobby') {
    return (
      <Lobby
        roomId={roomState.roomId}
        players={roomState.players}
        settings={roomState.settings}
        isHost={isHost}
        selfId={sessionId}
        onUpdateSettings={handleUpdateSettings}
        onStartGame={handleStartGame}
        onLeave={handleLeave}
        starting={starting}
      />
    );
  }

  return (
    <GameBoard
      roomState={roomState}
      selfId={sessionId}
      isDrawer={isDrawer}
      hasGuessed={hasGuessed}
      secretWord={isDrawer || hasGuessed ? roomState.game?.maskedWord : ''}
      initialStrokes={bufferedStrokes}
      onClearInitialStrokes={clearBufferedStrokes}
      soundEnabled={true}
      onToggleSound={() => {}}
      onLeave={handleLeave}
    />
  );
}
