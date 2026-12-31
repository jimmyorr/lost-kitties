/**
 * Counts games, online rooms, setting changes and rules opens: with Google Analytics on the live
 * website, and with Firebase Analytics in the iOS app. Does nothing locally, in tests, or when blocked.
 * Never send names players type or room codes: the privacy policy says we don't.
 */
import { GAME_MODES, PHASES } from '../game/constants.js';
import { getMatchWinner } from '../game/engine.js';
import { isNative, logNativeEvent } from './native.js';

/** The website's Google Analytics ID (G-…). While it is empty, the website sends nothing. */
export const GA_MEASUREMENT_ID = 'G-VSN5F6HS4K';

let matchStartedAt = null;

function isLiveSite() {
  return (
    !isNative &&
    typeof window !== 'undefined' &&
    !/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|)$/.test(window.location.hostname)
  );
}

/** The page's address as analytics may see it: an online room's address holds the code that lets people in. */
export function addressWithoutRoom(href) {
  const url = new URL(href);
  url.searchParams.delete('room');
  url.hash = '';
  return url.toString();
}

/** Load Google's script on the live website, once the page has a connection. */
export function initAnalytics(id = GA_MEASUREMENT_ID) {
  if (!id || !isLiveSite() || window.gtag) return;
  window.dataLayer = window.dataLayer || [];
  // Google's script only reads commands pushed as the `arguments` object and ignores plain arrays.
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());
  window.gtag('config', id, { page_location: addressWithoutRoom(window.location.href) });

  const loadScript = () => {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
    script.onerror = () => script.remove();
    document.head.appendChild(script);
  };
  if (navigator.onLine === false) window.addEventListener('online', loadScript, { once: true });
  else loadScript();
}

export function trackEvent(name, params = {}) {
  if (isNative) logNativeEvent(name, params);
  else if (isLiveSite() && typeof window.gtag === 'function') window.gtag('event', name, params);
}

/** What both match events say about a match. `room` is set for online matches. */
export function describeMatch(state, room = null) {
  const params = {
    mode: room ? 'online' : state.mode,
    opponent: state.players.some((p) => p.isAI) ? 'ai' : 'human',
    total_rounds: state.totalRounds,
  };
  if (!room && state.mode === GAME_MODES.AI) params.difficulty = state.difficulty;
  return params;
}

/** How the match went for this player. Null when two people share the device. */
export function matchResult(state, room = null) {
  if (!room && state.mode === GAME_MODES.PASS_AND_PLAY) return null;
  const seat = room ? room.mySeat : 0;
  const winner = getMatchWinner(state);
  if (winner === null) return 'tie';
  return winner === seat ? 'win' : 'loss';
}

export function trackMatchStart(state, room = null) {
  matchStartedAt = Date.now();
  trackEvent('game_start', describeMatch(state, room));
}

/** Call after every finished round: only the end of a match counts. */
export function trackMatchEnd(state, room = null) {
  if (state.phase !== PHASES.MATCH_OVER) return;
  const params = describeMatch(state, room);
  const result = matchResult(state, room);
  if (result) params.result = result;
  // Unknown for a match resumed after the page was closed
  if (matchStartedAt !== null) params.duration_sec = Math.round((Date.now() - matchStartedAt) / 1000);
  matchStartedAt = null;
  trackEvent('game_end', params);
}

/**
 * Counts an online match from one room update to the next. Someone who reconnects to a match
 * already under way, or only watches, doesn't count.
 */
export function trackRoomUpdate(prevRoom, nextRoom) {
  if (!prevRoom || !nextRoom.state || nextRoom.mySeat === null) return;
  const wasOver = !prevRoom.state || prevRoom.state.phase === PHASES.MATCH_OVER;
  const isOver = nextRoom.state.phase === PHASES.MATCH_OVER;
  if (wasOver && !isOver) trackMatchStart(nextRoom.state, nextRoom);
  else if (!wasOver && isOver) trackMatchEnd(nextRoom.state, nextRoom);
}

export function trackRoom(action) {
  trackEvent('multiplayer_room', { action });
}

export function trackSetting(setting, value) {
  trackEvent('settings_change', { setting, setting_value: String(value) });
}

export function trackRulesOpen(inGame) {
  trackEvent('rules_open', { in_game: String(inGame) });
}
