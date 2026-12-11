import {strong,credential,mergeItems,encodeVault,makeShare,decodeBackup} from './transfer.js';
import {random,derive,seal,open,identity,same,scope,hostsOf,normalizeHost} from './vault.js';
const L=chrome.storage.local,S=chrome.storage.session, PENDING_TTL=2*60*1000;
// Auto-lock timeout, configurable in Settings. Only these values are accepted, so a stored value
// cannot disable locking or set an absurd window; anything unrecognized falls back to the default.
export const LOCK_CHOICES=[1,5,15,30,60,120,240], DEFAULT_LOCK=15;
async function lockMinutes(){const n=Number((await L.get('lockMinutes')).lockMinutes);return LOCK_CHOICES.includes(n)?n:DEFAULT_LOCK;}
const lockTTL=async()=>await lockMinutes()*60*1000;
const C=chrome.storage.sync;
// Restrict storage to extension pages and the service worker. Retried on failure instead of being
// cached once: a single rejected call used to leave every later request failing until the service
// worker restarted, which looked like "DevVault stopped working until I reloaded the page".
let ready=null;
function init(){if(!ready)ready=Promise.all([C?.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),L.setAccessLevel?.({accessLevel:'TRUSTED_CONTEXTS'}),S.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})]).catch(e=>{ready=null;throw e;});return ready;}
let queue=Promise.resolve();
function serial(fn){const p=queue.then(init).then(fn);queue=p.catch(()=>{});return p;}
async function lock(){held.clear();await S.clear();await chrome.alarms.clear('vault-lock');}
async function session(touch=false){let {session}=await S.get('session');if(!session||session.expires<=Date.now()){if(session)await lock();return null;}if(touch){session.expires=Date.now()+await lockTTL();await S.set({session});await chrome.alarms.create('vault-lock',{when:session.expires});}return session;}
async function unlock(raw){const expires=Date.now()+await lockTTL();await S.set({session:{raw,expires}});await chrome.alarms.create('vault-lock',{when:expires});}
async function load(s){const {vault}=await L.get('vault');if(!vault)throw Error('Set up DevVault first');return {vault,items:await open(s.raw,vault.blob)};}
async function write(s,vault,items){await L.set({vault:{...vault,blob:await seal(s.raw,items)}});}
const meta = ({id,site,username,updatedAt})=>({id,site,username,updatedAt});
const validLogin = m => typeof m.username==='string'&&typeof m.password==='string'&&!!m.username.trim()&&!!m.password&&m.username.length<=2048&&m.password.length<=4096;
// A login captured while the vault was locked, so there is no key to encrypt it with. Held in the
// service worker's memory only — never written to storage, and dropped when the worker stops, the
// tab closes or PENDING_TTL passes. Released into the normal encrypted save prompt on unlock.
const held=new Map();
function holdCapture(tab,site,m){if(tab==null||!validLogin(m))return false;if(held.size>=20)held.clear();held.set(tab,{expires:Date.now()+PENDING_TTL,site,username:m.username,password:m.password});return true;}
async function releaseHeld(raw){
 const now=Date.now(),waking=[...held];held.clear();
 const live=waking.filter(([,h])=>h.expires>now);if(!live.length)return;
 let items;try{const {vault}=await L.get('vault');items=await open(raw,vault.blob);}catch{return;}
 for(const [tab,h] of live){
  try{
   const existing=items.find(x=>same(x.site,h.site)&&x.username===h.username);
   if(existing?.password===h.password)continue;
   const p={token:crypto.randomUUID(),site:h.site,username:h.username,password:h.password,update:!!existing};
   await S.set({[`pending:${tab}`]:{expires:now+PENDING_TTL,blob:await seal(raw,p)}});
   chrome.tabs?.sendMessage?.(tab,{type:'refresh'})?.catch?.(()=>{});
  }catch{}
 }
}
// The origin must match the tab Chrome sees, which is what stops a page claiming another site's
// identity. The pathname is deliberately not compared: it plays no part in matching since 0.3.0,
// and while a page is navigating or an SPA has just pushed state, the tab URL and the href the
// content script reports legitimately differ — which used to reject the save with 'Invalid page'.
function pageSite(m,sender){const i=identity(m.href,m.title);if(!sender.tab||sender.frameId!==0||new URL(sender.url).origin!==i.origin)throw Error('Invalid page');return i;}
function extensionPage(sender){return sender.url?.split(/[?#]/)[0]===chrome.runtime.getURL('popup.html');}
async function handle(m,sender){
 if(!m || sender.id!==chrome.runtime.id)throw Error('Unauthorized');
 const ui=extensionPage(sender), tab=sender.tab?.id, pendingKey=`pending:${tab}`;
 if(m.type==='status'){return {initialized:!!(await L.get('vault')).vault,unlocked:!!await session()};}
 if(['setup','unlock','lock','list','delete','detail','upsert','backup','import','change-master','share','sync-status','sync-enable','sync-push','sync-pull','sync-clear','lock-config','set-lock','add-host','remove-host'].includes(m.type)){
  if(!ui)throw Error('Extension popup required');
  if(m.type==='lock'){await lock();return {};}
  if(m.type==='setup'||m.type==='unlock'){
   const {vault}=await L.get('vault');if(typeof m.password!=='string'||m.password.length>1024)throw Error('Invalid master password');
   if(m.type==='setup') {if(vault)throw Error('Vault already exists');if(m.password.length<12)throw Error('Use at least 12 characters');const salt=random(16),raw=await derive(m.password,salt);await L.set({vault:{version:1,salt,blob:await seal(raw,[])}});await unlock(raw);}
   else {if(!vault)throw Error('Set up the vault first');const raw=await derive(m.password,vault.salt);try{await open(raw,vault.blob);}catch{throw Error('Incorrect master password');}await unlock(raw);await releaseHeld(raw);}
   return {};
  }
  const s=await session(true);if(!s)throw Error('Vault locked');const {vault,items}=await load(s);
  if(m.type==='list')return {items:items.map(meta)};
  if(m.type==='detail'){const entry=items.find(x=>x.id===m.id);if(!entry)throw Error('Login not found');return {entry};}
  if(m.type==='upsert'){const v=credential(m.entry);const old=items.find(x=>x.id===m.entry.id);if(m.entry.id&&!old)throw Error('Login not found');if(items.some(x=>x.id!==old?.id&&same(x.site,v.site)&&x.username===v.username))throw Error('This account already exists. Edit the existing login.');const entry={...v,id:old?.id||crypto.randomUUID(),updatedAt:Date.now()};await write(s,vault,[...items.filter(x=>x.id!==entry.id),entry]);return {};}
  if(m.type==='backup')return {file:encodeVault(vault)};
  if(m.type==='import'||m.type==='sync-pull'){
    if(m.type==='sync-pull'&&!(await L.get('syncEnabled')).syncEnabled)throw Error('Enable cloud sync first');
    const file=m.type==='import'?m.file:(await C.get('devvaultSnapshot')).devvaultSnapshot;
    if(!file)throw Error('No cloud snapshot available.');const incoming=await decodeBackup(file,m.password);const result=mergeItems(items,incoming);await write(s,vault,result.items);return {added:result.added,skipped:result.skipped};
  }
  if(m.type==='change-master'){strong(m.newPassword);if(typeof m.oldPassword!=='string'||m.oldPassword.length>1024)throw Error('Invalid master password');try{await open(await derive(m.oldPassword,vault.salt),vault.blob);}catch{throw Error('Incorrect current master password');}const salt=random(16),raw=await derive(m.newPassword,salt);await L.set({vault:{version:1,salt,blob:await seal(raw,items)}});await lock();return {};}
  if(m.type==='share'){if(!Array.isArray(m.ids)||!m.ids.length)throw Error('Select at least one account');const selected=items.filter(x=>m.ids.includes(x.id));if(selected.length!==new Set(m.ids).size)throw Error('Account not found');return {file:await makeShare(selected,m.password)};}
  if(m.type==='add-host'||m.type==='remove-host'){
   const entry=items.find(x=>x.id===m.id);if(!entry)throw Error('Login not found');
   const host=normalizeHost(m.host??m.url);if(!host)throw Error('Only http and https sites can be linked');
   const own=scope(entry.site);
   let hosts=(Array.isArray(entry.site.hosts)?entry.site.hosts:[]).map(normalizeHost).filter(Boolean);
   if(m.type==='add-host'){
    if(host===own||hosts.includes(host))return {hosts:hostsOf(entry.site)};
    if(hosts.length>=20)throw Error('That login already covers 20 sites');
    hosts=[...hosts,host];
   }else{
    if(host===own)throw Error('Cannot unlink the site this login was saved on');
    hosts=hosts.filter(h=>h!==host);
   }
   const site={...entry.site};if(hosts.length)site.hosts=hosts;else delete site.hosts;
   // Linking must not create two entries that both claim the same host, title and username.
   if(items.some(x=>x.id!==entry.id&&same(x.site,site)&&x.username===entry.username))throw Error('Another login for this username already covers that site');
   await write(s,vault,[...items.filter(x=>x.id!==entry.id),{...entry,site,updatedAt:Date.now()}]);
   return {hosts:hostsOf(site)};
  }
  if(m.type==='lock-config')return {minutes:await lockMinutes(),choices:LOCK_CHOICES,default:DEFAULT_LOCK};
  if(m.type==='set-lock'){const n=Number(m.minutes);if(!LOCK_CHOICES.includes(n))throw Error('Choose a supported auto-lock timeout');
   await L.set({lockMinutes:n});
   // Apply to the open session immediately rather than only from the next unlock.
   const expires=Date.now()+n*60*1000;await S.set({session:{...s,expires}});await chrome.alarms.create('vault-lock',{when:expires});return {minutes:n};}
  if(m.type==='sync-status')return {enabled:!!(await L.get('syncEnabled')).syncEnabled,available:!!C};
  if(m.type==='sync-enable'){if(!C)throw Error('Cloud storage unavailable');await L.set({syncEnabled:m.enabled===true});return {};}
  if(m.type==='sync-clear'){if(!C)throw Error('Cloud storage unavailable');await C.remove('devvaultSnapshot');return {};}
  if(m.type==='sync-push'){if(!C||!(await L.get('syncEnabled')).syncEnabled)throw Error('Enable cloud sync first');const file=encodeVault(vault);if(new TextEncoder().encode('devvaultSnapshot'+JSON.stringify(file)).length>8192)throw Error('Vault exceeds the 8 KB cloud snapshot limit. Use an encrypted file backup.');await C.set({devvaultSnapshot:file});return {};}

  if(m.type==='delete'){await write(s,vault,items.filter(x=>x.id!==m.id));return {};}
 }
 if(!sender.tab||sender.frameId!==0)throw Error('Page context required');
 if(m.type==='pending'||m.type==='dismiss'||m.type==='save'){
  const s=await session(m.type==='save');if(!s)return {locked:true};
  const pending=(await S.get(pendingKey))[pendingKey];if(!pending)return {};
  if(pending.expires<=Date.now()){await S.remove(pendingKey);return {};}
  const p=await open(s.raw,pending.blob);if(new URL(sender.url).origin!==p.site.origin)return {};
  if(m.type==='pending')return {pending:{token:p.token,site:p.site,username:p.username,update:p.update}};
  if(m.token!==p.token)throw Error('Expired save request');
  if(m.type==='dismiss'){await S.remove(pendingKey);return {};}
  const {vault,items}=await load(s);const existing=items.find(x=>same(x.site,p.site)&&x.username===p.username);
  const entry={id:existing?.id||crypto.randomUUID(),site:p.site,username:p.username,password:p.password,updatedAt:Date.now()};
  await write(s,vault,[...items.filter(x=>x.id!==entry.id),entry]);await S.remove(pendingKey);return {saved:true};
 }
 const site=pageSite(m,sender);const s=await session(m.type==='fill'||m.type==='capture');
 if(!s)return m.type==='capture'?{locked:true,held:holdCapture(tab,site,m)}:{locked:true};
 const {items}=await load(s);const matches=items.filter(x=>same(x.site,site));
 if(m.type==='suggest')return {items:matches.map(meta)};
 if(m.type==='fill'){const x=matches.find(x=>x.id===m.id);if(!x)throw Error('No matching login for this site and page title');return {username:x.username,password:x.password};}
 if(m.type==='capture'){
  if(!validLogin(m))throw Error('Invalid login');
  const existing=matches.find(x=>x.username===m.username);if(existing?.password===m.password)return {alreadySaved:true};
  const previous=(await S.get(pendingKey))[pendingKey];if(previous?.expires>Date.now()){const p=await open(s.raw,previous.blob);if(same(p.site,site)&&p.username===m.username&&p.password===m.password)return {pending:{token:p.token,site:p.site,username:p.username,update:p.update}};}
  const p={token:crypto.randomUUID(),site,username:m.username,password:m.password,update:!!existing};
  await S.set({[pendingKey]:{expires:Date.now()+PENDING_TTL,blob:await seal(s.raw,p)}});return {pending:{token:p.token,site,username:p.username,update:p.update}};
 }
 throw Error('Unknown action');
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{serial(()=>handle(m,sender)).then(result=>reply({ok:true,...result}),e=>reply({ok:false,error:e.message||'Unexpected error'}));return true;});
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='vault-lock')serial(()=>session()).catch(()=>{});});
chrome.tabs.onRemoved.addListener(id=>{held.delete(id);serial(()=>S.remove(`pending:${id}`)).catch(()=>{});});
// Reloading or updating the extension detaches the content script from pages that are already
// open, so DevVault appeared dead on them until each tab was reloaded by hand. Re-inject into
// matching tabs instead. content.js guards against running twice in the same frame.
async function reinject(){
 try{const tabs=await chrome.tabs.query({url:['http://*/*','https://*/*']});
  for(const t of tabs){if(t.id==null)continue;
   try{await chrome.scripting.executeScript({target:{tabId:t.id,allFrames:false},files:['content.js']});}catch{}}
 }catch{}
}
chrome.runtime.onInstalled?.addListener(()=>{if(chrome.scripting&&chrome.tabs?.query)reinject();});
