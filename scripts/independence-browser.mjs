// Verify the served app owns its branding and does not load platform control code.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checkedUrl } from './browser-guard.mjs';

const url = checkedUrl(process.argv[2] ?? 'http://127.0.0.1:8080/');
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const platformHost = host => /(^|\.)(grok\.com|grok\.me|x\.ai|xai\.com)$/.test(host);
try {
  const context = await browser.newContext();
  const requests = [], errors = [], scripts = [];
  context.on('request', request => { if (platformHost(new URL(request.url()).hostname)) requests.push(request.url()); });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (new URL(response.url()).origin === new URL(url).origin && /javascript/.test(response.headers()['content-type'] ?? '')) {
      scripts.push(response.text());
    }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Upload every deck' }).waitFor();
  assert.equal(await page.title(), 'Command Table');
  assert.equal(await page.locator('script[src*="grok"], meta[name="grok-project-id"], meta[property="grok:app_id"], meta[property="x:creator"]').count(), 0);
  assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'), '/manifest.webmanifest');
  assert.equal(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'), '/icons/icon-180.png');
  assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), 'Command Table');
  const scriptOrigins = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => new URL(node.src).origin));
  assert.ok(scriptOrigins.every(origin => origin === new URL(url).origin), 'Executable scripts must be served by the app');
  const oldPopup = await context.request.get(new URL('/auth/popup?providerId=grok', url).href);
  assert.equal(oldPopup.status(), 404, 'The old platform sign-in endpoint must be gone');
  const manifestResponse = await context.request.get(new URL('/manifest.webmanifest', url).href);
  assert.equal(manifestResponse.status(), 200);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.name, 'Command Table');
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\/icons\//);
    const response = await context.request.get(new URL(icon.src, url).href);
    assert.equal(response.status(), 200);
    const png = await response.body();
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
  // Keep installed copies compatible without contacting a platform service.
  for (const path of ['/__grok/manifest.webmanifest', '/__grok/manifest.json']) {
    const response = await context.request.get(new URL(path, url).href);
    assert.equal(response.status(), 200);
    assert.deepEqual(await response.json(), manifest);
  }
  await page.goto(new URL('/?install=1&platform=ios', url).href, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Upload every deck' }).waitFor();
  const loadedScripts = await Promise.all(scripts);
  for (const script of loadedScripts) {
    assert.doesNotMatch(script, /grok-preview-bridge|grok-app-builder\/extensions|https:\/\/(?:[^/]*\.)?grok\.(?:com|me)/);
  }
  assert.deepEqual(requests, [], 'The app must not request Grok/xAI resources');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Independence checks passed: app-owned metadata, manifest, icons, legacy install compatibility, and no Grok/xAI scripts or requests.');
} finally { await browser.close(); }
