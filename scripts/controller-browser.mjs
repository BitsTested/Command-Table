import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checkedUrl } from './browser-guard.mjs';

const url = checkedUrl(process.argv[2] ?? 'http://127.0.0.1:47683/');
const browser = await chromium.launch({args:['--no-sandbox']});
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.pad = {connected:true,index:0,mapping:'standard',buttons:Array.from({length:16},()=>({pressed:false})),axes:[0,0]};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[window.pad]});
  });
  await page.goto(url);
  await page.getByRole('heading',{name:'Upload every deck'}).waitFor();
  async function input(button,axis) {
    await page.evaluate(async ([button,axis])=>{
      const frame = () => new Promise(r=>requestAnimationFrame(r));
      if (button !== null) window.pad.buttons[button].pressed=true;
      if (axis) window.pad.axes=axis;
      await frame(); await frame();
      if (button !== null) window.pad.buttons[button].pressed=false;
      window.pad.axes=[0,0];
      await frame(); await frame();
    },[button,axis]);
  }
  await input(13);
  assert.equal(await page.locator(':focus').evaluate(el=>el.tagName),'SELECT');
  await input(null,[0,1]);
  assert.equal(await page.locator(':focus').textContent(),'Add player');
  await input(0);
  assert.equal(await page.locator('details').first().getAttribute('open'),'');
  await input(1);
  assert.equal(await page.locator('details').first().getAttribute('open'),null);
  await page.getByRole('button',{name:'Codex notes'}).focus();
  await input(0);
  await page.getByRole('heading',{name:'Hand this to Codex'}).waitFor();
  await input(1);
  await page.getByRole('heading',{name:'Upload every deck'}).waitFor();
  console.log('Controller pass: D-pad, stick, A activate, B close and return.');
} finally { await browser.close(); }
