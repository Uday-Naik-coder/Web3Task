import { Check, Crown, Pencil, WifiOff } from 'lucide-react';
import { Avatar } from './Avatar.jsx';

export default function Leaderboard({ players, drawerId, selfId }) {
  const ranked = [...players].sort((a, b) => b.score - a.score);

  return (
    <aside className="studio-card game-panel players-panel" aria-label="Players leaderboard">
      <div className="players-panel-title">
        <span>Players</span>
        <span className="count-badge">{players.length}</span>
      </div>

      <div className="players-list">
        {ranked.map((player, index) => {
          const isDrawer = player.id === drawerId;
          const isSelf = player.id === selfId;
          const classes = [
            'player-row',
            isDrawer ? 'is-drawer' : '',
            !isDrawer && player.hasGuessed ? 'has-guessed' : '',
            isSelf ? 'is-self' : '',
            !player.connected ? 'disconnected' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div key={player.id} className={classes}>
              <span className={`player-rank ${index === 0 ? 'top1' : ''}`}>#{index + 1}</span>
              <Avatar avatar={player.avatar} size={34} title={player.name} />
              <div className="player-meta">
                <div className="player-name-line">
                  {player.isHost && (
                    <Crown size={12} color="#f59f00" fill="#fcc419" aria-label="Host" />
                  )}
                  <span className="player-name-text">
                    {player.name}
                    {isSelf ? ' (you)' : ''}
                  </span>
                </div>
                <div className="player-score-line">
                  <span>{player.score} pts</span>
                  {player.roundScore > 0 && (
                    <span className="round-delta-pill">+{player.roundScore}</span>
                  )}
                </div>
              </div>
              {!player.connected ? (
                <span className="player-status-icon" title="Disconnected — waiting to rejoin">
                  <WifiOff size={14} color="#c92a2a" />
                </span>
              ) : isDrawer ? (
                <span className="player-status-icon drawing" title="Drawing now">
                  <Pencil size={13} />
                </span>
              ) : player.hasGuessed ? (
                <span className="player-status-icon guessed" title="Guessed correctly">
                  <Check size={14} />
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
