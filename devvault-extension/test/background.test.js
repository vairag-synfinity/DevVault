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
test('retired updater commands cannot contact a native host or change the vault',async()=>{
 const before=await local.get('vault');let called=false;chrome.runtime.sendNativeMessage=async()=>{called=true;throw Error('Native host must not be called');};
 for(const type of ['native-status','native-verify','native-apply']){
  assert.equal((await send(ui,type,{zip:'abc'})).ok,false);
  assert.equal((await send(page,type,{zip:'abc',href:'http://localhost:3000/login',title:'Project A'})).ok,false);
 }
 assert.equal(called,false);assert.deepEqual(await local.get('vault'),before);assert.equal((await send(ui,'list')).items.length,3);
});
