import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { GAME_MODES, SUIT_IDS } from '../src/game/constants.js';
import { AREAS, DEFAULT_AREA, getArea, setArea, suitName } from '../src/game/areas.js';
import { createMatch } from '../src/game/engine.js';
import { getSuitIconSvg } from '../src/art/suitIcons.js';
import { renderApp } from '../src/ui/components.js';

describe('Areas', () => {
  afterEach(() => setArea(DEFAULT_AREA));

  it('gives every suit its own name and symbol in every area', () => {
    for (const [id, area] of Object.entries(AREAS)) {
      assert.equal(new Set(SUIT_IDS.map((suit) => area.names[suit])).size, SUIT_IDS.length, id);
      const icons = SUIT_IDS.map((suit) => getSuitIconSvg(suit, id));
      assert.equal(new Set(icons).size, SUIT_IDS.length, id);
      for (const icon of icons) assert.match(icon, /<path/);
    }
  });

  it('shows the chosen area on cards', () => {
    const state = createMatch({ mode: GAME_MODES.AI });
    const ragdoll = { id: 'ragdoll-7', suit: 'ragdoll', type: 'number', value: 7 };
    state.players[0].hand = [ragdoll];
    const ui = { screen: 'game', hasStartedGame: true, sortBy: 'suit' };
    assert.match(renderApp(state, ui), /aria-label="Orient 7"/);
    setArea('north');
    const html = renderApp(state, ui);
    assert.match(html, /aria-label="Northport 7"/);
    assert.ok(html.includes(getSuitIconSvg('ragdoll', 'north')));
  });

  it('falls back to the default for an unknown area', () => {
    for (const id of [undefined, null, 'mars', 'toString']) {
      setArea('north');
      setArea(id);
      assert.equal(getArea(), DEFAULT_AREA);
      assert.equal(suitName('orange'), 'Lido');
    }
  });
});
