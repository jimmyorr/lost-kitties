/**
 * Shared Multiplayer Protocol Helpers (`src/mp/protocol.js`).
 *
 * Pure, runtime-agnostic ES module shared across the Cloudflare Worker / Durable Object,
 * browser client, and Node.js test suite.
 */

/** Short, unambiguous room code alphabet (omits 0/O and 1/I). */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const MAX_MESSAGE_BYTES = 16 * 1024;

/**
 * Bump whenever the rules engine or wire format changes in a way old clients would misread.
 * The server reports it in `welcome`; a client with a different value asks the player to reload.
 */
export const PROTOCOL_VERSION = 1;

/** WebSocket close code sent when the room does not exist (never created or expired). */
export const WS_CLOSE_ROOM_NOT_FOUND = 4404;
export const ROOM_NOT_FOUND_MESSAGE = 'Room not found.';

export function randomRoomCode(length = 4) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length >= 3 && clean.length <= 12 ? clean : null;
}

export function randomToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 10)}`;
}
