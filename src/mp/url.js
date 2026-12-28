import { normalizeRoomCode } from './protocol.js';

/** Hostnames of a local dev server, the only place a `server=` multiplayer override is honored. */
export function isLocalDevHost(hostname = '') {
  const h = String(hostname).trim().toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
}

/**
 * Extract an online room invite (`?room=ABCD` or `#room=ABCD`).
 * A `server` override is only honored on local dev hosts so invite links on the live site
 * never redirect players to another server.
 */
export function parseRoomLink(hash = '', search = '', hostname = '') {
  const q = new URLSearchParams(String(search).replace(/^\?/, ''));
  const h = new URLSearchParams(String(hash).replace(/^[#/?]+/, ''));
  const rawRoom = h.get('room') ?? q.get('room') ?? '';
  const room = normalizeRoomCode(rawRoom);
  if (!room) return null;
  const server = isLocalDevHost(hostname) ? (h.get('server') ?? q.get('server') ?? '').trim() : '';
  return server ? { room, server } : { room };
}

/**
 * Read a local-dev-only `?server=` override even when not opening an invite link.
 */
export function parseDevServerOverride(hash = '', search = '', hostname = '') {
  if (!isLocalDevHost(hostname)) return '';
  const q = new URLSearchParams(String(search).replace(/^\?/, ''));
  const h = new URLSearchParams(String(hash).replace(/^[#/?]+/, ''));
  return (h.get('server') ?? q.get('server') ?? '').trim();
}

/**
 * Build a shareable invite URL for a room code (preserving `?server=` on local dev hosts).
 */
export function buildInviteUrl(code, loc = typeof window !== 'undefined' ? window.location : null) {
  if (!loc) return `?room=${encodeURIComponent(code)}`;
  const url = new URL(loc.href);
  const devServer = parseDevServerOverride(url.hash, url.search, url.hostname);
  url.hash = '';
  url.search = '';
  url.searchParams.set('room', code);
  if (devServer) url.searchParams.set('server', devServer);
  return url.toString();
}
