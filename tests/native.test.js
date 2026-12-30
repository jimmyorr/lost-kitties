import test from 'node:test';
import assert from 'node:assert/strict';
import { WEB_APP_URL, hapticForAction, isNative, restoreSnapshot, snapshotStorage } from '../src/app/native.js';
import { buildInviteUrl } from '../src/mp/url.js';
import { shouldDismissSheet } from '../src/ui/sheet.js';

function fakeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
}

test('the web app is not treated as the native app', () => {
  assert.equal(isNative, false);
});

test('a backup holds only this app\'s entries and restores into empty storage', () => {
  const saved = { 'lost-kitties-save-v2': '{}', 'lost-kitties.mp.token.v1.x.ABCD': 't' };
  const backup = snapshotStorage(fakeStorage({ ...saved, other: '1' }));
  assert.deepEqual(backup, saved);

  const cleared = fakeStorage();
  assert.equal(restoreSnapshot(cleared, backup), true);
  assert.deepEqual(snapshotStorage(cleared), saved);
});

test('a backup never replaces data that is still there', () => {
  const storage = fakeStorage({ 'lost-kitties-save-v2': 'new' });
  assert.equal(restoreSnapshot(storage, { 'lost-kitties-save-v2': 'old' }), false);
  assert.equal(storage.getItem('lost-kitties-save-v2'), 'new');
  assert.equal(restoreSnapshot(fakeStorage(), null), false);
});

test('invites from the app link to the web app', () => {
  assert.equal(
    buildInviteUrl('ABCD', new URL(WEB_APP_URL)),
    'https://sandbar.cowneck.com/?room=ABCD'
  );
});

test('moves and choices get different haptics, and other actions none', () => {
  assert.equal(hapticForAction('play-expedition'), 'move');
  assert.equal(hapticForAction('select-card'), 'choice');
  assert.equal(hapticForAction('open-rules'), null);
});

test('a long pull or a quick flick closes a sheet, a short slow pull does not', () => {
  assert.equal(shouldDismissSheet(120, 0), true);
  assert.equal(shouldDismissSheet(50, 1), true);
  assert.equal(shouldDismissSheet(50, 0.1), false);
  assert.equal(shouldDismissSheet(10, 3), false);
});
