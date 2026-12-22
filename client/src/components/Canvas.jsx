import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { Eraser, Pen, Trash2, Undo2 } from 'lucide-react';

export const PALETTE = [
  '#1b2238', '#6b7280', '#ffffff', '#e03131',
  '#ff6b4a', '#fab005', '#ffe066', '#40c057',
  '#12b886', '#22b8cf', '#339af0', '#3b5bdb',
  '#7950f2', '#e64980', '#a0522d', '#fcc2d7',
];

export const BRUSH_SIZES = [3, 7, 14, 24];

const REFERENCE_WIDTH = 800;

function generateStrokeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `st_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function drawFullStroke(ctx, stroke, width, height) {
  const pts = stroke?.points;
  if (!pts || pts.length === 0) return;

  const scale = width / REFERENCE_WIDTH;
  const strokeColor = stroke.toolType === 'eraser' ? '#ffffff' : stroke.color || '#1b2238';
  const lineWidth = Math.max(1.5, (stroke.brushSize || 6) * scale);

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x * width, pts[0].y * height, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0].x * width, pts[0].y * height);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x * width, pts[i].y * height);
    }
    ctx.stroke();
  }
  ctx.restore();
}

const Canvas = forwardRef(function Canvas(
  {
    canDraw = false,
    drawerName = '',
    playerId = '',
    onLocalStrokeStart,
    onLocalStrokePoints,
    onLocalStrokeEnd,
    onLocalUndo,
    onLocalClear,
    hasGuessed = false,
    overlay = null,
  },
  ref
) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const strokesRef = useRef([]);
  const activeStrokeRef = useRef(null);
  const sizeRef = useRef({ width: 800, height: 600 });

  const [tool, setTool] = useState('pen'); // pen | eraser
  const [color, setColor] = useState('#1b2238');
  const [brushSize, setBrushSize] = useState(7);
  const [strokeCount, setStrokeCount] = useState(0);

  const getContext = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return canvas.getContext('2d');
  }, []);

  const clearSurface = useCallback(() => {
    const ctx = getContext();
    if (!ctx) return;
    const { width, height } = sizeRef.current;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const canvas = canvasRef.current;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    // Ensure logical size fill too
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }, [getContext]);

  const redrawAll = useCallback(() => {
    const ctx = getContext();
    if (!ctx) return;
    clearSurface();
    const { width, height } = sizeRef.current;
    for (const stroke of strokesRef.current) {
      drawFullStroke(ctx, stroke, width, height);
    }
  }, [getContext, clearSurface]);

  // Draw only the incremental segment onto the canvas (without beginPath per micro-segment)
  const drawIncrementalBatch = useCallback(
    (stroke, lastPt, newPoints) => {
      const ctx = getContext();
      if (!ctx || !stroke || newPoints.length === 0) return;
      const { width, height } = sizeRef.current;
      const scale = width / REFERENCE_WIDTH;
      const strokeColor = stroke.toolType === 'eraser' ? '#ffffff' : stroke.color || '#1b2238';
      const lineWidth = Math.max(1.5, (stroke.brushSize || 6) * scale);

      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (!lastPt) {
        const first = newPoints[0];
        if (newPoints.length === 1) {
          ctx.beginPath();
          ctx.arc(first.x * width, first.y * height, lineWidth / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(first.x * width, first.y * height);
          for (let i = 1; i < newPoints.length; i++) {
            ctx.lineTo(newPoints[i].x * width, newPoints[i].y * height);
          }
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(lastPt.x * width, lastPt.y * height);
        for (const pt of newPoints) {
          ctx.lineTo(pt.x * width, pt.y * height);
        }
        ctx.stroke();
      }
      ctx.restore();
    },
    [getContext]
  );

  // Resize canvas cleanly with devicePixelRatio
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(200, Math.floor(rect.width));
      const height = Math.max(150, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      sizeRef.current = { width, height };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawAll();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [redrawAll]);

  // Expose imperative API for Step 13 real-time sync & replay
  useImperativeHandle(
    ref,
    () => ({
      setStrokes(nextStrokes) {
        strokesRef.current = Array.isArray(nextStrokes) ? nextStrokes.map((s) => ({ ...s, points: [...(s.points || [])] })) : [];
        setStrokeCount(strokesRef.current.length);
        redrawAll();
      },
      clearAll() {
        strokesRef.current = [];
        activeStrokeRef.current = null;
        setStrokeCount(0);
        clearSurface();
      },
      applyRemoteStart(stroke) {
        if (!stroke?.strokeId || !stroke.points?.length) return;
        const copy = { ...stroke, points: [...stroke.points], completed: false };
        strokesRef.current.push(copy);
        setStrokeCount(strokesRef.current.length);
        drawIncrementalBatch(copy, null, copy.points);
      },
      applyRemoteMove(strokeId, points) {
        if (!strokeId || !Array.isArray(points) || points.length === 0) return;
        const stroke = strokesRef.current.find((s) => s.strokeId === strokeId);
        if (!stroke) return;
        const lastPt = stroke.points[stroke.points.length - 1] || null;
        stroke.points.push(...points);
        drawIncrementalBatch(stroke, lastPt, points);
      },
      applyRemoteEnd(strokeId) {
        const stroke = strokesRef.current.find((s) => s.strokeId === strokeId);
        if (stroke) stroke.completed = true;
      },
      getStrokesCount() {
        return strokesRef.current.length;
      },
    }),
    [clearSurface, drawIncrementalBatch, redrawAll]
  );

  const getNormalizedPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  };

  const handlePointerDown = (e) => {
    if (!canDraw || e.button !== 0) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    e.currentTarget.setPointerCapture(e.pointerId);

    const stroke = {
      strokeId: generateStrokeId(),
      playerId,
      color: tool === 'eraser' ? '#ffffff' : color,
      brushSize: tool === 'eraser' ? Math.max(12, brushSize * 1.4) : brushSize,
      toolType: tool,
      points: [pt],
      completed: false,
    };

    activeStrokeRef.current = stroke;
    strokesRef.current.push(stroke);
    setStrokeCount(strokesRef.current.length);
    drawIncrementalBatch(stroke, null, [pt]);

    onLocalStrokeStart?.(stroke);
  };

  const handlePointerMove = (e) => {
    const active = activeStrokeRef.current;
    if (!canDraw || !active) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    const lastPt = active.points[active.points.length - 1];
    const dx = pt.x - lastPt.x;
    const dy = pt.y - lastPt.y;
    if (dx * dx + dy * dy < 0.000004) return; // skip sub-pixel jitter

    active.points.push(pt);
    drawIncrementalBatch(active, lastPt, [pt]);
    onLocalStrokePoints?.(active.strokeId, pt);
  };

  const finishStroke = () => {
    const active = activeStrokeRef.current;
    if (!active) return;
    active.completed = true;
    activeStrokeRef.current = null;
    onLocalStrokeEnd?.(active.strokeId);
  };

  const handleUndo = useCallback(() => {
    if (!canDraw) return;
    if (onLocalUndo) {
      onLocalUndo();
      return;
    }
    for (let i = strokesRef.current.length - 1; i >= 0; i--) {
      if (strokesRef.current[i].completed) {
        strokesRef.current.splice(i, 1);
        setStrokeCount(strokesRef.current.length);
        redrawAll();
        break;
      }
    }
  }, [canDraw, onLocalUndo, redrawAll]);

  const handleClear = useCallback(() => {
    if (!canDraw) return;
    if (onLocalClear) {
      onLocalClear();
      return;
    }
    strokesRef.current = [];
    setStrokeCount(0);
    clearSurface();
  }, [canDraw, onLocalClear, clearSurface]);

  // Ctrl+Z / Cmd+Z undo shortcut for the drawer
  useEffect(() => {
    if (!canDraw) return;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canDraw, handleUndo]);

  return (
    <div className="canvas-stage-wrap">
      <div className="canvas-card" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className={`drawing-canvas ${canDraw ? 'can-draw' : 'read-only'}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
        {!overlay && (
          <div className="canvas-status-chip">
            {canDraw && <span className="drawer-chip-dot" />}
            {canDraw ? (tool === 'eraser' ? 'Eraser active' : 'Your turn to draw') : `${drawerName || 'Player'} is drawing`}
          </div>
        )}
        {overlay}
      </div>

      {canDraw ? (
        <div className="studio-card toolbar-card" role="toolbar" aria-label="Drawing tools">
          <div className="palette-grid" aria-label="Color palette">
            {PALETTE.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`color-swatch ${tool === 'pen' && color === hex ? 'active' : ''}`}
                style={{ backgroundColor: hex }}
                onClick={() => {
                  setColor(hex);
                  setTool('pen');
                }}
                aria-label={`Color ${hex}`}
              />
            ))}
          </div>

          <div className="toolbar-group" aria-label="Brush sizes">
            {BRUSH_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                className={`brush-btn ${brushSize === sz ? 'active' : ''}`}
                onClick={() => setBrushSize(sz)}
                title={`Brush size ${sz}`}
                aria-label={`Brush size ${sz}`}
              >
                <span
                  className="brush-dot"
                  style={{
                    width: Math.max(5, Math.min(20, sz * 0.85)),
                    height: Math.max(5, Math.min(20, sz * 0.85)),
                    background: tool === 'pen' ? color : '#868e96',
                  }}
                />
              </button>
            ))}
          </div>

          <div className="toolbar-group">
            <button
              type="button"
              className={`tool-btn ${tool === 'pen' ? 'active' : ''}`}
              onClick={() => setTool('pen')}
            >
              <Pen size={15} />
              Pen
            </button>
            <button
              type="button"
              className={`tool-btn ${tool === 'eraser' ? 'active' : ''}`}
              onClick={() => setTool('eraser')}
            >
              <Eraser size={15} />
              Eraser
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={handleUndo}
              disabled={strokeCount === 0}
              title="Undo last stroke (Ctrl+Z)"
            >
              <Undo2 size={15} />
              Undo
            </button>
            <button
              type="button"
              className="tool-btn danger"
              onClick={handleClear}
              disabled={strokeCount === 0}
              title="Clear canvas"
            >
              <Trash2 size={15} />
              Clear
            </button>
          </div>
        </div>
      ) : (
        <div className={`studio-card toolbar-card toolbar-locked ${hasGuessed ? 'guessed' : ''}`}>
          {hasGuessed
            ? 'You nailed it! Hang out in private chat while others guess.'
            : 'Guess the drawing in the chat box on the right!'}
        </div>
      )}
    </div>
  );
});

export default Canvas;
