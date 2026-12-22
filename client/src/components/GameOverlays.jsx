import { useEffect, useState } from 'react';
import { Crown, LogOut, Pencil, RotateCcw, Trophy } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { useSocket } from '../context/SocketContext.jsx';

export function ChoosingWordOverlay({
  isDrawer,
  drawerName,
  wordOptions,
  phaseEndsAt,
  onChooseWord,
}) {
  const { getServerNow } = useSocket();
  const [pct, setPct] = useState(100);

  useEffect(() => {
    if (!phaseEndsAt) return;
    const totalMs = 15_000;
    const tick = () => {
      const left = Math.max(0, phaseEndsAt - getServerNow());
      setPct(Math.max(0, Math.min(100, (left / totalMs) * 100)));
    };
    tick();
    const id = window.setInterval(tick, 180);
    return () => window.clearInterval(id);
  }, [phaseEndsAt, getServerNow]);

  return (
    <div className="canvas-overlay" role="dialog" aria-label="Word selection">
      <div className="overlay-card">
        {isDrawer ? (
          <>
            <h2>
              <Pencil size={22} style={{ verticalAlign: '-3px', marginRight: 6 }} />
              Choose a Word!
            </h2>
            <p className="overlay-sub">Pick the word you want to draw before the timer runs out.</p>
            <div className="word-options-grid">
              {wordOptions.map((word) => (
                <button
                  key={word}
                  type="button"
                  className="btn word-option-btn"
                  onClick={() => onChooseWord(word)}
                >
                  {word}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2>{drawerName || 'Drawer'} is choosing a word</h2>
            <p className="overlay-sub" style={{ marginBottom: 0 }}>
              Get ready to guess fast for bonus points!
            </p>
          </>
        )}
        <div className="choice-progress-track" aria-hidden="true">
          <div className="choice-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}

const REASON_LABELS = {
  all_guessed: 'Everyone guessed it!',
  time_up: "Time's up!",
  drawer_left: 'The drawer left the room.',
};

export function RoundEndOverlay({ summary }) {
  if (!summary) return null;
  const reasonLabel = REASON_LABELS[summary.reason] || 'Round complete!';

  return (
    <div className="canvas-overlay" role="dialog" aria-label="Round summary">
      <div className="overlay-card">
        <h2>{reasonLabel}</h2>
        <p className="overlay-sub" style={{ marginBottom: 8 }}>
          The word was:
        </p>
        <div className="round-word-reveal">{summary.word || '—'}</div>

        <div className="summary-list">
          {(summary.scoresDelta || []).slice(0, 6).map((p) => (
            <div key={p.id} className="summary-row">
              <div className="summary-row-left">
                <Avatar avatar={p.avatar} size={28} title={p.name} />
                <span>
                  {p.name}
                  {p.isDrawer ? ' (drawer)' : ''}
                </span>
              </div>
              <span className="summary-pts">
                {p.roundScore > 0 ? `+${p.roundScore}` : '+0'}
              </span>
            </div>
          ))}
        </div>

        <p className="overlay-sub" style={{ marginBottom: 0, fontSize: '0.84rem' }}>
          Next turn starting in a few seconds...
        </p>
      </div>
    </div>
  );
}

export function GameOverOverlay({ results, isHost, onPlayAgain, onLeave }) {
  if (!results) return null;
  const board = results.leaderboard || [];
  const top3 = [board[1], board[0], board[2]]; // 2nd, 1st, 3rd visual order

  return (
    <div className="canvas-overlay" role="dialog" aria-label="Game over leaderboard">
      <div className="overlay-card">
        <h2>
          <Trophy size={24} color="#f59f00" style={{ verticalAlign: '-4px', marginRight: 6 }} />
          Game Over!
        </h2>
        <p className="overlay-sub">
          {results.winner
            ? `${results.winner.name} wins with ${results.winner.score} points!`
            : 'Final standings'}
        </p>

        {board.length >= 2 && (
          <div className="podium-grid">
            {top3.map((player, slotIdx) => {
              if (!player) return <div key={`empty_${slotIdx}`} style={{ flex: 1, maxWidth: 120 }} />;
              const rank = slotIdx === 1 ? 1 : slotIdx === 0 ? 2 : 3;
              return (
                <div key={player.id} className="podium-spot">
                  {rank === 1 && <Crown size={20} color="#f59f00" fill="#fcc419" />}
                  <Avatar avatar={player.avatar} size={rank === 1 ? 52 : 40} title={player.name} />
                  <div className="podium-name">{player.name}</div>
                  <div className={`podium-block rank-${rank}`}>
                    <span style={{ fontSize: '1.1rem' }}>#{rank}</span>
                    <span style={{ fontSize: '0.78rem', fontFamily: 'var(--font-mono)' }}>
                      {player.score}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="summary-list">
          {board.map((p, idx) => (
            <div key={p.id} className="summary-row">
              <div className="summary-row-left">
                <span style={{ width: 24, fontFamily: 'var(--font-mono)' }}>#{idx + 1}</span>
                <Avatar avatar={p.avatar} size={26} title={p.name} />
                <span>{p.name}</span>
              </div>
              <span className="summary-pts">{p.score} pts</span>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          {isHost ? (
            <button type="button" className="btn btn-success" onClick={onPlayAgain}>
              <RotateCcw size={16} />
              Play Again
            </button>
          ) : (
            <span className="count-badge">Waiting for host to start a new game</span>
          )}
          <button type="button" className="btn btn-ghost" onClick={onLeave}>
            <LogOut size={16} />
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}
