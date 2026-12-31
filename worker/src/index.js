/**
 * Cloudflare Worker + Durable Object authoritative server for Sandbar (`worker/src/index.js`).
 *
 * One SQLite-backed Durable Object (`LostKittiesRoom`) per 4-character room code:
 * - Authoritative Sandbar rules engine & strict hidden-card redaction per WebSocket.
 * - Pre-draw undo support, 1- or 3-round matches, and optional AI opponent driven by DO Alarms.
 * - WebSocket Hibernation API + edge auto-response for keep-alive pings.
 * - Automatic idle room expiry so abandoned rooms free their code and storage.
 */

import {
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  ROOM_NOT_FOUND_MESSAGE,
  WS_CLOSE_ROOM_NOT_FOUND,
  normalizeRoomCode,
  randomRoomCode,
} from '../../src/mp/protocol.js';
import {
  IDLE_TTL_MS,
  LOBBY_IDLE_TTL_MS,
  applyRoomAction,
  cleanSpectatorName,
  createRoom,
  forfeitRoomMatch,
  joinSeat,
  leaveSeat,
  maybeAdvanceReady,
  needsBotMove,
  renameSeat,
  returnRoomToLobby,
  setSeatConnected,
  startRoomGame,
  stepRoomBot,
  toRoomView,
  updateConfig,
  validateCreateBody,
  voteNextRound,
  voteRematch,
} from '../../src/mp/room.js';

const ROOM_KEY = 'room';
const BOT_AT_KEY = 'botAt';
const EXPIRES_AT_KEY = 'expiresAt';
const BOT_DELAY_MS = 620;
const EXPIRY_SLACK_MS = 60 * 1000;

function isOriginAllowed(origin, allowedCsv) {
  if (!origin || !allowedCsv || allowedCsv.trim() === '*') return true;
  try {
    const parsed = new URL(origin);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]'
    ) {
      return true;
    }
  } catch {
    return false;
  }
  const rules = allowedCsv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const rule of rules) {
    if (rule === '*' || rule === origin) return true;
  }
  return false;
}

function corsHeaders(request, env) {
  const origin = request?.headers?.get('Origin');
  const allowed = env?.ALLOWED_ORIGINS;
  const allowOrigin =
    allowed && allowed.trim() !== '*' && origin && isOriginAllowed(origin, allowed)
      ? origin
      : '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(body, status = 200, request = null, env = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...(request ? corsHeaders(request, env) : { 'Access-Control-Allow-Origin': '*' }),
    },
  });
}

function makeWebSocketPair() {
  /* global WebSocketPair */
  return new WebSocketPair();
}

export class LostKittiesRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.room = null;
    this.botAt = undefined;
    this.expiresAt = undefined;
    /* global WebSocketRequestResponsePair */
    if (
      typeof WebSocketRequestResponsePair !== 'undefined' &&
      typeof ctx.setWebSocketAutoResponse === 'function'
    ) {
      ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}')
      );
    }
  }

  async loadRoom() {
    if (this.room) return this.room;
    const stored = await this.ctx.storage.get(ROOM_KEY);
    if (!stored) return null;
    this.room = stored;
    this.botAt = await this.ctx.storage.get(BOT_AT_KEY);
    this.expiresAt = await this.ctx.storage.get(EXPIRES_AT_KEY);
    if (this.expiresAt === undefined) await this.touch();
    return this.room;
  }

  async saveRoom(room) {
    this.room = room;
    await this.ctx.storage.put(ROOM_KEY, room);
  }

  async touch() {
    const ttl = this.room?.state ? IDLE_TTL_MS : LOBBY_IDLE_TTL_MS;
    const next = Date.now() + ttl;
    if (this.expiresAt !== undefined && Math.abs(next - this.expiresAt) < EXPIRY_SLACK_MS) return;
    this.expiresAt = next;
    await this.ctx.storage.put(EXPIRES_AT_KEY, next);
    await this.reschedule();
  }

  async reschedule() {
    const due = [this.botAt, this.expiresAt].filter((t) => typeof t === 'number');
    if (due.length > 0) {
      await this.ctx.storage.setAlarm(Math.min(...due));
    } else if (typeof this.ctx.storage.deleteAlarm === 'function') {
      await this.ctx.storage.deleteAlarm();
    }
  }

  async scheduleBot(room, exclude = null) {
    const hasViewers = this.liveSockets(exclude).length > 0;
    if (needsBotMove(room) && hasViewers) {
      this.botAt = Date.now() + BOT_DELAY_MS;
      await this.ctx.storage.put(BOT_AT_KEY, this.botAt);
    } else if (this.botAt !== undefined) {
      this.botAt = undefined;
      await this.ctx.storage.delete(BOT_AT_KEY);
    }
    await this.reschedule();
  }

  async expire() {
    this.room = null;
    this.botAt = undefined;
    this.expiresAt = undefined;
    if (typeof this.ctx.storage.deleteAll === 'function') {
      await this.ctx.storage.deleteAll();
    } else {
      await this.ctx.storage.delete(ROOM_KEY);
    }
    if (typeof this.ctx.storage.deleteAlarm === 'function') {
      await this.ctx.storage.deleteAlarm();
    }
    for (const ws of this.ctx.getWebSockets()) {
      this.rejectNotFound(ws);
    }
  }

  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already closed */
    }
  }

  rejectNotFound(ws) {
    this.send(ws, { type: 'error', message: ROOM_NOT_FOUND_MESSAGE, code: 'room_not_found' });
    try {
      ws.close(WS_CLOSE_ROOM_NOT_FOUND, 'Room not found');
    } catch {
      /* already closed */
    }
  }

  getAttachment(ws) {
    try {
      const att = ws.deserializeAttachment();
      if (att && typeof att === 'object') {
        return {
          seat: typeof att.seat === 'number' ? att.seat : null,
          token: typeof att.token === 'string' ? att.token : null,
          joined: Boolean(att.joined),
          name: typeof att.name === 'string' ? att.name : '',
        };
      }
    } catch {
      /* ignore attachment errors */
    }
    return { seat: null, token: null, joined: false, name: '' };
  }

  setAttachment(ws, patch) {
    try {
      ws.serializeAttachment({ ...this.getAttachment(ws), ...patch });
    } catch {
      /* socket already closed */
    }
  }

  liveSockets(exclude = null) {
    return this.ctx.getWebSockets().filter((ws) => ws !== exclude);
  }

  seatFor(room, att) {
    if (att.seat === null) return null;
    const s = room.seats[att.seat];
    if (!s || s.kind !== 'human' || !s.token) return null;
    if (att.token && att.token !== s.token) return null;
    return att.seat;
  }

  spectatorNames(room, exclude = null) {
    const names = [];
    for (const ws of this.liveSockets(exclude)) {
      const att = this.getAttachment(ws);
      if (att.joined && this.seatFor(room, att) === null) {
        names.push(att.name || 'Spectator');
      }
    }
    return names;
  }

  reconcileSockets(room) {
    for (const ws of this.liveSockets()) {
      const att = this.getAttachment(ws);
      if (att.seat !== null && this.seatFor(room, att) === null) {
        this.setAttachment(ws, { seat: null, token: null });
        this.send(ws, {
          type: 'notice',
          code: 'seat-removed',
          message: 'The host changed the seats, so you are now watching.',
        });
      }
    }
  }

  broadcast(room, exclude = null) {
    const spectators = this.spectatorNames(room, exclude);
    for (const ws of this.liveSockets(exclude)) {
      const seat = this.seatFor(room, this.getAttachment(ws));
      this.send(ws, {
        type: 'state',
        room: toRoomView(room, seat, { spectators }),
      });
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = normalizeRoomCode(url.searchParams.get('code') || '');

    if (request.method === 'POST' && url.pathname.endsWith('/init')) {
      if (!code) return jsonResponse({ error: 'Invalid room code.' }, 400, request, this.env);
      const existing = await this.ctx.storage.get(ROOM_KEY);
      if (existing) {
        return jsonResponse({ exists: true }, 409, request, this.env);
      }
      const body = await request.json().catch(() => ({}));
      const err = validateCreateBody(body);
      if (err) return jsonResponse({ error: err }, 400, request, this.env);
      const room = createRoom(code, {
        totalRounds: body?.totalRounds,
        seats: body?.seats,
      });
      await this.saveRoom(room);
      this.botAt = undefined;
      this.expiresAt = undefined;
      await this.touch();
      return jsonResponse({ code: room.code, room: toRoomView(room, null) }, 201, request, this.env);
    }

    const room = await this.loadRoom();

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = makeWebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ seat: null, token: null, joined: false, name: '' });
      if (!room) this.rejectNotFound(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (!room) {
      return jsonResponse(
        { exists: false, error: ROOM_NOT_FOUND_MESSAGE },
        404,
        request,
        this.env
      );
    }
    return jsonResponse({ exists: true, room: toRoomView(room, null) }, 200, request, this.env);
  }

  async webSocketMessage(ws, message) {
    let text;
    if (typeof message === 'string') {
      if (message.length > MAX_MESSAGE_BYTES) {
        this.send(ws, { type: 'error', message: 'Message too large.' });
        return;
      }
      text = message;
    } else if (message instanceof ArrayBuffer) {
      if (message.byteLength > MAX_MESSAGE_BYTES) {
        this.send(ws, { type: 'error', message: 'Message too large.' });
        return;
      }
      text = new TextDecoder().decode(message);
    } else {
      this.send(ws, { type: 'error', message: 'Unsupported message format.' });
      return;
    }

    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      this.send(ws, { type: 'error', message: 'Invalid JSON message.' });
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this.send(ws, { type: 'error', message: 'Malformed message.' });
      return;
    }

    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong' });
      return;
    }

    try {
      await this.handleMessage(ws, msg);
    } catch (err) {
      console.error('webSocketMessage failed', err);
      this.send(ws, { type: 'error', message: 'Server error.' });
    }
  }

  async handleMessage(ws, msg) {
    const room = await this.loadRoom();
    if (!room) {
      this.rejectNotFound(ws);
      return;
    }

    const att = this.getAttachment(ws);

    if (msg.type === 'join') {
      const currentSeat = this.seatFor(room, att);
      if (currentSeat !== null) {
        this.send(ws, { type: 'error', message: 'This connection already holds a seat.' });
        return;
      }
      const name = typeof msg.name === 'string' ? msg.name : '';
      const joined = joinSeat(room, {
        name,
        token: typeof msg.token === 'string' ? msg.token : undefined,
        seat: Number.isInteger(msg.seat) ? msg.seat : undefined,
        spectate: Boolean(msg.spectate),
      });
      const displayName =
        joined.seat !== null ? room.seats[joined.seat].name : cleanSpectatorName(name);
      this.setAttachment(ws, {
        seat: joined.seat,
        token: joined.token,
        joined: true,
        name: displayName,
      });
      await this.saveRoom(room);
      await this.touch();

      const spectators = this.spectatorNames(room);
      this.send(ws, {
        type: 'welcome',
        protocolVersion: PROTOCOL_VERSION,
        seat: joined.seat,
        token: joined.token,
        seatLost: joined.seatLost,
        room: toRoomView(room, joined.seat, { spectators }),
      });
      this.broadcast(room);
      await this.scheduleBot(room);
      return;
    }

    const seat = this.seatFor(room, att);
    let err = null;

    switch (msg.type) {
      case 'config':
        err = updateConfig(room, seat, {
          totalRounds: msg.totalRounds,
          seats: msg.seats,
        });
        if (!err) this.reconcileSockets(room);
        break;

      case 'rename':
        err = renameSeat(room, seat, msg.name);
        if (!err && seat !== null) {
          this.setAttachment(ws, { name: room.seats[seat].name });
        }
        break;

      case 'start':
        err = startRoomGame(room, seat);
        break;

      case 'action':
        err = applyRoomAction(room, seat, msg.action);
        break;

      case 'next-round':
        err = voteNextRound(room, seat, {
          ready: msg.ready !== false,
          force: Boolean(msg.force),
        });
        break;

      case 'rematch':
        err = voteRematch(room, seat, {
          ready: msg.ready !== false,
          force: Boolean(msg.force),
        });
        break;

      case 'forfeit':
        err = forfeitRoomMatch(room, seat);
        break;

      case 'lobby':
        err = returnRoomToLobby(room, seat);
        break;

      case 'leave':
        err = leaveSeat(room, seat);
        if (!err) {
          for (const other of this.liveSockets()) {
            if (this.getAttachment(other).seat === seat) {
              this.setAttachment(other, { seat: null, token: null });
            }
          }
          maybeAdvanceReady(room);
        }
        break;

      default:
        err = `Unknown message type: ${msg.type}`;
        break;
    }

    if (err) {
      this.send(ws, { type: 'error', message: err });
      return;
    }

    await this.saveRoom(room);
    await this.touch();
    this.broadcast(room);
    await this.scheduleBot(room);
  }

  async webSocketClose(ws) {
    try {
      const att = this.getAttachment(ws);
      const room = await this.loadRoom();
      if (!room) return;

      let changed = false;
      const seat = this.seatFor(room, att);
      if (seat !== null) {
        const stillHere = this.liveSockets(ws).some(
          (other) => this.seatFor(room, this.getAttachment(other)) === seat
        );
        if (!stillHere && setSeatConnected(room, seat, false)) {
          maybeAdvanceReady(room);
          changed = true;
        }
      }
      if (changed) {
        await this.saveRoom(room);
        this.broadcast(room, ws);
      } else if (att.joined && seat === null) {
        this.broadcast(room, ws);
      }
      await this.scheduleBot(room, ws);
    } catch (err) {
      console.error('webSocketClose failed', err);
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    const room = await this.loadRoom();
    if (!room) {
      if (typeof this.ctx.storage.deleteAll === 'function') await this.ctx.storage.deleteAll();
      if (typeof this.ctx.storage.deleteAlarm === 'function') await this.ctx.storage.deleteAlarm();
      return;
    }

    const now = Date.now();
    if (this.expiresAt !== undefined && now >= this.expiresAt) {
      await this.expire();
      return;
    }

    if (this.botAt !== undefined && now >= this.botAt - 25) {
      if (needsBotMove(room) && this.liveSockets().length > 0) {
        try {
          const moved = stepRoomBot(room);
          if (moved) {
            await this.saveRoom(room);
            await this.touch();
            this.broadcast(room);
            await this.scheduleBot(room);
            return;
          }
        } catch (err) {
          console.error('bot step failed', err);
          for (const ws of this.liveSockets()) {
            this.send(ws, { type: 'error', message: `AI error: ${err?.message || 'unknown'}` });
          }
        }
      }
      this.botAt = undefined;
      await this.ctx.storage.delete(BOT_AT_KEY);
    }

    await this.reschedule();
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const origin = request.headers.get('Origin');
    if (origin && env?.ALLOWED_ORIGINS && !isOriginAllowed(origin, env.ALLOWED_ORIGINS)) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, request, env);
    }

    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);

    // POST /api/rooms — allocate a fresh 4-char room code and initialize its Durable Object.
    if (request.method === 'POST' && parts.length === 2 && parts[0] === 'api' && parts[1] === 'rooms') {
      const bodyText = await request.text();
      if (bodyText.length > MAX_MESSAGE_BYTES) {
        return jsonResponse({ error: 'Request body too large.' }, 413, request, env);
      }
      let body = {};
      if (bodyText.trim()) {
        try {
          body = JSON.parse(bodyText);
        } catch {
          return jsonResponse({ error: 'Invalid request body.' }, 400, request, env);
        }
      }
      const err = validateCreateBody(body);
      if (err) return jsonResponse({ error: err }, 400, request, env);

      for (let attempt = 0; attempt < 6; attempt++) {
        const code = randomRoomCode(4);
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const res = await stub.fetch(
          new Request(`https://room.internal/init?code=${code}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        );
        if (res.status !== 409) {
          const data = await res.text();
          return new Response(data, {
            status: res.status,
            headers: { 'Content-Type': 'application/json', ...corsHeaders(request, env) },
          });
        }
      }
      return jsonResponse({ error: 'Could not allocate a room code. Please try again.' }, 503, request, env);
    }

    // GET /api/rooms/:code or GET /api/rooms/:code/ws
    if (parts[0] === 'api' && parts[1] === 'rooms' && parts[2]) {
      const code = normalizeRoomCode(parts[2]);
      if (!code) {
        return jsonResponse({ error: 'Invalid room code.' }, 400, request, env);
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const fwd = new URL(request.url);
      fwd.searchParams.set('code', code);
      return stub.fetch(new Request(fwd.toString(), request));
    }

    return jsonResponse({ ok: true, service: 'lost-kitties-mp' }, 200, request, env);
  },
};
