/**
 * Subtle synthesized Web Audio tabletop sound effects (zero external assets).
 * Automatically respects user mute preference.
 */

let audioCtx = null;
let enabled = true;

function getCtx() {
  if (!enabled || typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setSoundEnabled(value) {
  enabled = Boolean(value);
}

export function isSoundEnabled() {
  return enabled;
}

function playTone(freq, duration, type = 'sine', gainPeak = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playSelectSound() {
  playTone(520, 0.06, 'triangle', 0.04);
}

export function playExpeditionSound() {
  playTone(440, 0.11, 'triangle', 0.06, 0);
  playTone(659.25, 0.14, 'sine', 0.06, 0.05);
}

export function playDiscardSound() {
  playTone(310, 0.09, 'triangle', 0.05, 0);
  playTone(240, 0.09, 'sine', 0.04, 0.04);
}

export function playDrawSound() {
  playTone(390, 0.07, 'sine', 0.045, 0);
  playTone(520, 0.08, 'triangle', 0.045, 0.04);
}

export function playBonusSound() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => playTone(n, 0.18, 'triangle', 0.07, i * 0.07));
}

export function playUndoSound() {
  playTone(460, 0.06, 'triangle', 0.045, 0);
  playTone(340, 0.07, 'sine', 0.04, 0.035);
}

export function playRoundEndSound() {
  const notes = [392.0, 493.88, 587.33, 783.99];
  notes.forEach((n, i) => playTone(n, 0.24, 'sine', 0.07, i * 0.09));
}
