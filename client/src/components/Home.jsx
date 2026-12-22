import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2, Pencil, Plus, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { AvatarCustomizer, randomAvatar } from './Avatar.jsx';
import { loadStoredProfile, saveStoredProfile, useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export default function Home({ prefillCode = '', onJoined }) {
  const navigate = useNavigate();
  const { socket, connectionStatus } = useSocket();
  const { addToast } = useToast();

  const stored = loadStoredProfile();
  const [name, setName] = useState(stored?.name || '');
  const [avatar, setAvatar] = useState(stored?.avatar || randomAvatar);
  const [tab, setTab] = useState(prefillCode ? 'join' : 'create');
  const [roomCode, setRoomCode] = useState(prefillCode.toUpperCase());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const persistProfile = (cleanName) => {
    saveStoredProfile({ name: cleanName, avatar });
  };

  const handleCreate = (e) => {
    e.preventDefault();
    if (!socket || connectionStatus !== 'connected') {
      setError('Still connecting to the server. Please wait a second.');
      return;
    }
    const cleanName = name.trim() || 'Artist';
    setError('');
    setSubmitting(true);
    persistProfile(cleanName);

    socket.emit('create_room', { playerName: cleanName, avatar }, (res) => {
      setSubmitting(false);
      if (!res?.ok) {
        setError(res?.error?.message || 'Could not create room.');
        return;
      }
      addToast(`Private room ${res.roomId} created!`, 'success');
      navigate(`/room/${res.roomId}`, { state: { initialState: res.state } });
    });
  };

  const handleJoin = (e) => {
    e.preventDefault();
    if (!socket || connectionStatus !== 'connected') {
      setError('Still connecting to the server. Please wait a second.');
      return;
    }
    const code = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length !== 6) {
      setError('Enter a valid 6-character room code.');
      return;
    }
    const cleanName = name.trim() || 'Artist';
    setError('');
    setSubmitting(true);
    persistProfile(cleanName);

    socket.emit('join_room', { roomId: code, playerName: cleanName, avatar }, (res) => {
      setSubmitting(false);
      if (!res?.ok) {
        setError(res?.error?.message || 'Could not join room.');
        return;
      }
      addToast(`Joined room ${res.roomId}!`, 'success');
      if (onJoined) {
        onJoined(res.state);
      } else {
        navigate(`/room/${res.roomId}`, { state: { initialState: res.state } });
      }
    });
  };

  return (
    <main className="home-wrapper">
      <header className="brand-hero">
        <div className="brand-badge">
          <Sparkles size={14} />
          Private Rooms Only
        </div>
        <h1 className="brand-title">
          Doodle<span>Dash</span>
        </h1>
        <p className="brand-sub">Draw fast, guess clever, outscore your friends.</p>
      </header>

      <section className="studio-card home-card">
        <div className="home-card-top">
          <h2 style={{ fontSize: '1.25rem' }}>Jump In</h2>
          <div className="status-pill">
            <span className={`status-dot ${connectionStatus}`} />
            <span>
              {connectionStatus === 'connected'
                ? 'Online'
                : connectionStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Offline'}
            </span>
          </div>
        </div>

        <AvatarCustomizer avatar={avatar} onChange={setAvatar} />

        <div>
          <label className="form-label" htmlFor="player-name-input">
            Your Nickname
          </label>
          <input
            id="player-name-input"
            type="text"
            maxLength={20}
            className="input-field"
            placeholder="e.g. PixelPanda"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="nickname"
          />
        </div>

        <div className="mode-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={`mode-tab ${tab === 'create' ? 'active' : ''}`}
            onClick={() => {
              setTab('create');
              setError('');
            }}
          >
            <Plus size={17} />
            Create Room
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            className={`mode-tab ${tab === 'join' ? 'active' : ''}`}
            onClick={() => {
              setTab('join');
              setError('');
            }}
          >
            <Link2 size={17} />
            Join Room
          </button>
        </div>

        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}

        {tab === 'create' ? (
          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-soft)', fontWeight: 700 }}>
              Start a private room and share your 6-character code or invite link.
            </p>
            <button
              type="submit"
              className="btn btn-primary btn-lg"
              disabled={submitting || connectionStatus !== 'connected'}
            >
              <Pencil size={18} />
              {submitting ? 'Creating...' : 'Create Private Room'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label className="form-label" htmlFor="room-code-input">
                Room Code
              </label>
              <input
                id="room-code-input"
                type="text"
                maxLength={6}
                className="input-field code-input"
                placeholder="ABC123"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                autoComplete="off"
              />
            </div>
            <button
              type="submit"
              className="btn btn-success btn-lg"
              disabled={submitting || connectionStatus !== 'connected'}
            >
              <Users size={18} />
              {submitting ? 'Joining...' : 'Join Private Room'}
            </button>
          </form>
        )}
      </section>

      <div className="home-features">
        <span className="feature-chip">
          <Pencil size={13} /> Real-time canvas sync
        </span>
        <span className="feature-chip">
          <ShieldCheck size={13} /> Invite-code rooms
        </span>
        <span className="feature-chip">
          <Sparkles size={13} /> Normal &amp; Hidden modes
        </span>
      </div>
    </main>
  );
}
