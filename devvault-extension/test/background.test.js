import {test} from 'node:test';import assert from 'node:assert/strict';
function store(){let d={};return {async setAccessLevel(){},async get(key){return {[key]:structuredClone(d[key])};},async set(values){Object.assign(d,structuredClone(values));},async remove(key){delete d[key];},async clear(){d={};}};}
const local=store(),session=store(),sync=store();let listener;
globalThis.chrome={storage:{local,session,sync},runtime:{id:'test-extension',getURL:p=>`chrome-extension://test-extension/${p}`,onMessage:{addListener:fn=>listener=fn}},alarms:{async create(){},async clear(){},onAlarm:{addListener(){}}},tabs:{onRemoved:{addListener(){}}}};
await import('../background.js');
const ui={id:'test-extension',url:'chrome-extension://test-extension/popup.html'},page={id:'test-extension',url:'http://localhost:3000/login',frameId:0,tab:{id:7}},a={href:page.url,title:'Project A - Login'},b={...a,title:'Project B - Login'};
const send=(sender,type,args={})=>new Promise(resolve=>listener({type,...args},sender,resolve));
test('save consent, exact project matching, update, lock and unlock',async()=>{
 assert((await send(ui,'setup',{password:'test-master-password'})).ok);
 const cap=await send(page,'capture',{...a,username:'a@example.test',password:'test-a'});assert(cap.pending);
 assert.deepEqual((await send(page,'suggest',a)).items,[]);
 assert((await send(page,'save',{token:cap.pending.token})).saved);
 const as=(await send(page,'suggest',a)).items;assert.equal(as.length,1);assert(!('password' in as[0]));
 assert.equal((await send(page,'fill',{...a,id:as[0].id})).password,'test-a');
 assert.deepEqual((await send(page,'suggest',b)).items,[]);assert.equal((await send(page,'fill',{...b,id:as[0].id})).ok,false);
 const second=await send(page,'capture',{...b,username:'b@example.test',password:'test-b'});assert((await send(page,'save',{token:second.pending.token})).saved);
 assert.equal((await send(page,'suggest',b)).items[0].username,'b@example.test');
 const update=await send(page,'capture',{...a,username:'a@example.test',password:'test-new'});assert(update.pending.update);assert((await send(page,'save',{token:update.pending.token})).saved);
 assert.equal((await send(page,'fill',{...a,id:as[0].id})).password,'test-new');
 const pending=await send(page,'capture',{...a,username:'c@example.test',password:'test-c'});assert((await send(page,'dismiss',{token:pending.pending.token})).ok);assert.equal((await send(page,'suggest',a)).items.length,1);
 assert.equal((await send(page,'list')).ok,false);assert.equal((await send({...page,frameId:1},'fill',{...a,id:as[0].id})).ok,false);
 const disk=JSON.stringify(await local.get('vault'));assert(!disk.includes('test-new'));assert(!disk.includes('a@example.test'));
 assert((await send(ui,'lock')).ok);assert((await send(page,'fill',{...a,id:as[0].id})).locked);assert.equal((await send(ui,'unlock',{password:'wrong'})).ok,false);assert((await send(ui,'unlock',{password:'test-master-password'})).ok);assert.equal((await send(ui,'list')).items.length,2);
});
test('manual add, edit, detail, duplicate prevention and encrypted transfer',async()=>{
 const entry={url:'http://localhost:3000/login',title:'Project C',username:'manual@example.test',password:'manual-secret'};
 assert((await send(ui,'upsert',{entry})).ok);assert.equal((await send(ui,'upsert',{entry})).ok,false);
 const id=(await send(ui,'list')).items.find(x=>x.username===entry.username).id;
 assert.equal((await send(ui,'detail',{id})).entry.password,'manual-secret');assert.equal((await send(page,'detail',{id})).ok,false);
 assert((await send(ui,'upsert',{entry:{...entry,id,password:'updated-secret'}})).ok);
 const {file}=await send(ui,'backup');assert.equal(file.format,'devvault-encrypted-v1');assert(!JSON.stringify(file).includes('updated-secret'));
 assert((await send(ui,'delete',{id})).ok);assert.equal((await send(ui,'import',{file,password:'incorrect'})).ok,false);
 const restored=await send(ui,'import',{file,password:'test-master-password'});assert.equal(restored.added,1);assert.equal(restored.skipped,2);
 const restoredId=(await send(ui,'list')).items.find(x=>x.username===entry.username).id;
 assert.equal((await send(ui,'detail',{id:restoredId})).entry.password,'updated-secret');
 const share=(await send(ui,'share',{ids:[restoredId],password:'team-passphrase-test'})).file;assert(share);
 assert.equal((await send(ui,'import',{file:share,password:'test-master-password'})).ok,false);
 assert((await send(ui,'delete',{id:restoredId})).ok);assert.equal((await send(ui,'import',{file:share,password:'team-passphrase-test'})).added,1);
});
test('opt-in sync snapshot, merge restore and delete',async()=>{
 assert.equal((await send(ui,'sync-push')).ok,false);assert((await send(ui,'sync-enable',{enabled:true})).ok);assert((await send(ui,'sync-push')).ok);
 const snapshot=(await sync.get('devvaultSnapshot')).devvaultSnapshot;assert(snapshot);assert(!JSON.stringify(snapshot).includes('manual@example.test'));
 const id=(await send(ui,'list')).items.find(x=>x.username==='manual@example.test').id;assert((await send(ui,'delete',{id})).ok);
 assert.equal((await send(ui,'sync-pull',{password:'test-master-password'})).added,1);assert((await send(ui,'sync-clear')).ok);assert.equal((await sync.get('devvaultSnapshot')).devvaultSnapshot,undefined);
});
test('master password rotation retains data and rejects old password',async()=>{
 assert.equal((await send(ui,'change-master',{oldPassword:'wrong',newPassword:'new-master-password'})).ok,false);
 assert((await send(ui,'change-master',{oldPassword:'test-master-password',newPassword:'new-master-password'})).ok);assert.equal((await send(ui,'status')).unlocked,false);
 assert.equal((await send(ui,'unlock',{password:'test-master-password'})).ok,false);assert((await send(ui,'unlock',{password:'new-master-password'})).ok);assert.equal((await send(ui,'list')).items.length,3);
});
test('a navigating tab can still save, but a foreign origin cannot',async()=>{
 const title='Project One — Login',href='http://localhost:3000/login';
 const cred={href,title,username:'race@example.test',password:'race-pw'};
 // While the page navigates away, or after an SPA pushes state, Chrome's tab URL and the href the
 // content script reports differ. That must not block the save: the path is not part of matching.
 for(const url of ['http://localhost:3000/dashboard','http://localhost:3000/login/step2','http://localhost:3000/']){
  const tab={id:'test-extension',url,frameId:0,tab:{id:21}};
  const cap=await send(tab,'capture',cred);assert(cap.pending,'capture must survive tab URL '+url);
  assert((await send(tab,'dismiss',{token:cap.pending.token})).ok);
  assert((await send(tab,'suggest',{href,title})).ok,'suggest must survive tab URL '+url);
 }
 // The origin is still enforced, so a page cannot claim another site's identity.
 for(const url of ['http://evil.example.test/login','https://localhost:3000/login','http://localhost:3001/login']){
  const tab={id:'test-extension',url,frameId:0,tab:{id:21}};
  assert.equal((await send(tab,'capture',cred)).ok,false,url+' must be refused');
  assert.equal((await send(tab,'suggest',{href,title})).ok,false,url+' must be refused');
 }
 // Subframes stay excluded.
 assert.equal((await send({id:'test-extension',url:href,frameId:3,tab:{id:21}},'capture',cred)).ok,false);
});
test('auto-lock timeout is configurable, validated and applied immediately',async()=>{
 const cfg=await send(ui,'lock-config');assert.equal(cfg.minutes,15);assert.equal(cfg.default,15);assert.deepEqual(cfg.choices,[1,5,15,30,60,120,240]);
 // Only offered values are accepted: no disabling the lock, no absurd window, no injection.
 for(const bad of [0,-5,7,99999,null,undefined,Infinity,NaN,'abc',{},[],'60; DROP'])assert.equal((await send(ui,'set-lock',{minutes:bad})).ok,false,JSON.stringify(bad)+' must be rejected');
 assert.equal((await send(ui,'lock-config')).minutes,15,'a rejected value must not be stored');
 // A numeric string is coerced then checked against the allow-list, and stored as a number.
 assert.equal((await send(ui,'set-lock',{minutes:'30'})).minutes,30);assert.equal((await send(ui,'lock-config')).minutes,30);
 assert((await send(ui,'set-lock',{minutes:15})).ok);
 const before=(await session.get('session')).session.expires;
 assert.equal((await send(ui,'set-lock',{minutes:60})).minutes,60);
 const after=(await session.get('session')).session.expires;
 assert(after>before,'the open session must be extended immediately, not only at next unlock');
 assert(Math.abs(after-(Date.now()+60*60*1000))<5000,'expiry must reflect the new timeout');
 assert.equal((await send(ui,'lock-config')).minutes,60);
 // The shorter end of the range must apply to a fresh unlock too.
 assert((await send(ui,'set-lock',{minutes:1})).ok);assert((await send(ui,'lock')).ok);
 assert((await send(ui,'unlock',{password:'new-master-password'})).ok);
 const fresh=(await session.get('session')).session.expires;
 assert(Math.abs(fresh-(Date.now()+60*1000))<5000,'unlock must use the configured timeout');
 // A corrupted stored value falls back to the default instead of never locking.
 await local.set({lockMinutes:0});assert.equal((await send(ui,'lock-config')).minutes,15);
 assert((await send(ui,'set-lock',{minutes:15})).ok);
 // Reading or changing the setting requires the popup and an unlocked vault.
 assert.equal((await send(page,'lock-config')).ok,false);assert.equal((await send(page,'set-lock',{minutes:60})).ok,false);
 assert((await send(ui,'lock')).ok);assert.equal((await send(ui,'set-lock',{minutes:60})).ok,false);
 assert((await send(ui,'unlock',{password:'new-master-password'})).ok);
 assert.equal((await send(ui,'lock-config')).minutes,15,'a locked-vault attempt must not change the setting');
});
test('one login can be linked to a second host, and a locked capture waits for unlock',async()=>{
 const title='Linked Project — Login';
 const home={id:'test-extension',url:'http://localhost:4000/login',frameId:0,tab:{id:31}};
 const live={id:'test-extension',url:'http://dev.example.test/login',frameId:0,tab:{id:32}};
 const other={id:'test-extension',url:'https://unrelated.example.test/login',frameId:0,tab:{id:33}};
 const at=(t,path='/login')=>({href:new URL(path,t.url).href,title});
 // Save on localhost only.
 const cap=await send(home,'capture',{...at(home),username:'dev@example.test',password:'linked-pw'});
 assert((await send(home,'save',{token:cap.pending.token})).saved);
 const id=(await send(ui,'list')).items.find(x=>x.username==='dev@example.test').id;
 assert.equal((await send(live,'suggest',at(live))).items.length,0,'a different host must not match yet');
 // Link the remote host to that same login.
 const linked=await send(ui,'add-host',{id,url:'http://dev.example.test/login'});
 assert.deepEqual(linked.hosts.sort(),['http://dev.example.test','http://localhost']);
 assert.equal((await send(live,'suggest',at(live))).items.length,1,'the linked host must now match');
 const livePort={id:'test-extension',url:'http://dev.example.test:9999/x',frameId:0,tab:{id:32}};
 assert.equal((await send(livePort,'suggest',{href:'http://dev.example.test:9999/x',title})).items.length,1,'port stays ignored on a linked host');
 assert.equal((await send(live,'fill',{...at(live),id})).password,'linked-pw');
 assert.equal((await send(home,'suggest',at(home))).items.length,1,'the original host must keep working');
 assert.equal((await send(other,'suggest',at(other))).items.length,0,'an unlinked host must not match');
 assert.equal((await send(ui,'list')).items.filter(x=>x.site.title==='linked project — login').length,1,'still one entry, not two');
 // Linking is validated and cannot be driven from a page.
 assert.equal((await send(ui,'add-host',{id,url:'file:///etc/passwd'})).ok,false);
 assert.equal((await send(ui,'add-host',{id,url:'not a url'})).ok,false);
 assert.equal((await send(ui,'add-host',{id:'missing',url:'http://x.example.test'})).ok,false);
 assert.equal((await send(live,'add-host',{id,url:'http://evil.example.test'})).ok,false,'a page must not link hosts');
 // Unlinking works, and the original host cannot be removed.
 assert.equal((await send(ui,'remove-host',{id,host:'http://localhost'})).ok,false);
 assert.deepEqual((await send(ui,'remove-host',{id,host:'http://dev.example.test'})).hosts,['http://localhost']);
 assert.equal((await send(live,'suggest',at(live))).items.length,0,'unlinking must stop matching');
 // Links survive an encrypted backup round trip.
 assert((await send(ui,'add-host',{id,url:'http://dev.example.test'})).ok);
 const {file}=await send(ui,'backup');assert((await send(ui,'delete',{id})).ok);
 assert.equal((await send(ui,'import',{file,password:'new-master-password'})).added,1);
 assert.equal((await send(live,'suggest',at(live))).items.length,1,'imported entry must keep its linked host');
 const restored=(await send(ui,'list')).items.find(x=>x.username==='dev@example.test').id;
 // A capture while locked is held in memory and becomes a save prompt on unlock.
 assert((await send(ui,'lock')).ok);
 const whileLocked=await send(live,'capture',{...at(live),username:'held@example.test',password:'held-pw'});
 assert.equal(whileLocked.locked,true);assert.equal(whileLocked.held,true,'the capture must be held');
 assert.equal((await send(live,'pending')).pending,undefined,'nothing may be readable while locked');
 assert((await send(ui,'unlock',{password:'new-master-password'})).ok);
 const prompt=(await send(live,'pending')).pending;
 assert(prompt,'unlocking must produce the held save prompt');
 assert.equal(prompt.username,'held@example.test');
 assert((await send(live,'save',{token:prompt.token})).saved);
 assert.equal((await send(live,'detail',{id:(await send(ui,'list')).items.find(x=>x.username==='held@example.test').id})).ok,false);
 // Locking deliberately discards anything still held.
 assert((await send(ui,'lock')).ok);
 assert.equal((await send(live,'capture',{...at(live),username:'dropped@example.test',password:'x'})).held,true);
 assert((await send(ui,'unlock',{password:'new-master-password'})).ok);
 assert((await send(ui,'lock')).ok);
 assert((await send(ui,'unlock',{password:'new-master-password'})).ok);
 assert.equal((await send(live,'pending')).pending,undefined,'a manual lock must drop held captures');
 assert((await send(ui,'delete',{id:restored})).ok);
 assert((await send(ui,'delete',{id:(await send(ui,'list')).items.find(x=>x.username==='held@example.test').id})).ok);
});
test('retired updater commands cannot contact a native host or change the vault',async()=>{
 const before=await local.get('vault');let called=false;chrome.runtime.sendNativeMessage=async()=>{called=true;throw Error('Native host must not be called');};
 for(const type of ['native-status','native-verify','native-apply']){
  assert.equal((await send(ui,type,{zip:'abc'})).ok,false);
  assert.equal((await send(page,type,{zip:'abc',href:'http://localhost:3000/login',title:'Project A'})).ok,false);
 }
 assert.equal(called,false);assert.deepEqual(await local.get('vault'),before);assert.equal((await send(ui,'list')).items.length,3);
});
