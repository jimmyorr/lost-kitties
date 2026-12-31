/**
 * Authoritative 2-Player Online Room State Machine (`src/mp/room.js`).
 *
 * Pure ES module with zero DOM or Cloudflare runtime dependencies:
 * - Manages lobby seats (Seat 1 host + Seat 2 human or AI), seat tokens for seamless
 *   reconnection, and spectator mode.
 * - Executes all gameplay mutations through the authoritative Sandbar engine
 *   (including pre-draw undo) and produces strictly per-viewer redacted states so
 *   deck order and opponents' hands never cross the wire.
 * - Runs identically inside a Cloudflare Durable Object and in Node.js unit tests.
 */

import {
  AI_DIFFICULTIES,
  GAME_MODES,
  PHASES,
  SUIT_IDS,
  getAIPlayerName,
  normalizeDifficulty,
} from '../game/constants.js';
import {
  canUndoPlay,
  createMatch,
  discardCard,
  drawFromDeck,
  drawFromDiscard,
  forfeitMatch,
  playCardToExpedition,
  startNextRound,
  undoPlay,
} from '../game/engine.js';
import { chooseAIDraw, chooseAIPlay } from '../game/ai.js';
import { randomToken } from './protocol.js';

/** Rooms with no messages or moves for this long are deleted (their code becomes reusable). */
export const IDLE_TTL_MS = 48 * 60 * 60 * 1000;
export const LOBBY_IDLE_TTL_MS = 2 * 60 * 60 * 1000;

const MAX_NAME = 20;
const VALID_ROUNDS = new Set([1, 3]);
const VALID_DIFFICULTIES = new Set(Object.values(AI_DIFFICULTIES));

function asName(raw) {
  return typeof raw === 'string' ? raw.trim().slice(0, MAX_NAME) : '';
}

export function cleanHumanName(raw, fallback) {
  const trimmed = asName(raw);
  return !trimmed || trimmed.toLowerCase() === 'you' ? fallback : trimmed;
}

export function cleanSpectatorName(raw) {
  return asName(raw) || 'Spectator';
}

function uniqueSeatName(room, seatIndex, raw) {
  const base = cleanHumanName(raw, `Player ${seatIndex + 1}`);
  const taken = new Set(
    room.seats
      .filter((s, i) => i !== seatIndex && (s.kind === 'bot' || s.token !== null))
      .map((s) => s.name.toLowerCase())
  );
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; n <= 9; n++) {
    const suffix = ` (${n})`;
    const candidate = `${base.slice(0, MAX_NAME - suffix.length)}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `Player ${seatIndex + 1}`;
}

export function validateSeatConfigs(seats) {
  if (!Array.isArray(seats) || seats.length !== 2) {
    return 'Sandbar rooms require exactly 2 seats.';
  }
  for (const s of seats) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return 'Invalid seats.';
    if (s.kind !== 'human' && s.kind !== 'bot') return 'Invalid seats.';
    if (s.name !== undefined && s.name !== null && typeof s.name !== 'string') return 'Invalid seats.';
    if (s.kind === 'bot' && s.difficulty !== undefined && !VALID_DIFFICULTIES.has(s.difficulty)) {
      return 'Invalid AI difficulty.';
    }
  }
  if (seats[0].kind !== 'human') return 'Seat 1 must remain human (host).';
  return null;
}

export function validateCreateBody(body) {
  if (body === null || body === undefined) return null;
  if (typeof body !== 'object' || Array.isArray(body)) return 'Invalid request body.';
  if (body.totalRounds !== undefined && !VALID_ROUNDS.has(Number(body.totalRounds))) {
    return 'Rounds must be 1 or 3.';
  }
  if (body.seats !== undefined) return validateSeatConfigs(body.seats);
  return null;
}

function makeSeat(cfg, index) {
  if (cfg?.kind === 'bot') {
    const difficulty = normalizeDifficulty(cfg.difficulty || AI_DIFFICULTIES.MEDIUM);
    return {
      kind: 'bot',
      difficulty,
      name: asName(cfg.name) || getAIPlayerName(difficulty),
      token: null,
      connected: true,
    };
  }
  return {
    kind: 'human',
    name: cleanHumanName(cfg?.name, `Player ${index + 1}`),
    token: null,
    connected: false,
  };
}

/**
 * Create a fresh 2-player lobby room ready for Durable Object storage.
 */
export function createRoom(code, opts = {}) {
  const totalRounds = VALID_ROUNDS.has(Number(opts.totalRounds)) ? Number(opts.totalRounds) : 3;
  const spec =
    opts.seats !== undefined && validateSeatConfigs(opts.seats) === null
      ? opts.seats
      : [{ kind: 'human' }, { kind: 'human' }];
  const now = Date.now();
  return {
    version: 1,
    code,
    totalRounds,
    seats: spec.map((cfg, i) => makeSeat(cfg, i)),
    state: null,
    readyVotes: [],
    startingPlayer: 0,
    seq: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function canStartRoom(room) {
  if (!room || room.state !== null) return false;
  if (!Array.isArray(room.seats) || room.seats.length !== 2) return false;
  return room.seats.every((s) => s.kind === 'bot' || s.token !== null);
}

/**
 * Join a client to a room:
 * 1. If `token` matches an existing human seat, reclaim it (reconnect / reload).
 * 2. Otherwise, if in lobby and an open human seat exists (and not spectating), claim it.
 * 3. Otherwise join as a read-only spectator (`seat: null`).
 */
export function joinSeat(room, opts = {}) {
  const rawName = typeof opts.name === 'string' ? opts.name : '';
  const token = typeof opts.token === 'string' && opts.token ? opts.token : null;
  const spectate = Boolean(opts.spectate);

  if (token) {
    const existing = room.seats.findIndex((s) => s.kind === 'human' && s.token === token);
    if (existing >= 0) {
      room.seats[existing].connected = true;
      if (!room.state && asName(rawName)) {
        room.seats[existing].name = uniqueSeatName(room, existing, rawName);
      }
      room.updatedAt = Date.now();
      return { seat: existing, token: room.seats[existing].token, reclaimed: true, seatLost: false };
    }
  }

  if (!room.state && !spectate && !token) {
    const wanted = Number.isInteger(opts.seat) ? opts.seat : -1;
    const preferred =
      wanted >= 0 && room.seats[wanted]?.kind === 'human' && !room.seats[wanted].token
        ? wanted
        : room.seats.findIndex((s) => s.kind === 'human' && !s.token);
    if (preferred >= 0) {
      const minted = randomToken();
      room.seats[preferred].token = minted;
      room.seats[preferred].name = uniqueSeatName(room, preferred, rawName);
      room.seats[preferred].connected = true;
      room.seq += 1;
      room.updatedAt = Date.now();
      return { seat: preferred, token: minted, reclaimed: false, seatLost: false };
    }
  }

  return { seat: null, token: null, reclaimed: false, seatLost: Boolean(token) };
}

export function setSeatConnected(room, seat, connected) {
  if (seat === null || seat === undefined) return false;
  const s = room.seats[seat];
  if (!s || s.kind !== 'human') return false;
  if (s.connected === connected) return false;
  s.connected = connected;
  room.updatedAt = Date.now();
  return true;
}

export function leaveSeat(room, seat) {
  if (seat === null || seat === undefined || !room.seats[seat] || room.seats[seat].kind !== 'human') {
    return 'Not seated.';
  }
  if (room.state) {
    if (room.state.phase === PHASES.MATCH_OVER || room.state.phase === PHASES.ROUND_OVER) {
      room.seats[seat].connected = false;
      room.readyVotes = (room.readyVotes || []).filter((i) => i !== seat);
      room.seq += 1;
      room.updatedAt = Date.now();
      return null;
    }
    return 'Cannot vacate a seat while a match is in progress.';
  }
  if (seat === 0) return 'The host cannot vacate seat 1.';
  room.seats[seat].token = null;
  room.seats[seat].connected = false;
  room.seats[seat].name = `Player ${seat + 1}`;
  room.seq += 1;
  room.updatedAt = Date.now();
  return null;
}

export function renameSeat(room, seat, name) {
  if (seat === null || seat === undefined || !room.seats[seat] || room.seats[seat].kind !== 'human') {
    return 'Not seated.';
  }
  if (room.state) return 'Cannot rename after the game starts.';
  room.seats[seat].name = uniqueSeatName(room, seat, name);
  room.seq += 1;
  room.updatedAt = Date.now();
  return null;
}

export function updateConfig(room, seat, patch = {}) {
  if (seat !== 0) return 'Only the host can change room settings.';
  if (room.state) return 'Cannot change settings after the game starts.';

  if (patch.totalRounds !== undefined && !VALID_ROUNDS.has(Number(patch.totalRounds))) {
    return 'Rounds must be 1 or 3.';
  }
  if (patch.seats !== undefined) {
    const err = validateSeatConfigs(patch.seats);
    if (err) return err;
  }

  if (patch.totalRounds !== undefined) {
    room.totalRounds = Number(patch.totalRounds);
  }
  if (patch.seats !== undefined) {
    room.seats = patch.seats.map((cfg, i) => {
      const prev = room.seats[i];
      if (cfg.kind === 'human' && prev?.kind === 'human') {
        return {
          ...prev,
          name: asName(cfg.name) ? cleanHumanName(cfg.name, prev.name) : prev.name,
        };
      }
      return makeSeat(cfg, i);
    });
  }

  room.seq += 1;
  room.updatedAt = Date.now();
  return null;
}

function startFreshMatch(room, rng = Math.random) {
  const hasBot = room.seats[1].kind === 'bot';
  const difficulty = hasBot
    ? normalizeDifficulty(room.seats[1].difficulty || AI_DIFFICULTIES.MEDIUM)
    : AI_DIFFICULTIES.MEDIUM;
  const playerNames = room.seats.map((s) => s.name);

  let match = createMatch(
    {
      mode: hasBot ? GAME_MODES.AI : GAME_MODES.PASS_AND_PLAY,
      difficulty,
      totalRounds: room.totalRounds,
      playerNames,
    },
    rng
  );

  // Online mode never uses pass-and-play curtains; each player sees their own screen.
  match = {
    ...match,
    startingPlayer: room.startingPlayer % 2,
    activePlayer: room.startingPlayer % 2,
    awaitingPass: false,
    players: match.players.map((p, idx) => ({
      ...p,
      name: room.seats[idx].name,
      isAI: room.seats[idx].kind === 'bot',
    })),
  };

  if (match.lastAction?.type === 'deal') {
    const starterName = match.players[match.startingPlayer].name;
    match = {
      ...match,
      lastAction: {
        ...match.lastAction,
        text: `Round 1 dealt — ${starterName} goes first.`,
      },
    };
  }

  room.state = match;
  room.readyVotes = [];
  room.seq += 1;
  room.updatedAt = Date.now();
  return null;
}

export function startRoomGame(room, seat, rng = Math.random) {
  if (seat !== 0) return 'Only the host can start the game.';
  if (room.state) return 'Game has already started.';
  if (!canStartRoom(room)) return 'Waiting for all human seats to be filled.';
  return startFreshMatch(room, rng);
}

/** Connected human seats whose ready vote we wait for between rounds or on rematch. */
export function readyVoters(room) {
  return room.seats
    .map((s, i) => (s.kind === 'human' && s.token && s.connected ? i : -1))
    .filter((i) => i >= 0);
}

/**
 * Advance to the next round or rematch once every connected human is ready.
 */
export function maybeAdvanceReady(room, rng = Math.random) {
  if (!room.state) return false;
  const phase = room.state.phase;
  if (phase !== PHASES.ROUND_OVER && phase !== PHASES.MATCH_OVER) return false;
  const votes = room.readyVotes || [];
  const voters = readyVoters(room);
  if (votes.length === 0 || voters.length === 0) return false;
  if (!voters.every((i) => votes.includes(i))) return false;

  if (phase === PHASES.ROUND_OVER) {
    const next = startNextRound(room.state, rng, 'suit');
    room.state = { ...next, awaitingPass: false };
    room.readyVotes = [];
    room.seq += 1;
    room.updatedAt = Date.now();
    return true;
  }

  room.startingPlayer = (room.startingPlayer + 1) % 2;
  startFreshMatch(room, rng);
  return true;
}

export function voteNextRound(room, seat, opts = {}, rng = Math.random) {
  if (seat === null || seat === undefined || room.seats[seat]?.kind !== 'human') {
    return 'Only seated players can advance the round.';
  }
  if (!room.state || room.state.phase !== PHASES.ROUND_OVER) {
    return 'Round is not finished yet.';
  }
  if (opts.force) {
    if (seat !== 0) return 'Only the host can start early.';
    const next = startNextRound(room.state, rng, 'suit');
    room.state = { ...next, awaitingPass: false };
    room.readyVotes = [];
    room.seq += 1;
    room.updatedAt = Date.now();
    return null;
  }
  const ready = opts.ready !== false;
  const votes = new Set(room.readyVotes || []);
  if (ready) votes.add(seat);
  else votes.delete(seat);
  room.readyVotes = [...votes].sort((a, b) => a - b);
  room.seq += 1;
  room.updatedAt = Date.now();
  maybeAdvanceReady(room, rng);
  return null;
}

export function voteRematch(room, seat, opts = {}, rng = Math.random) {
  if (seat === null || seat === undefined || room.seats[seat]?.kind !== 'human') {
    return 'Only seated players can start a rematch.';
  }
  if (!room.state || room.state.phase !== PHASES.MATCH_OVER) {
    return 'Match is not finished yet.';
  }
  if (opts.force) {
    if (seat !== 0) return 'Only the host can start early.';
    room.startingPlayer = (room.startingPlayer + 1) % 2;
    return startFreshMatch(room, rng);
  }
  const ready = opts.ready !== false;
  const votes = new Set(room.readyVotes || []);
  if (ready) votes.add(seat);
  else votes.delete(seat);
  room.readyVotes = [...votes].sort((a, b) => a - b);
  room.seq += 1;
  room.updatedAt = Date.now();
  maybeAdvanceReady(room, rng);
  return null;
}

/** End the match as a loss for `seat`, on either player's turn or between rounds. */
export function forfeitRoomMatch(room, seat) {
  if (seat === null || seat === undefined || room.seats[seat]?.kind !== 'human') {
    return 'Only seated players can forfeit.';
  }
  if (!room.state) return 'Game has not started yet.';
  if (room.state.phase === PHASES.MATCH_OVER) return 'Match is already over.';
  room.state = forfeitMatch(room.state, seat);
  room.readyVotes = [];
  room.seq += 1;
  room.updatedAt = Date.now();
  return null;
}

export function returnRoomToLobby(room, seat) {
  if (seat !== 0) return 'Only the host can return the room to the lobby.';
  if (!room.state) return 'Already in the lobby.';
  if (room.state.phase !== PHASES.MATCH_OVER) {
    return 'Finish the current match before returning to the lobby.';
  }
  room.state = null;
  room.readyVotes = [];
  room.seq += 1;
  room.updatedAt = Date.now();
  return null;
}

/**
 * Validate and apply a player's Sandbar action.
 * Returns null on success, or an error string on rejection.
 */
export function applyRoomAction(room, seat, action) {
  if (!room.state) return 'Game has not started yet.';
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') {
    return 'Invalid action.';
  }
  const state = room.state;
  if (state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER) {
    return 'Round is already over.';
  }
  if (seat === null || seat === undefined || room.seats[seat]?.kind !== 'human') {
    return 'Spectators cannot make moves.';
  }
  if (state.activePlayer !== seat) {
    return 'Not your turn.';
  }

  try {
    let next;
    switch (action.type) {
      case 'play': {
        if (typeof action.cardId !== 'string') return 'Missing card ID.';
        next = playCardToExpedition(state, action.cardId);
        break;
      }
      case 'discard': {
        if (typeof action.cardId !== 'string') return 'Missing card ID.';
        next = discardCard(state, action.cardId);
        break;
      }
      case 'undo': {
        if (!canUndoPlay(state)) return 'Cannot undo right now.';
        next = undoPlay(state, 'suit');
        break;
      }
      case 'draw-deck': {
        next = drawFromDeck(state, 'suit');
        break;
      }
      case 'draw-discard': {
        if (typeof action.suit !== 'string' || !SUIT_IDS.includes(action.suit)) {
          return 'Invalid discard suit.';
        }
        next = drawFromDiscard(state, action.suit, 'suit');
        break;
      }
      default:
        return `Unknown action: ${action.type}`;
    }

    room.state = { ...next, awaitingPass: false };
    room.readyVotes = [];
    room.seq += 1;
    room.updatedAt = Date.now();
    return null;
  } catch (err) {
    return err?.message || 'Illegal move.';
  }
}

export function needsBotMove(room) {
  if (!room || !room.state) return false;
  const { phase, activePlayer, players } = room.state;
  if (phase !== PHASES.PLAY && phase !== PHASES.DRAW) return false;
  return Boolean(players[activePlayer]?.isAI);
}

/**
 * Advance one AI bot step (either PLAY or DRAW) using the non-cheating AI.
 */
export function stepRoomBot(room, rng = Math.random) {
  if (!needsBotMove(room)) return false;
  const state = room.state;
  let next;
  if (state.phase === PHASES.PLAY) {
    const decision = chooseAIPlay(state, rng);
    next =
      decision.action === 'play'
        ? playCardToExpedition(state, decision.cardId)
        : discardCard(state, decision.cardId);
  } else {
    const draw = chooseAIDraw(state, rng);
    next =
      draw.source === 'discard'
        ? drawFromDiscard(state, draw.suit, 'suit')
        : drawFromDeck(state, 'suit');
  }
  room.state = { ...next, awaitingPass: false };
  room.seq += 1;
  room.updatedAt = Date.now();
  return true;
}

/**
 * Strictly redact hidden information for `viewerSeat` (0, 1, or null for spectator).
 * Deck cards and opponent hand cards are never sent over the wire.
 */
export function redactStateForViewer(state, viewerSeat) {
  if (!state) return null;

  const redactedDeck = Array.from({ length: state.deck.length }, (_, i) => ({
    id: `hidden-deck-${i}`,
    hidden: true,
  }));

  const redactedPlayers = state.players.map((p, idx) => {
    const isMine = viewerSeat === idx;
    return {
      ...p,
      hand: isMine
        ? p.hand
        : Array.from({ length: p.hand.length }, (_, k) => ({
            id: `hidden-p${idx}-${k}`,
            hidden: true,
          })),
    };
  });

  let redactedLastAction = state.lastAction;
  if (
    redactedLastAction &&
    redactedLastAction.type === 'draw' &&
    redactedLastAction.source === 'deck' &&
    redactedLastAction.player !== viewerSeat
  ) {
    const { drawnCardId: _hidden, ...safeAction } = redactedLastAction;
    redactedLastAction = safeAction;
  }

  const redactedPendingUndo =
    viewerSeat !== null &&
    viewerSeat === state.activePlayer &&
    canUndoPlay(state) &&
    state.pendingUndo
      ? {
          player: state.pendingUndo.player,
          action: state.pendingUndo.action,
          card: state.pendingUndo.card,
        }
      : null;

  return {
    ...state,
    deck: redactedDeck,
    players: redactedPlayers,
    lastAction: redactedLastAction,
    pendingUndo: redactedPendingUndo,
    awaitingPass: false,
  };
}

/**
 * Produce a public, token-free room view + strictly redacted game state for `mySeat`.
 */
export function toRoomView(room, mySeat, extras = {}) {
  const seats = room.seats.map((s, index) => ({
    index,
    kind: s.kind,
    name: s.name,
    claimed: s.kind === 'bot' || s.token !== null,
    connected: Boolean(s.connected),
    ...(s.difficulty ? { difficulty: s.difficulty } : {}),
  }));

  const isWaitingPhase =
    room.state && (room.state.phase === PHASES.ROUND_OVER || room.state.phase === PHASES.MATCH_OVER);

  return {
    code: room.code,
    totalRounds: room.totalRounds,
    seats,
    started: room.state !== null,
    phase: room.state ? room.state.phase : 'lobby',
    state: redactStateForViewer(room.state, mySeat),
    seq: room.seq,
    mySeat: typeof mySeat === 'number' ? mySeat : null,
    isHost: mySeat === 0,
    canStart: canStartRoom(room),
    readyVotes: isWaitingPhase ? [...(room.readyVotes || [])] : [],
    readyVoters: isWaitingPhase ? readyVoters(room) : [],
    spectators: Array.isArray(extras.spectators) ? extras.spectators.slice(0, 20) : [],
    updatedAt: room.updatedAt,
  };
}
