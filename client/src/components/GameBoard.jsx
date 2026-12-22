import GameHud from './GameHud.jsx';

export default function GameBoard({
  roomState,
  selfId,
  isDrawer,
  hasGuessed,
  secretWord,
  soundEnabled,
  onToggleSound,
  onLeave,
}) {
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
        <aside className="studio-card game-panel players-panel">
          <div className="players-panel-title">
            <span>Players</span>
            <span className="count-badge">{roomState.players.length}</span>
          </div>
          <div className="players-list">
            {roomState.players.map((p, idx) => (
              <div key={p.id} className="player-row">
                <span className="player-rank">#{idx + 1}</span>
                <div className="player-meta">
                  <div className="player-name-line">
                    <span className="player-name-text">{p.name}</span>
                  </div>
                  <div className="player-score-line">{p.score} pts</div>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="canvas-stage-wrap">
          <div className="canvas-card" style={{ display: 'grid', placeItems: 'center' }}>
            <p style={{ color: 'var(--ink-muted)', fontWeight: 700 }}>Drawing canvas loading...</p>
          </div>
        </section>

        <aside className="studio-card game-panel chat-panel">
          <div className="chat-header">
            <span>Chat &amp; Guesses</span>
          </div>
          <div className="chat-empty">Chat panel loading...</div>
        </aside>
      </div>
    </div>
  );
}
