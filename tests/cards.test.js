import { it } from 'node:test';
import assert from 'node:assert/strict';

import { GAME_MODES, PHASES } from '../src/game/constants.js';
import { createMatch } from '../src/game/engine.js';
import { renderApp } from '../src/ui/components.js';

it('keeps hand cards focusable while they cannot be picked', () => {
  const state = { ...createMatch({ mode: GAME_MODES.AI }), phase: PHASES.DRAW };
  const html = renderApp(state, { screen: 'game', hasStartedGame: true, sortBy: 'suit' });
  assert.match(html, /class="hand-card[^"]*hand-card--disabled"[^>]*aria-disabled="true"/);
  assert.doesNotMatch(html, /class="hand-card[^"]*"[^>]*\sdisabled[\s>]/);
});
