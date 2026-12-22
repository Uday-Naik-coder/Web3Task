import { useEffect, useState } from 'react';
import { Clock, EyeOff, LogOut, Volume2, VolumeX } from 'lucide-react';
import { useSocket } from '../context/SocketContext.jsx';

export default function GameHud({
  roomId,
  game,
  isDrawer,
  hasGuessed,
  secretWord,
  soundEnabled,
  onToggleSound,
  onLeave,
}) {
  const { getServerNow } = useSocket();
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    const update = () => {
      if (!game?.phaseEndsAt) {
        setSecondsLeft(0);
        return;
      }
      const ms = Math.max(0, game.phaseEndsAt - getServerNow());
      setSecondsLeft(Math.ceil(ms / 1000));
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [game?.phaseEndsAt, getServerNow]);

  const timerClass =
    game?.phase === 'drawing' && secondsLeft <= 10
      ? 'timer-badge danger'
      : game?.phase === 'drawing' && secondsLeft <= 20
        ? 'timer-badge warn'
        : 'timer-badge';

  let roleLabel = 'Waiting';
  let wordContent = <span>Get ready...</span>;

  if (game?.phase === 'choosing_word') {
    roleLabel = isDrawer ? 'Your turn' : 'Choosing word';
    wordContent = (
      <span className="hud-word-display secret">
        {isDrawer ? 'Pick a word to draw!' : `${game.drawerName || 'Drawer'} is choosing...`}
      </span>
    );
  } else if (game?.phase === 'drawing') {
    if (isDrawer) {
      roleLabel = 'Draw this word';
      wordContent = (
        <span className="hud-word-display secret">{secretWord || game.maskedWord}</span>
      );
    } else if (hasGuessed) {
      roleLabel = 'You guessed it!';
      wordContent = (
        <span className="hud-word-display secret">{secretWord || game.maskedWord}</span>
      );
    } else if (game.wordHidden) {
      roleLabel = 'Hidden word mode';
      wordContent = (
        <span className="hud-word-display hidden-mode">
          <EyeOff size={15} />
          No word preview until a hint reveals
        </span>
      );
    } else {
      roleLabel = 'Guess this word';
      wordContent = (
        <span className="hud-word-display">
          <span>{game.maskedWord || '_ _ _'}</span>
          {Array.isArray(game.wordLengths) && game.wordLengths.length > 0 && (
            <span className="word-lengths-tag">{game.wordLengths.join(' ')}</span>
          )}
        </span>
      );
    }
  } else if (game?.phase === 'round_end') {
    roleLabel = 'Round complete';
    wordContent = (
      <span className="hud-word-display secret">
        {game.lastRoundSummary?.word || game.maskedWord || 'Round ended'}
      </span>
    );
  } else if (game?.phase === 'game_over') {
    roleLabel = 'Game over';
    wordContent = <span className="hud-word-display secret">Final Results</span>;
  }

  return (
    <header className="studio-card game-hud">
      <div className="hud-left">
        <div className={timerClass} aria-label={`${secondsLeft} seconds remaining`}>
          <Clock size={16} />
          <span>{secondsLeft}s</span>
        </div>
        <div className="round-pill">
          Round {Math.max(1, game?.round || 1)} / {game?.totalRounds || 3}
        </div>
        <span className="count-badge" style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.08em' }}>
          {roomId}
        </span>
      </div>

      <div className="hud-center">
        <span className="hud-role-label">{roleLabel}</span>
        {wordContent}
      </div>

      <div className="hud-right">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onToggleSound}
          title={soundEnabled ? 'Mute sounds' : 'Unmute sounds'}
          aria-label={soundEnabled ? 'Mute sounds' : 'Unmute sounds'}
        >
          {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
          <LogOut size={15} />
          <span className="hide-xs">Leave</span>
        </button>
      </div>
    </header>
  );
}
