import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpretVoice, matchSpokenCards } from './voice.ts';
import { apply, autoBeat, createGame, waitingOnHuman } from './engine.ts';
import type { CardPrinting, CardInstance } from './types.ts';
const printing = (name: string): CardPrinting => ({ name, scryfallId: name, manaCost: '{1}', cmc: 1, typeLine: 'Artifact', oracleText: '', colors: [], colorIdentity: [], keywords: [], producedMana: [], power: null, toughness: null, loyalty: null, image: null, legalCommander: 'legal' });
const card = (name: string): CardInstance => ({ uid: name, printing: printing(name), owner: 'you', commander: false });
function setup() {
  let game = createGame({ seed: 3, youFirst: true, seats: [
    { id: 'you', name: 'You', kind: 'human', physical: true, cards: [{ printing: printing('Sol Ring'), count: 20, commander: false }] },
    { id: 'foe', name: 'Foe', kind: 'ai', physical: false, cards: [{ printing: printing('Secret Card'), count: 20, commander: false }] },
  ] });
  for (let i = 0; i < 12 && !waitingOnHuman(game); i++) game = autoBeat(game);
  return game;
}
test('corrects a near-homophone from the supplied cards only', () => {
  assert.equal(matchSpokenCards('soul ring', [card('Sol Ring')])[0]?.printing.name, 'Sol Ring');
  assert.deepEqual(matchSpokenCards('Black Lotus', [card('Sol Ring')]), []);
});
test('commander shorthand retains ambiguous choices', () => {
  assert.equal(matchSpokenCards('Cloud', [card('Cloud, Midgar Mercenary'), card('Cloud, Planet’s Champion')]).length, 2);
});
test('interpretation does not mutate state, reveal enemy cards, or perform compound commands', () => {
  const game = setup(); const original = JSON.stringify(game);
  assert.equal(interpretVoice('cast soul ring', game).proposals.length, 1);
  assert.equal(interpretVoice('cast Secret Card', game).proposals.length, 0);
  assert.equal(interpretVoice('cast Sol Ring no', game).proposals.length, 0);
  assert.equal(interpretVoice('cast Sol Ring then pass', game).proposals.length, 0);
  assert.equal(interpretVoice('end turn and lose two life', game).proposals.length, 0);
  assert.equal(JSON.stringify(game), original);
});
test('confirmed life command changes only the human and survives serialization', () => {
  const game = setup(); const p = interpretVoice('I lose two life', game).proposals[0];
  assert.ok(p && 'action' in p);
  const next = JSON.parse(JSON.stringify(apply(game, p.action)));
  assert.equal(next.seats[0].life, 38); assert.equal(next.seats[1].life, 40);
  assert.equal(interpretVoice('lose 999 life', game).proposals.length, 0);
});
test('turn and phase gates refuse incompatible commands', () => {
  const game = setup();
  assert.ok(interpretVoice('go to combat', game).proposals.length);
  assert.equal(interpretVoice('declare attackers', game).proposals.length, 0);
  game.prompt = { type: 'action', seat: 1 };
  assert.equal(interpretVoice('cast Sol Ring', game).proposals.length, 0);
  assert.equal(interpretVoice('end turn', game).proposals.length, 0);
  game.winner = 'foe';
  assert.equal(interpretVoice('lose two life', game).proposals.length, 0);
});
