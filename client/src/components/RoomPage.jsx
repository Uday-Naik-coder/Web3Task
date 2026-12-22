import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Home from './Home.jsx';
import Lobby from './Lobby.jsx';
import GameBoard from './GameBoard.jsx';
import { sounds } from '../utils/sounds.js';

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
  const [messages, setMessages] = useState([]);
  const [secretWord, setSecretWord] = useState('');
  const [wordOptions, setWordOptions] = useState([]);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const stateVersionRef = useRef(location.state?.initialState?.stateVersion || 0);
  const joinedRef = useRef(Boolean(location.state?.initialState));
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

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

    const onChatMessage = (msg) => {
      if (!msg) return;
      setMessages((prev) => [...prev.slice(-149), msg]);
    };

    const onChatHistory = (payload) => {
      if (Array.isArray(payload?.messages)) {
        setMessages(payload.messages);
      }
    };

    const onWordOptions = (payload) => {
      if (Array.isArray(payload?.options)) {
        setWordOptions(payload.options);
      }
    };

    const onRoundStart = (payload) => {
      setSecretWord('');
      if (payload?.drawerId !== sessionId) {
        setWordOptions([]);
      }
      if (soundEnabledRef.current) sounds.roundStart();
    };

    const onWordChosen = (payload) => {
      setWordOptions([]);
      if (payload?.word) {
        setSecretWord(payload.word);
      }
      if (payload?.serverNow) {
        syncServerClock(payload.serverNow);
      }
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              game: {
                ...prev.game,
                phase: 'drawing',
                maskedWord: payload.maskedWord ?? prev.game.maskedWord,
                wordLengths: payload.wordLengths ?? prev.game.wordLengths,
                wordHidden: Boolean(payload.wordHidden),
                phaseEndsAt: payload.phaseEndsAt ?? prev.game.phaseEndsAt,
              },
            }
          : prev
      );
    };

    const onHintUpdate = (payload) => {
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              game: {
                ...prev.game,
                maskedWord: payload.maskedWord ?? prev.game.maskedWord,
                wordLengths: payload.wordLengths ?? prev.game.wordLengths,
                wordHidden: Boolean(payload.wordHidden),
                revealedCount: payload.revealedCount ?? prev.game.revealedCount,
              },
            }
          : prev
      );
    };

    const onGuessResult = (payload) => {
      if (payload?.correct) {
        if (payload.self) {
          if (payload.word) setSecretWord(payload.word);
          addToast(`Correct! +${payload.points} points!`, 'success', 2600);
        }
        if (soundEnabledRef.current) sounds.correct();
        if (Array.isArray(payload.players)) {
          setRoomState((prev) => {
            if (!prev) return prev;
            if (
              typeof payload.stateVersion === 'number' &&
              payload.stateVersion < stateVersionRef.current
            ) {
              return prev;
            }
            return { ...prev, players: payload.players };
          });
        }
      } else if (payload?.close && payload.message) {
        if (soundEnabledRef.current) sounds.closeGuess();
        setMessages((prev) => [
          ...prev.slice(-149),
          {
            id: `close_${Date.now()}_${Math.random()}`,
            type: 'close',
            text: payload.message,
            timestamp: Date.now(),
          },
        ]);
      } else if (payload?.blocked && payload.message) {
        addToast(payload.message, 'warning', 2200);
      }
    };

    const onRoundEnd = () => {
      setWordOptions([]);
      if (soundEnabledRef.current) sounds.roundEnd();
    };

    const onGameOver = () => {
      setWordOptions([]);
      if (soundEnabledRef.current) sounds.gameOver();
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
    socket.on('chat_message', onChatMessage);
    socket.on('chat_history', onChatHistory);
    socket.on('word_options', onWordOptions);
    socket.on('round_start', onRoundStart);
    socket.on('word_chosen', onWordChosen);
    socket.on('hint_update', onHintUpdate);
    socket.on('guess_result', onGuessResult);
    socket.on('round_end', onRoundEnd);
    socket.on('game_over', onGameOver);
    socket.on('error_message', onError);

    return () => {
      socket.off('game_state', onGameState);
      socket.off('player_joined', onPlayerJoined);
      socket.off('player_left', onPlayerLeft);
      socket.off('player_disconnected', onPlayerDisconnected);
      socket.off('player_reconnected', onPlayerReconnected);
      socket.off('host_changed', onHostChanged);
      socket.off('draw_data', onDrawDataBuffer);
      socket.off('chat_message', onChatMessage);
      socket.off('chat_history', onChatHistory);
      socket.off('word_options', onWordOptions);
      socket.off('round_start', onRoundStart);
      socket.off('word_chosen', onWordChosen);
      socket.off('hint_update', onHintUpdate);
      socket.off('guess_result', onGuessResult);
      socket.off('round_end', onRoundEnd);
      socket.off('game_over', onGameOver);
      socket.off('error_message', onError);
    };
  }, [socket, normalizedCode, sessionId, applyRoomState, addToast, syncServerClock]);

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

  const handleSendMessage = useCallback(
    (text) => {
      if (!socket) return;
      if (roomState?.game?.phase === 'drawing' && !isDrawerNow() && !selfHasGuessed()) {
        socket.emit('guess', { guess: text });
      } else {
        socket.emit('chat', { text });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [socket, roomState?.game?.phase, roomState?.game?.drawerId, roomState?.players, sessionId]
  );

  const isDrawerNow = () => roomState?.game?.drawerId === sessionId;
  const selfHasGuessed = () => Boolean(roomState?.players?.find((p) => p.id === sessionId)?.hasGuessed);

  const handleChooseWord = useCallback(
    (word) => {
      socket?.emit('word_chosen', { word }, (res) => {
        if (!res?.ok && res?.error?.message) {
          addToast(res.error.message, 'error');
        }
      });
    },
    [socket, addToast]
  );

  const handlePlayAgain = useCallback(() => {
    socket?.emit('play_again', (res) => {
      if (!res?.ok && res?.error?.message) {
        addToast(res.error.message, 'error');
      } else {
        setMessages([]);
        setSecretWord('');
      }
    });
  }, [socket, addToast]);

  if (needsJoinPrompt && !roomState) {
    return (
      <Home
        prefillCode={normalizedCode}
        onJoined={(state) => {
          joinedRef.current = true;
          applyRoomState(state);
        }}
      />
    );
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
      isHost={isHost}
      isDrawer={isDrawer}
      hasGuessed={hasGuessed}
      secretWord={secretWord || (isDrawer || hasGuessed ? roomState.game?.maskedWord : '')}
      wordOptions={wordOptions.length > 0 ? wordOptions : roomState.game?.wordOptions || []}
      onChooseWord={handleChooseWord}
      onPlayAgain={handlePlayAgain}
      messages={messages}
      onSendMessage={handleSendMessage}
      initialStrokes={bufferedStrokes}
      onClearInitialStrokes={clearBufferedStrokes}
      soundEnabled={soundEnabled}
      onToggleSound={() => setSoundEnabled((v) => !v)}
      onLeave={handleLeave}
    />
  );
}
