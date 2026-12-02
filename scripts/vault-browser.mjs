// Run against the development server; every check uses an isolated browser
// context. Test records contain no cards and never enter a user's vault.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checkedUrl } from './browser-guard.mjs';

const url = checkedUrl(process.argv[2] ?? 'http://127.0.0.1:8080/');
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole('heading', { name: 'Upload every deck' }).waitFor();
  const result = await page.evaluate(async () => {
    const vault = await import('/src/game/vault.ts');
    const record = { id: 'transaction-check', name: 'Test record', commander: '', identity: [], listText: '', cards: [], unknown: [], warnings: [], importedAt: 1 };
    await vault.saveDeck(record);
    if ((await vault.listDecks())[0]?.id !== record.id) throw Error('Committed deck did not persist');
    const outcomes = [];
    // A request may succeed and the transaction still abort (quota, shutdown,
    // another failing request). Abort in the real browser after request success.
    for (const operation of ['save', 'delete', 'image']) {
      const method = operation === 'delete' ? 'delete' : 'put';
      const original = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (...args) {
        const transaction = this.transaction;
        const request = original.apply(this, args);
        request.addEventListener('success', () => transaction.abort(), { once: true });
        return request;
      };
      let rejected = false;
      try {
        if (operation === 'save') await vault.saveDeck({ ...record, name: 'Must roll back' });
        else if (operation === 'delete') await vault.deleteDeck(record.id);
        else await vault.cacheImage('test-image', new Blob(['test']));
      } catch { rejected = true; }
      finally { IDBObjectStore.prototype[method] = original; }
      if ((await vault.listDecks())[0]?.name !== record.name) throw Error('Aborted transaction changed saved deck');
      if (await vault.cachedImage('test-image')) throw Error('Aborted image write persisted');
      outcomes.push({ operation, rejected });
    }
    // Synchronous structured-clone errors must also release the connection.
    const originalClose = IDBDatabase.prototype.close;
    let closed = false;
    IDBDatabase.prototype.close = function () { closed = true; return originalClose.call(this); };
    let cloneRejected = false;
    try { await vault.saveDeck({ ...record, unserializable: () => {} }); }
    catch { cloneRejected = true; }
    finally { IDBDatabase.prototype.close = originalClose; }
    return { outcomes, cloneRejected, closed };
  });
  assert.deepEqual(result.outcomes, ['save', 'delete', 'image'].map(operation => ({ operation, rejected: true })));
  assert.equal(result.cloneRejected, true);
  assert.equal(result.closed, true, 'Failed writes must close the vault connection');

  await page.reload();
  await page.getByRole('heading', { name: 'Test record', exact: true }).waitFor();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.delete;
    window.restoreDelete = () => { IDBObjectStore.prototype.delete = original; };
    IDBObjectStore.prototype.delete = function (...args) {
      const transaction = this.transaction;
      const request = original.apply(this, args);
      request.addEventListener('success', () => transaction.abort(), { once: true });
      return request;
    };
  });
  await page.getByRole('button', { name: 'Delete Test record', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Your changes were not saved' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Test record', exact: true }).count(), 1);
  await page.evaluate(() => { window.restoreDelete(); delete window.restoreDelete; });
  assert.deepEqual(errors, [], 'Failed deletion must show an error without an unhandled rejection');

  // A second tab changes the selected player. The first tab must keep writing
  // to Player 1's legacy database until it reloads.
  const second = await context.newPage();
  await second.goto(url);
  await second.evaluate(() => {
    localStorage.setItem('command-table-profiles', JSON.stringify([{ id: 'default', name: 'Player 1' }, { id: 'other', name: 'Other player' }]));
    localStorage.setItem('command-table-player', 'other');
  });
  await second.reload();
  const count = await second.evaluate(async () => (await (await import('/src/game/vault.ts')).listDecks()).length);
  assert.equal(count, 0, 'New player must start with an empty vault');
  await page.evaluate(async () => {
    const vault = await import('/src/game/vault.ts');
    const [record] = await vault.listDecks();
    await vault.saveDeck({ ...record, name: 'Still Player 1' });
    await vault.cacheImage('test-image', new Blob(['local art']));
    if (await (await vault.cachedImage('test-image')).text() !== 'local art') throw Error('Committed image missing');
  });
  assert.equal(await second.evaluate(async () => (await (await import('/src/game/vault.ts')).listDecks()).length), 0);
  await second.evaluate(() => localStorage.setItem('command-table-player', 'default'));
  await second.reload();
  assert.equal(await second.evaluate(async () => (await (await import('/src/game/vault.ts')).listDecks())[0].name), 'Still Player 1');
  await second.evaluate(async () => { const vault = await import('/src/game/vault.ts'); await vault.deleteDeck('transaction-check'); });
  assert.equal(await second.evaluate(async () => (await (await import('/src/game/vault.ts')).listDecks()).length), 0);
  await context.close();
  console.log('Vault browser checks passed: committed writes, late aborts, clone failure cleanup, images, deletion, and pinned player isolation.');
} finally { await browser.close(); }
