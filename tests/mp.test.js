import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PHASES } from '../src/game/constants.js';
import { normalizeRoomCode, randomRoomCode } from '../src/mp/protocol.js';
import { parseRoomLink, parseDevServerOverride } from '../src/mp/url.js';
import {
  applyRoomAction,
  canStartRoom,
  createRoom,
  forfeitRoomMatch,
  joinSeat,
  leaveSeat,
  needsBotMove,
  redactStateForViewer,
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
} from '../src/mp/room.js';

function seededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('Multiplayer protocol & URL helpers', () => {
  it('generates and normalizes unambiguous room codes', () => {
    const code = randomRoomCode(4);
    assert.equal(code.length, 4);
    assert.equal(normalizeRoomCode('  ab-cd '), 'ABCD');
    assert.equal(normalizeRoomCode('ab'), null);
    assert.equal(normalizeRoomCode(''), null);
  });

  it('parses room invite links and restricts ?server= to localhost', () => {
    assert.deepEqual(parseRoomLink('', '?room=wxyz', 'sandbar.cowneck.com'), { room: 'WXYZ' });
    assert.deepEqual(parseRoomLink('#room=abcd&server=http://evil.test', '', 'sandbar.cowneck.com'), {
      room: 'ABCD',
    });
    assert.deepEqual(parseRoomLink('', '?room=abcd&server=http://localhost:8787', 'localhost'), {
      room: 'ABCD',
      server: 'http://localhost:8787',
    });
    assert.equal(parseDevServerOverride('', '?server=http://evil.test', 'sandbar.cowneck.com'), '');
    assert.equal(
      parseDevServerOverride('', '?server=http://localhost:8787', '127.0.0.1'),
      'http://localhost:8787'
    );
  });
});

describe('Authoritative online room state machine', () => {
  it('validates room creation payloads', () => {
    assert.equal(validateCreateBody({ totalRounds: 3 }), null);
    assert.equal(validateCreateBody({ totalRounds: 1 }), null);
    assert.notEqual(validateCreateBody({ totalRounds: 5 }), null);
    assert.notEqual(
      validateCreateBody({ seats: [{ kind: 'bot', difficulty: 'medium' }, { kind: 'human' }] }),
      null
    );
    assert.equal(
      validateCreateBody({ seats: [{ kind: 'human' }, { kind: 'bot', difficulty: 'hard' }] }),
      null
    );
  });

  it('handles seat claims, duplicate names, reconnect tokens, spectators, and host controls', () => {
    const room = createRoom('CATS', { totalRounds: 3 });
    assert.equal(canStartRoom(room), false);

    const p0 = joinSeat(room, { name: 'Miso' });
    assert.equal(p0.seat, 0);
    assert.ok(p0.token);
    assert.equal(canStartRoom(room), false);

    // Duplicate name gets disambiguated cleanly
    const p1 = joinSeat(room, { name: 'Miso' });
    assert.equal(p1.seat, 1);
    assert.equal(room.seats[1].name, 'Miso (2)');
    assert.equal(canStartRoom(room), true);

    // Third visitor becomes spectator
    const spec = joinSeat(room, { name: 'Luna' });
    assert.equal(spec.seat, null);
    assert.equal(spec.token, null);

    // Non-host cannot change config or start
    assert.notEqual(updateConfig(room, 1, { totalRounds: 1 }), null);
    assert.notEqual(startRoomGame(room, 1), null);

    // Rename & config update by host
    assert.equal(renameSeat(room, 1, 'Nori'), null);
    assert.equal(room.seats[1].name, 'Nori');
    assert.equal(updateConfig(room, 0, { totalRounds: 1 }), null);
    assert.equal(room.totalRounds, 1);

    // Seat 1 leaves in lobby and can be reclaimed by someone else
    assert.equal(leaveSeat(room, 1), null);
    assert.equal(canStartRoom(room), false);

    const p1b = joinSeat(room, { name: 'Tofu' });
    assert.equal(p1b.seat, 1);
    assert.equal(canStartRoom(room), true);

    // Reconnect with saved token reclaims exact seat
    setSeatConnected(room, 0, false);
    const rejoined = joinSeat(room, { name: 'Miso', token: p0.token });
    assert.equal(rejoined.seat, 0);
    assert.equal(rejoined.reclaimed, true);
    assert.equal(room.seats[0].connected, true);
  });

  it('strictly redacts deck, opponent hand, deck draws, and pendingUndo per viewer', () => {
    const room = createRoom('MEOW', { totalRounds: 3 });
    joinSeat(room, { name: 'Alice' });
    joinSeat(room, { name: 'Bob' });
    assert.equal(startRoomGame(room, 0, seededRng(99)), null);

    const v0 = toRoomView(room, 0);
    const v1 = toRoomView(room, 1);
    const vSpec = toRoomView(room, null);

    // Deck never leaks real card ids or suits
    assert.equal(v0.state.deck.length, 44);
    assert.ok(v0.state.deck.every((c) => c.hidden === true && !c.suit));

    // Seat 0 sees own hand, not Seat 1's; Seat 1 sees own hand, not Seat 0's; spectator sees neither
    assert.ok(v0.state.players[0].hand.every((c) => c.suit && !c.hidden));
    assert.ok(v0.state.players[1].hand.every((c) => c.hidden === true && !c.suit));
    assert.ok(v1.state.players[1].hand.every((c) => c.suit && !c.hidden));
    assert.ok(v1.state.players[0].hand.every((c) => c.hidden === true && !c.suit));
    assert.ok(vSpec.state.players[0].hand.every((c) => c.hidden === true));
    assert.ok(vSpec.state.players[1].hand.every((c) => c.hidden === true));

    // Seat 0 plays a card -> only Seat 0 sees pendingUndo; Seat 0 can undo before drawing
    const cardId = room.state.players[0].hand[0].id;
    assert.equal(applyRoomAction(room, 1, { type: 'play', cardId }), 'Not your turn.');
    assert.equal(applyRoomAction(room, 0, { type: 'play', cardId }), null);

    assert.ok(toRoomView(room, 0).state.pendingUndo);
    assert.equal(toRoomView(room, 1).state.pendingUndo, null);
    assert.equal(toRoomView(room, null).state.pendingUndo, null);

    // Undo restores card to Seat 0's hand and phase to PLAY
    assert.equal(applyRoomAction(room, 1, { type: 'undo' }), 'Not your turn.');
    assert.equal(applyRoomAction(room, 0, { type: 'undo' }), null);
    assert.equal(room.state.phase, PHASES.PLAY);
    assert.equal(room.state.players[0].hand.length, 8);
    assert.equal(room.state.players[0].hand.some((c) => c.id === cardId), true);

    // Now discard and draw from deck -> opponent view must not include drawnCardId
    assert.equal(applyRoomAction(room, 0, { type: 'discard', cardId }), null);
    assert.equal(applyRoomAction(room, 0, { type: 'draw-deck' }), null);
    assert.equal(room.state.activePlayer, 1);
    assert.equal(room.state.phase, PHASES.PLAY);
    assert.equal(applyRoomAction(room, 0, { type: 'undo' }), 'Not your turn.');

    const afterDrawForP0 = redactStateForViewer(room.state, 0);
    const afterDrawForP1 = redactStateForViewer(room.state, 1);
    assert.ok(afterDrawForP0.lastAction.drawnCardId);
    assert.equal('drawnCardId' in afterDrawForP1.lastAction, false);
  });

  it('supports ready-voting for next round, rematch, return to lobby, and AI opponent seats', () => {
    const room = createRoom('PAWS', { totalRounds: 3 });
    joinSeat(room, { name: 'Alice' });
    joinSeat(room, { name: 'Bob' });
    assert.equal(startRoomGame(room, 0, seededRng(7)), null);

    // Fast-forward to last deck card and draw it to finish Round 1
    const card = room.state.players[0].hand[0];
    room.state = { ...room.state, deck: room.state.deck.slice(0, 1) };
    assert.equal(applyRoomAction(room, 0, { type: 'discard', cardId: card.id }), null);
    assert.equal(applyRoomAction(room, 0, { type: 'draw-deck' }), null);
    assert.equal(room.state.phase, PHASES.ROUND_OVER);

    // Seat 0 votes ready -> waits for Seat 1
    assert.equal(voteNextRound(room, 0, { ready: true }, seededRng(8)), null);
    assert.equal(room.state.phase, PHASES.ROUND_OVER);
    assert.deepEqual(room.readyVotes, [0]);

    // Seat 1 votes ready -> Round 2 deals automatically
    assert.equal(voteNextRound(room, 1, { ready: true }, seededRng(8)), null);
    assert.equal(room.state.phase, PHASES.PLAY);
    assert.equal(room.state.round, 2);

    // Finish match in 1-round room and test rematch + return to lobby
    const quick = createRoom('PURR', {
      totalRounds: 1,
      seats: [{ kind: 'human' }, { kind: 'bot', difficulty: 'easy' }],
    });
    joinSeat(quick, { name: 'SoloHost' });
    assert.equal(canStartRoom(quick), true);
    assert.equal(startRoomGame(quick, 0, seededRng(3)), null);

    // Play a turn as human, then let bot take both PLAY and DRAW steps
    const c0 = quick.state.players[0].hand[0];
    assert.equal(applyRoomAction(quick, 0, { type: 'discard', cardId: c0.id }), null);
    assert.equal(applyRoomAction(quick, 0, { type: 'draw-deck' }), null);
    assert.equal(needsBotMove(quick), true);
    assert.equal(stepRoomBot(quick, seededRng(4)), true);
    assert.equal(quick.state.phase, PHASES.DRAW);
    assert.equal(needsBotMove(quick), true);
    assert.equal(stepRoomBot(quick, seededRng(5)), true);
    assert.equal(quick.state.activePlayer, 0);
    assert.equal(needsBotMove(quick), false);

    // End match -> single human voting rematch starts immediately
    quick.state = { ...quick.state, deck: quick.state.deck.slice(0, 1) };
    const c1 = quick.state.players[0].hand[0];
    assert.equal(applyRoomAction(quick, 0, { type: 'discard', cardId: c1.id }), null);
    assert.equal(applyRoomAction(quick, 0, { type: 'draw-deck' }), null);
    assert.equal(quick.state.phase, PHASES.MATCH_OVER);

    assert.equal(voteRematch(quick, 0, { ready: true }, seededRng(6)), null);
    assert.equal(quick.state.phase, PHASES.PLAY);
    assert.equal(quick.state.round, 1);

    // Return to lobby only when match is over
    assert.notEqual(returnRoomToLobby(quick, 0), null);
    quick.state = { ...quick.state, phase: PHASES.MATCH_OVER };
    assert.equal(returnRoomToLobby(quick, 0), null);
    assert.equal(quick.state, null);
  });
});

describe('Online forfeit', () => {
  it('lets either player end the match out of turn, and a rematch clears it', () => {
    const room = createRoom('CATS', { totalRounds: 3 });
    joinSeat(room, { name: 'Miso' });
    joinSeat(room, { name: 'Nori' });
    assert.notEqual(forfeitRoomMatch(room, 0), null);
    startRoomGame(room, 0, seededRng(3));
    assert.equal(room.state.activePlayer, 0);
    assert.notEqual(forfeitRoomMatch(room, null), null);
    assert.equal(forfeitRoomMatch(room, 1), null);
    assert.notEqual(forfeitRoomMatch(room, 0), null);

    const view = toRoomView(room, 0);
    assert.equal(view.phase, PHASES.MATCH_OVER);
    assert.equal(view.state.forfeitedBy, 1);
    assert.ok(view.state.players[1].hand.every((card) => card.hidden));

    voteRematch(room, 0);
    voteRematch(room, 1);
    assert.equal(room.state.phase, PHASES.PLAY);
    assert.equal(room.state.forfeitedBy, undefined);
  });
});
