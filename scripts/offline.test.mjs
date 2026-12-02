import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8');
function worker({failAsset = false, version = 'test', stores = new Map()} = {}) {
  const handlers = {}; let offline = false;
  const caches = { keys: async () => [...stores.keys()], delete: async k => stores.delete(k), open: async k => {
    if (!stores.has(k)) stores.set(k,new Map()); const store = stores.get(k);
    return { addAll: async paths => { if (failAsset) throw Error('Download failed'); paths.forEach(p=>store.set(p,new Response(p))); }, put: async(k,v)=>store.set(k,v), match: async k => store.get(k) };
  }};
  class RequestStub { constructor(url, options) { this.url=url; Object.assign(this,options); } }
  const self = { location: { origin:'https://table.test' }, clients:{claim:async()=>{}}, addEventListener:(name,fn)=>{handlers[name]=fn;} };
  vm.runInNewContext(source.replace('__OFFLINE_BUILD__', JSON.stringify({version,assets:['/assets/app.js','/assets/app.css']})), {self,caches,URL,Request:RequestStub,fetch:async()=>{if(offline)throw Error('Offline');return new Response('<html>Command Table</html>',{headers:{'content-type':'text/html'}});}});
  return {stores, setOffline:()=>{offline=true;}, event: async(name,extra={})=>{let promise;handlers[name]({...extra,waitUntil:p=>{promise=p;},respondWith:p=>{promise=p;}});return await promise;}};
}
test('cold navigation and app assets resolve after network disconnect', async()=>{
 const w=worker(); await w.event('install'); await w.event('activate'); w.setOffline();
 const page=await w.event('fetch',{request:{url:'https://table.test/',method:'GET',mode:'navigate'}});
 assert.match(await page.text(),/Command Table/);
 const asset=await w.event('fetch',{request:{url:'https://table.test/assets/app.js',method:'GET',mode:'cors'}});
 assert.equal(await asset.text(),'/assets/app.js');
 let status; await w.event('message',{data:{type:'OFFLINE_STATUS'},ports:[{postMessage:x=>{status=x;}}]});assert.equal(status.ready,true);
});
test('failed installation removes partial cache',async()=>{
 const w=worker({failAsset:true});await assert.rejects(w.event('install'));assert.equal(w.stores.size,0);
});
test('worker leaves auth, API, external requests and install tutorial alone',async()=>{
 const w=worker();for(const url of ['https://table.test/api/auth','https://table.test/?install=1','https://api.scryfall.com/cards/collection']) assert.equal(await w.event('fetch',{request:{url,method:'GET',mode:'navigate'}}),undefined);
});
test('waiting update preserves the running shell; activation only removes old app shells', async () => {
  const old = worker({version:'old'}); await old.event('install'); await old.event('activate');
  old.stores.set('unrelated-cache', new Map([['keep', new Response('keep')]]));
  const update = worker({version:'new', stores:old.stores}); await update.event('install');
  assert.ok(old.stores.has('command-table-shell-old'), 'Existing tabs still need their shell');
  assert.ok(old.stores.has('command-table-shell-new'));
  old.setOffline();
  assert.match(await (await old.event('fetch',{request:{url:'https://table.test/',method:'GET',mode:'navigate'}})).text(), /Command Table/);
  await update.event('activate');
  assert.deepEqual([...old.stores.keys()].sort(), ['command-table-shell-new','unrelated-cache']);
});
test('failed update leaves the previous offline installation usable', async () => {
  const old = worker({version:'old'}); await old.event('install');
  const update = worker({version:'new', stores:old.stores, failAsset:true});
  await assert.rejects(update.event('install'));
  assert.deepEqual([...old.stores.keys()], ['command-table-shell-old']);
  old.setOffline();
  assert.match(await (await old.event('fetch',{request:{url:'https://table.test/',method:'GET',mode:'navigate'}})).text(), /Command Table/);
});
test('offline readiness detects an evicted asset', async () => {
  const w = worker(); await w.event('install');
  w.stores.get('command-table-shell-test').delete('/assets/app.css');
  let status; await w.event('message',{data:{type:'OFFLINE_STATUS'},ports:[{postMessage:value=>{status=value;}}]});
  assert.equal(status.ready, false);
});
