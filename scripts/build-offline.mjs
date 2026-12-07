import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
const root = resolve(process.argv[2] ?? '.vercel/output/static');
async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}
const files = (await walk(root)).filter(p => /\.(js|css|woff2?|svg|png|webmanifest)$/.test(p) && !p.endsWith('/sw.js')).sort();
if (!files.some(p => p.endsWith('.js'))) throw new Error('No built app scripts; refusing to generate an incomplete offline cache.');
const template = await readFile('scripts/offline-worker.js', 'utf8');
const hash = createHash('sha256').update(template);
for (const file of files) hash.update(file.slice(root.length)).update(await readFile(file));
if (process.argv[2]) hash.update(await readFile(resolve(root, 'index.html')));
const version = hash.digest('hex').slice(0, 16);
const assets = files.map(p => '/' + relative(root, p).replaceAll('\\', '/'));
await writeFile(resolve(root, 'sw.js'), template.replace('__OFFLINE_BUILD__', JSON.stringify({ version, assets })));
console.log(`Offline app cache: ${assets.length} assets, version ${version}`);
