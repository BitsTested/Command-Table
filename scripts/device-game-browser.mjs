import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, relative, extname } from 'node:path';
import { chromium } from 'playwright';
import { checkedUrl } from './browser-guard.mjs';

// Supply an extracted APK web directory to exercise its actual assets and native-input listener.
const assets = process.argv[3] ? resolve(process.argv[3]) : null;
const url = assets ? 'https://appassets.androidplatform.net/' : checkedUrl(process.argv[2]);
const browser = await chromium.launch({args:['--no-sandbox']});
try {
  const ctx = await browser.newContext();
  if (assets) {
    await ctx.route(url+'**', async route=>{
      const path = resolve(assets,'.'+new URL(route.request().url()).pathname.replace(/^\/$/,'/index.html'));
      assert.ok(!relative(assets,path).startsWith('..'));
      const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
      await route.fulfill({body:await readFile(path),contentType:types[extname(path)]});
    });
  }
  await ctx.route('https://api.scryfall.com/cards/collection', route=>route.fulfill({json:{data:[
    {id:'test-leader',name:'Test Leader',type_line:'Legendary Creature',power:'1',toughness:'1'},
    {id:'test-land',name:'Forest',type_line:'Basic Land — Forest'}
  ]}}));
  const p=await ctx.newPage();
  p.setDefaultTimeout(10000);
  await p.goto(url);
  if (assets) {
    await p.getByText(/Installed app ready offline/).waitFor();
    await p.getByRole('button',{name:'Codex notes'}).focus();
    await p.evaluate(()=>dispatchEvent(new CustomEvent('table-pad',{detail:'accept'})));
    await p.getByRole('heading',{name:'Hand this to Codex'}).waitFor();
    await p.evaluate(()=>dispatchEvent(new CustomEvent('table-pad',{detail:'back'})));
  } else await p.getByText(/App ready offline/).waitFor();
  await p.getByLabel('Decklist',{exact:true}).fill('Commander: Test Leader\n99 Forest');
  await p.getByRole('button',{name:'Save deck'}).click();
  await p.getByText('Saved on this device.').waitFor();
  await ctx.unroute('https://api.scryfall.com/cards/collection');
  await ctx.setOffline(true);
  await p.reload();
  await p.getByRole('button',{name:'New game'}).click();
  await p.getByLabel('Your paper deck').selectOption({index:1});
  await p.getByRole('button',{name:'1 (2 total)'}).click();
  await p.getByLabel('Opponent 1').selectOption({index:1});
  await p.getByRole('button',{name:'Deal the table'}).click();
  await p.getByRole('button',{name:'Speak / type a play'}).click();
  await p.getByLabel('Transcript — edit any mistakes').fill('lose two life');
  await p.getByRole('button',{name:'Interpret command'}).click();
  await p.getByRole('button',{name:/^Confirm:/}).click();
  const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('command-table-active')));
  assert.equal((await state()).seats[0].life,38);
  await p.reload();
  await p.getByRole('button',{name:'Speak / type a play'}).waitFor();
  const saved=await state();
  assert.equal(saved.seats[0].life,38);
  assert.equal(saved.seats[1].kind,'ai');
  assert.ok(saved.seats[1].library.length);
  console.log('PASS: fixture import, network disabled, new paper vs computer game, typed action and offline resume.',assets?'Extracted APK bundle.':'Portable launcher.');
} finally {await browser.close();}
