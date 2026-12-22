import { Check, Copy, Crown, Link2, LogOut, Play, Settings, Users } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from './Avatar.jsx';
import { useToast } from '../context/ToastContext.jsx';

export default function Lobby({
  roomId,
  players,
  settings,
  isHost,
  selfId,
  onUpdateSettings,
  onStartGame,
  onLeave,
  starting,
}) {
  const { addToast } = useToast();
  const [copied, setCopied] = useState(null);

  const connectedCount = players.filter((p) => p.connected).length;
  const canStart = isHost && connectedCount >= 2 && !starting;

  const copyText = async (text, kind) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      addToast(kind === 'link' ? 'Invite link copied!' : 'Room code copied!', 'success', 2000);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      addToast('Copy failed — please copy manually.', 'warning');
    }
  };

  const inviteLink = `${window.location.origin}/room/${roomId}`;

  const handleChange = (key, rawValue) => {
    if (!isHost) return;
    const next = {
      ...settings,
      [key]: key === 'wordMode' ? rawValue : Number(rawValue),
    };
    onUpdateSettings(next);
  };

  return (
    <div className="lobby-wrapper">
      <header className="studio-card lobby-topbar">
        <div className="lobby-brand">
          <h1 style={{ fontSize: '1.65rem', color: 'var(--bg-deep)' }}>DoodleDash</h1>
          <span className="count-badge">Private Lobby</span>
        </div>

        <div className="lobby-code-group">
          <div className="room-code-pill" aria-label={`Room code ${roomId}`}>
            <span>{roomId}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => copyText(roomId, 'code')}
          >
            {copied === 'code' ? <Check size={15} /> : <Copy size={15} />}
            Code
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => copyText(inviteLink, 'link')}
          >
            {copied === 'link' ? <Check size={15} /> : <Link2 size={15} />}
            Invite Link
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
            <LogOut size={15} />
            Leave
          </button>
        </div>
      </header>

      <div className="lobby-grid">
        <section className="studio-card lobby-panel">
          <div className="panel-header">
            <h2>
              <Settings size={20} />
              Room Settings
            </h2>
            <span className="count-badge">{isHost ? 'You are host' : 'Host controls'}</span>
          </div>

          <div className="settings-grid">
            <div className="setting-item">
              <label className="form-label" htmlFor="set-maxPlayers">
                Max Players
              </label>
              <select
                id="set-maxPlayers"
                className="input-field"
                value={settings.maxPlayers}
                disabled={!isHost}
                onChange={(e) => handleChange('maxPlayers', e.target.value)}
              >
                {[2, 3, 4, 5, 6, 8, 10, 12, 16, 20].map((n) => (
                  <option key={n} value={n}>
                    {n} players
                  </option>
                ))}
              </select>
            </div>

            <div className="setting-item">
              <label className="form-label" htmlFor="set-rounds">
                Rounds
              </label>
              <select
                id="set-rounds"
                className="input-field"
                value={settings.rounds}
                disabled={!isHost}
                onChange={(e) => handleChange('rounds', e.target.value)}
              >
                {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} rounds
                  </option>
                ))}
              </select>
            </div>

            <div className="setting-item">
              <label className="form-label" htmlFor="set-drawTime">
                Draw Time
              </label>
              <select
                id="set-drawTime"
                className="input-field"
                value={settings.drawTime}
                disabled={!isHost}
                onChange={(e) => handleChange('drawTime', e.target.value)}
              >
                {[15, 30, 45, 60, 80, 90, 120, 150, 180, 240].map((n) => (
                  <option key={n} value={n}>
                    {n}s
                  </option>
                ))}
              </select>
            </div>

            <div className="setting-item">
              <label className="form-label" htmlFor="set-wordCount">
                Word Choices
              </label>
              <select
                id="set-wordCount"
                className="input-field"
                value={settings.wordCount}
                disabled={!isHost}
                onChange={(e) => handleChange('wordCount', e.target.value)}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'word' : 'words'}
                  </option>
                ))}
              </select>
            </div>

            <div className="setting-item">
              <label className="form-label" htmlFor="set-hints">
                Hints
              </label>
              <select
                id="set-hints"
                className="input-field"
                value={settings.hints}
                disabled={!isHost}
                onChange={(e) => handleChange('hints', e.target.value)}
              >
                <option value={0}>Disabled</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'hint' : 'hints'}
                  </option>
                ))}
              </select>
            </div>

            <div className="setting-item full">
              <span className="form-label">Word Mode</span>
              <div className="mode-choice-row">
                <button
                  type="button"
                  className={`mode-choice-btn ${settings.wordMode === 'normal' ? 'active' : ''}`}
                  disabled={!isHost}
                  onClick={() => handleChange('wordMode', 'normal')}
                >
                  <strong>Normal</strong>
                  <span>Shows underscores &amp; word length</span>
                </button>
                <button
                  type="button"
                  className={`mode-choice-btn ${settings.wordMode === 'hidden' ? 'active' : ''}`}
                  disabled={!isHost}
                  onClick={() => handleChange('wordMode', 'hidden')}
                >
                  <strong>Hidden</strong>
                  <span>No word shown until hints reveal</span>
                </button>
              </div>
            </div>
          </div>

          <div className="lobby-start-bar">
            {isHost ? (
              <>
                <button
                  type="button"
                  className="btn btn-success btn-lg"
                  disabled={!canStart}
                  onClick={onStartGame}
                >
                  <Play size={19} />
                  {starting ? 'Starting...' : 'Start Game'}
                </button>
                {connectedCount < 2 && (
                  <div className="waiting-note">
                    Share the invite link — need at least 2 players to start.
                  </div>
                )}
              </>
            ) : (
              <div className="waiting-note">Waiting for the host to start the game...</div>
            )}
          </div>
        </section>

        <section className="studio-card lobby-panel">
          <div className="panel-header">
            <h2>
              <Users size={20} />
              Players
            </h2>
            <span className="count-badge">
              {players.length} / {settings.maxPlayers}
            </span>
          </div>

          <div className="lobby-players-grid">
            {players.map((p) => (
              <div
                key={p.id}
                className={`lobby-player-card ${p.id === selfId ? 'is-self' : ''} ${!p.connected ? 'disconnected' : ''}`}
              >
                <Avatar avatar={p.avatar} size={56} title={p.name} />
                <div className="lobby-player-name">{p.name}</div>
                <div className="lobby-player-tags">
                  {p.isHost && (
                    <span className="mini-tag host">
                      <Crown size={10} /> Host
                    </span>
                  )}
                  {p.id === selfId && <span className="mini-tag you">You</span>}
                  {!p.connected && <span className="mini-tag offline">Reconnecting</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
