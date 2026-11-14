import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profiles, activePlayer, playerKey, addPlayer } from './profiles.ts';
function storage(): Storage {
  const data = new Map<string, string>();
  return { get length() { return data.size; }, clear: () => data.clear(), getItem: k => data.get(k) ?? null, setItem: (k,v) => { data.set(k,v); }, removeItem: k => { data.delete(k); }, key: i => [...data.keys()][i] ?? null };
}
test('legacy decks and game retain their original keys for Player 1', () => {
  const s = storage();
  assert.equal(activePlayer(s), 'default');
  assert.equal(playerKey('command-table', activePlayer(s)), 'command-table');
  assert.equal(playerKey('command-table-active', activePlayer(s)), 'command-table-active');
});
test('players keep independent saved games after switching and reloading', () => {
  const s = storage();
  const a = addPlayer('Heinberg', s), b = addPlayer('William', s);
  for (const [player, life] of [[a, 27], [b, 40]] as const) s.setItem(playerKey('command-table-active', player.id), JSON.stringify({life}));
  s.setItem('command-table-player', a.id);
  assert.equal(JSON.parse(s.getItem(playerKey('command-table-active', activePlayer(s)))!).life, 27);
  s.setItem('command-table-player', b.id);
  assert.equal(JSON.parse(s.getItem(playerKey('command-table-active', activePlayer(s)))!).life, 40);
  assert.equal(profiles(s).length, 3);
  assert.notEqual(playerKey('command-table', a.id), playerKey('command-table', b.id));
});
test('duplicate or invalid names do not overwrite existing profiles', () => {
  const s = storage(); addPlayer('William', s);
  assert.throws(() => addPlayer(' william ', s)); assert.throws(() => addPlayer(' ', s));
  assert.equal(profiles(s).length, 2);
});
