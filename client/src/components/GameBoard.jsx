import { useCallback, useEffect, useRef } from 'react';
import GameHud from './GameHud.jsx';
import Canvas from './Canvas.jsx';
import Chat from './Chat.jsx';
import Leaderboard from './Leaderboard.jsx';
import {
  ChoosingWordOverlay,
  RoundEndOverlay,
  GameOverOverlay,
} from './GameOverlays.jsx';
import { useSocket } from '../context/SocketContext.jsx';

const BATCH_INTERVAL_MS = 35;

export default function GameBoard({
  roomState,
  selfId,
  isHost,
  isDrawer,
  hasGuessed,
  secretWord,
  wordOptions,
  onChooseWord,
  onPlayAgain,
  messages,
  onSendMessage,
  initialStrokes,
  onClearInitialStrokes,
  soundEnabled,
  onToggleSound,
  onLeave,
}) {
  const { socket } = useSocket();
  const canvasRef = useRef(null);
  const pendingPointsRef = useRef({ strokeId: null, points: [] });
  const batchTimerRef = useRef(null);

  const canDraw = isDrawer && roomState.game?.phase === 'drawing';

  // Apply buffered replay strokes received before GameBoard mounted (late join / reconnect)
  useEffect(() => {
    if (Array.isArray(initialStrokes) && canvasRef.current) {
      canvasRef.current.setStrokes(initialStrokes);
      onClearInitialStrokes?.();
    }
  }, [initialStrokes, onClearInitialStrokes]);

  const flushBatch = useCallback(() => {
    if (batchTimerRef.current) {
      window.clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
    const { strokeId, points } = pendingPointsRef.current;
    if (!socket || !strokeId || points.length === 0) return;
    pendingPointsRef.current.points = [];
    socket.emit('draw_move', { strokeId, points });
  }, [socket]);

  useEffect(() => () => {
    if (batchTimerRef.current) {
      window.clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
  }, []);

  // Subscribe to real-time drawing events
  useEffect(() => {
    if (!socket) return;

    const onDrawStart = (stroke) => {
      canvasRef.current?.applyRemoteStart(stroke);
    };
    const onDrawMove = (payload) => {
      if (payload?.strokeId && Array.isArray(payload.points)) {
        canvasRef.current?.applyRemoteMove(payload.strokeId, payload.points);
      }
    };
    const onDrawEnd = (payload) => {
      if (payload?.strokeId) {
        canvasRef.current?.applyRemoteEnd(payload.strokeId);
      }
    };
    const onDrawData = (payload) => {
      if (Array.isArray(payload?.strokes)) {
        canvasRef.current?.setStrokes(payload.strokes);
      }
    };
    const onCanvasClear = () => {
      canvasRef.current?.clearAll();
    };
    const onDrawUndo = (payload) => {
      if (Array.isArray(payload?.strokes)) {
        canvasRef.current?.setStrokes(payload.strokes);
      }
    };
    const onRoundStart = () => {
      canvasRef.current?.clearAll();
    };

    socket.on('draw_start', onDrawStart);
    socket.on('draw_move', onDrawMove);
    socket.on('draw_end', onDrawEnd);
    socket.on('draw_data', onDrawData);
    socket.on('canvas_clear', onCanvasClear);
    socket.on('draw_undo', onDrawUndo);
    socket.on('round_start', onRoundStart);

    return () => {
      socket.off('draw_start', onDrawStart);
      socket.off('draw_move', onDrawMove);
      socket.off('draw_end', onDrawEnd);
      socket.off('draw_data', onDrawData);
      socket.off('canvas_clear', onCanvasClear);
      socket.off('draw_undo', onDrawUndo);
      socket.off('round_start', onRoundStart);
    };
  }, [socket]);

  const handleLocalStrokeStart = useCallback(
    (stroke) => {
      if (!socket) return;
      pendingPointsRef.current = { strokeId: stroke.strokeId, points: [] };
      socket.emit('draw_start', {
        strokeId: stroke.strokeId,
        color: stroke.color,
        brushSize: stroke.brushSize,
        toolType: stroke.toolType,
        point: stroke.points[0],
      });
    },
    [socket]
  );

  const handleLocalStrokePoints = useCallback(
    (strokeId, point) => {
      if (!socket) return;
      if (pendingPointsRef.current.strokeId !== strokeId) {
        flushBatch();
        pendingPointsRef.current = { strokeId, points: [] };
      }
      pendingPointsRef.current.points.push(point);
      if (!batchTimerRef.current) {
        batchTimerRef.current = window.setTimeout(flushBatch, BATCH_INTERVAL_MS);
      }
    },
    [socket, flushBatch]
  );

  const handleLocalStrokeEnd = useCallback(
    (strokeId) => {
      if (!socket) return;
      if (batchTimerRef.current) {
        window.clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      const trailing =
        pendingPointsRef.current.strokeId === strokeId
          ? pendingPointsRef.current.points
          : [];
      pendingPointsRef.current = { strokeId: null, points: [] };
      socket.emit('draw_end', { strokeId, points: trailing });
    },
    [socket]
  );

  const handleLocalUndo = useCallback(() => {
    if (!socket) return;
    flushBatch();
    socket.emit('draw_undo');
  }, [socket, flushBatch]);

  const handleLocalClear = useCallback(() => {
    if (!socket) return;
    flushBatch();
    socket.emit('canvas_clear');
  }, [socket, flushBatch]);

  return (
    <div className="game-shell">
      <GameHud
        roomId={roomState.roomId}
        game={roomState.game}
        isDrawer={isDrawer}
        hasGuessed={hasGuessed}
        secretWord={secretWord}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onLeave={onLeave}
      />

      <div className="game-main-grid">
        <Leaderboard
          players={roomState.players}
          drawerId={roomState.game?.drawerId}
          selfId={selfId}
        />

        <Canvas
          ref={canvasRef}
          canDraw={canDraw}
          drawerName={roomState.game?.drawerName || ''}
          playerId={selfId}
          hasGuessed={hasGuessed}
          onLocalStrokeStart={handleLocalStrokeStart}
          onLocalStrokePoints={handleLocalStrokePoints}
          onLocalStrokeEnd={handleLocalStrokeEnd}
          onLocalUndo={handleLocalUndo}
          onLocalClear={handleLocalClear}
          overlay={
            roomState.game?.phase === 'choosing_word' ? (
              <ChoosingWordOverlay
                isDrawer={isDrawer}
                drawerName={roomState.game?.drawerName}
                wordOptions={wordOptions}
                phaseEndsAt={roomState.game?.phaseEndsAt}
                onChooseWord={onChooseWord}
              />
            ) : roomState.game?.phase === 'round_end' ? (
              <RoundEndOverlay summary={roomState.game?.lastRoundSummary} />
            ) : roomState.game?.phase === 'game_over' ? (
              <GameOverOverlay
                results={roomState.game?.finalResults}
                isHost={isHost}
                onPlayAgain={onPlayAgain}
                onLeave={onLeave}
              />
            ) : null
          }
        />

        <Chat
          messages={messages}
          phase={roomState.game?.phase}
          isDrawer={isDrawer}
          hasGuessed={hasGuessed}
          onSendMessage={onSendMessage}
        />
      </div>
    </div>
  );
}
