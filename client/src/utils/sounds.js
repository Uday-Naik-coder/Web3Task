let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration = 0.12, type = 'sine', volume = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sounds = {
  correct() {
    playTone(523.25, 0.11, 'triangle', 0.1, 0);
    playTone(659.25, 0.12, 'triangle', 0.1, 0.09);
    playTone(783.99, 0.2, 'triangle', 0.11, 0.18);
  },
  roundStart() {
    playTone(440, 0.12, 'sine', 0.07, 0);
    playTone(554.37, 0.14, 'sine', 0.08, 0.1);
  },
  roundEnd() {
    playTone(523.25, 0.13, 'triangle', 0.07, 0);
    playTone(392, 0.2, 'triangle', 0.07, 0.12);
  },
  closeGuess() {
    playTone(493.88, 0.09, 'sine', 0.06, 0);
  },
  gameOver() {
    playTone(523.25, 0.13, 'triangle', 0.1, 0);
    playTone(659.25, 0.13, 'triangle', 0.1, 0.11);
    playTone(783.99, 0.15, 'triangle', 0.1, 0.22);
    playTone(1046.5, 0.35, 'triangle', 0.12, 0.34);
  },
};
