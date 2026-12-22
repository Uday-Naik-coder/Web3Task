import { Shuffle } from 'lucide-react';

export const AVATAR_COLORS = [
  '#ff6b6b',
  '#4ecdc4',
  '#ffd166',
  '#6c5ce7',
  '#00b894',
  '#ff8a5b',
  '#0984e3',
  '#fd79a8',
  '#55efc4',
  '#a29bfe',
  '#feca57',
  '#45aaf2',
];

export function randomAvatar() {
  return {
    color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    eyes: Math.floor(Math.random() * 5),
    mouth: Math.floor(Math.random() * 5),
  };
}

function renderEyes(style) {
  switch (style) {
    case 1: // happy arcs
      return (
        <>
          <path d="M29 41 Q34 35 39 41" fill="none" stroke="#1b2238" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M51 41 Q56 35 61 41" fill="none" stroke="#1b2238" strokeWidth="3.6" strokeLinecap="round" />
        </>
      );
    case 2: // wink
      return (
        <>
          <circle cx="34" cy="40" r="4.6" fill="#1b2238" />
          <circle cx="35.5" cy="38.2" r="1.6" fill="#fff" />
          <path d="M50 40 Q56 36 62 40" fill="none" stroke="#1b2238" strokeWidth="3.6" strokeLinecap="round" />
        </>
      );
    case 3: // sleepy/cool glasses vibe
      return (
        <>
          <rect x="26" y="34" width="15" height="10" rx="4" fill="#1b2238" />
          <rect x="49" y="34" width="15" height="10" rx="4" fill="#1b2238" />
          <line x1="41" y1="39" x2="49" y2="39" stroke="#1b2238" strokeWidth="3" />
          <circle cx="30" cy="37" r="1.3" fill="#fff" opacity="0.65" />
          <circle cx="53" cy="37" r="1.3" fill="#fff" opacity="0.65" />
        </>
      );
    case 4: // wide surprised
      return (
        <>
          <circle cx="34" cy="40" r="6.2" fill="#fff" stroke="#1b2238" strokeWidth="2.8" />
          <circle cx="34" cy="40" r="2.8" fill="#1b2238" />
          <circle cx="56" cy="40" r="6.2" fill="#fff" stroke="#1b2238" strokeWidth="2.8" />
          <circle cx="56" cy="40" r="2.8" fill="#1b2238" />
        </>
      );
    default: // classic sparkle eyes
      return (
        <>
          <circle cx="34" cy="40" r="4.8" fill="#1b2238" />
          <circle cx="35.6" cy="38.2" r="1.7" fill="#fff" />
          <circle cx="56" cy="40" r="4.8" fill="#1b2238" />
          <circle cx="57.6" cy="38.2" r="1.7" fill="#fff" />
        </>
      );
  }
}

function renderMouth(style) {
  switch (style) {
    case 1: // open grin
      return (
        <path
          d="M34 54 Q45 69 56 54 Z"
          fill="#1b2238"
          stroke="#1b2238"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      );
    case 2: // little o
      return <circle cx="45" cy="57" r="4.8" fill="#1b2238" />;
    case 3: // cheeky smirk
      return (
        <path
          d="M37 56 Q48 61 55 52"
          fill="none"
          stroke="#1b2238"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      );
    case 4: // wavy doodle smile
      return (
        <path
          d="M33 56 Q39 61 45 56 Q51 51 57 56"
          fill="none"
          stroke="#1b2238"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      );
    default: // warm smile
      return (
        <path
          d="M33 53 Q45 66 57 53"
          fill="none"
          stroke="#1b2238"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
      );
  }
}

export function Avatar({ avatar, size = 44, className = '', title = '' }) {
  const safe = avatar || { color: '#4ecdc4', eyes: 0, mouth: 0 };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 90 90"
      className={className}
      aria-label={title || 'Player avatar'}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <circle cx="45" cy="45" r="41" fill={safe.color || '#4ecdc4'} stroke="#1b2238" strokeWidth="5" />
      <circle cx="24" cy="51" r="4.8" fill="#ff9f9f" opacity="0.55" />
      <circle cx="66" cy="51" r="4.8" fill="#ff9f9f" opacity="0.55" />
      <path d="M24 27 Q35 16 54 18" fill="none" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" opacity="0.4" />
      {renderEyes(safe.eyes)}
      {renderMouth(safe.mouth)}
    </svg>
  );
}

export function AvatarCustomizer({ avatar, onChange }) {
  const cycle = (field) => {
    onChange({
      ...avatar,
      [field]: ((avatar[field] ?? 0) + 1) % 5,
    });
  };

  return (
    <div className="avatar-customizer">
      <div className="avatar-preview-wrap">
        <Avatar avatar={avatar} size={86} />
        <button
          type="button"
          className="avatar-shuffle-btn"
          onClick={() => onChange(randomAvatar())}
          title="Randomize avatar"
          aria-label="Randomize avatar"
        >
          <Shuffle size={15} />
        </button>
      </div>
      <div className="avatar-controls">
        <div className="avatar-color-row" role="radiogroup" aria-label="Avatar color">
          {AVATAR_COLORS.slice(0, 8).map((color) => (
            <button
              key={color}
              type="button"
              className={`avatar-swatch ${avatar.color === color ? 'active' : ''}`}
              style={{ backgroundColor: color }}
              onClick={() => onChange({ ...avatar, color })}
              aria-label={`Color ${color}`}
            />
          ))}
        </div>
        <div className="avatar-part-btns">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => cycle('eyes')}>
            Eyes #{(avatar.eyes ?? 0) + 1}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => cycle('mouth')}>
            Mouth #{(avatar.mouth ?? 0) + 1}
          </button>
        </div>
      </div>
    </div>
  );
}
