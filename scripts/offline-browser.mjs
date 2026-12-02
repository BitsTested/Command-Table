// Production regression check. All saves are synthetic, card-free test states
// in a fresh context; this never reads or modifies a real player's device.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createGame } from '../src/game/engine.ts';
import { checkedUrl } from './browser-guard.mjs';

const url = checkedUrl(process.argv[2] ?? 'http://127.0.0.1:8081/');
function savedGame(life) {
  const game = createGame({ seed: 42, youFirst: true, seats: [
    { id: 'you', name: 'You', kind: 'human', physical: true, cards: [] },
    { id: 'foe', name: 'Test seat', kind: 'ai', physical: true, cards: [] },
  ] });
  game.phase = 'main1'; game.prompt = { type: 'action', seat: 0 };
  game.seats[0].life = life;
  return game;
}
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const context = await browser.newContext();
  // Playwright routing disables the HTTP cache; service-worker CacheStorage
  // remains enabled. Continue all network requests unchanged while online.
  await context.route('**/*', route => route.continue());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByText(/Online · App ready offline/).waitFor({ timeout: 45000 });
  await page.getByText('No decks yet.', { exact: false }).waitFor();
  await page.evaluate(game => localStorage.setItem('command-table-active', JSON.stringify(game)), savedGame(40));
  await page.reload();
  await page.getByRole('button', { name: 'Speak / type a play' }).waitFor();

  await page.getByText('Add player', { exact: true }).click();
  await page.getByRole('textbox', { name: 'New player name' }).fill('Offline test player');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    page.getByRole('button', { name: 'Create player' }).click(),
  ]);
  await page.getByText('No decks yet.', { exact: false }).waitFor();
  const other = await page.locator('[aria-label="Player profile"] select').inputValue();
  assert.notEqual(other, 'default');
  await page.evaluate(({ game, other }) => {
    localStorage.setItem(`command-table-active:player:${other}`, JSON.stringify(game));
    localStorage.setItem(`command-table-audio:player:${other}`, JSON.stringify({ music: .23, effects: .41, muted: true }));
  }, { game: savedGame(27), other });

  // No network and no HTTP-cache shortcut: cold pages must use the worker.
  const cold = await context.newPage();
  await context.setOffline(true);
  cold.on('pageerror', error => errors.push(error.message));
  const response = await cold.goto(url, { waitUntil: 'domcontentloaded' });
  assert.equal(response.fromServiceWorker(), true, 'Cold offline navigation must come from the worker');
  assert.equal(await cold.evaluate(() => navigator.onLine), false);
  await cold.getByText(/Offline · App ready offline/).waitFor();
  await cold.getByRole('button', { name: 'Speak / type a play' }).click();
  await cold.getByLabel('Transcript — edit any mistakes').fill('lose two life');
  await cold.getByRole('button', { name: 'Interpret command' }).click();
  const readLife = () => cold.evaluate(other => JSON.parse(localStorage.getItem(`command-table-active:player:${other}`)).seats[0].life, other);
  assert.equal(await readLife(), 27, 'Interpretation must wait for explicit confirmation');
  await cold.getByRole('button', { name: /^Confirm:/ }).click();
  assert.equal(await readLife(), 25);
  await cold.reload();
  await cold.getByRole('button', { name: 'Speak / type a play' }).waitFor();
  assert.equal(await readLife(), 25, 'Offline action must survive reload');
  await cold.getByText('Tavern lo-fi · audio settings', { exact: true }).click();
  assert.equal(await cold.getByRole('slider', { name: 'Music volume' }).inputValue(), '23');
  assert.equal(await cold.getByRole('slider', { name: 'Game sounds volume' }).inputValue(), '41');
  await cold.getByRole('button', { name: 'Enable audio', exact: true }).click();
  await cold.getByRole('button', { name: 'Unmute audio', exact: true }).waitFor();

  await Promise.all([
    cold.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    cold.locator('[aria-label="Player profile"] select').selectOption('default'),
  ]);
  await cold.getByRole('button', { name: 'Speak / type a play' }).waitFor();
  assert.equal(await cold.evaluate(() => JSON.parse(localStorage.getItem('command-table-active')).seats[0].life), 40);
  assert.equal(await readLife(), 25);
  await cold.getByText('Tavern lo-fi · audio settings', { exact: true }).click();
  assert.equal(await cold.getByRole('slider', { name: 'Music volume' }).inputValue(), '45');
  assert.equal(await cold.getByRole('slider', { name: 'Game sounds volume' }).inputValue(), '65');
  const databases = await cold.evaluate(() => indexedDB.databases());
  assert.ok(databases.some(db => db.name === 'command-table'), 'Player 1 must retain the legacy vault');
  assert.ok(databases.some(db => db.name === `command-table:player:${other}`));
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Production browser checks passed: cold offline launch, separate player saves, reviewed typed commands, reload persistence, and per-player audio settings.');
} finally { await browser.close(); }
