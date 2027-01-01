import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickDropTarget } from '../src/ui/cardDrag.js';

const targets = [
  { action: 'play', rect: { left: 0, right: 50, top: 100, bottom: 200 } },
  { action: 'discard', rect: { left: 0, right: 50, top: 40, bottom: 96 } },
];

test('a drop goes to the target under the pointer, then under the card, then nowhere', () => {
  const far = { x: 300, y: 300 };
  const onPlay = { x: 20, y: 150 };
  const onDiscard = { x: 20, y: 60 };
  assert.equal(pickDropTarget(targets, onPlay, onDiscard), 'play');
  assert.equal(pickDropTarget(targets, far, onDiscard), 'discard');
  assert.equal(pickDropTarget(targets, far, far), null);
});
