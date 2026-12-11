(()=>{
'use strict';
// The service worker re-injects this file after the extension is reloaded or updated, so a frame
// that already has a live copy must not register a second set of listeners.
if(window.__devvaultLoaded)return;window.__devvaultLoaded=true;
const api=async(type,args={})=>{try{return await chrome.runtime.sendMessage({type,...args});}catch{return {ok:false,error:'Extension unavailable; reload this page.'};}};
const context=()=>({href:location.href,title:document.title});
const key=()=>location.origin+location.pathname+'\n'+document.title.trim().replace(/\s+/g,' ').toLowerCase();
// True on a remote plain-HTTP page, where anything filled or saved crosses the network readable.
const insecure=()=>location.protocol==='http:'&&!['localhost','127.0.0.1','[::1]','::1'].includes(location.hostname);
const INSECURE_WARNING='This site is not encrypted (HTTP). Passwords sent from this page can be read on the network. Use development credentials only.';
const visible=e=>e instanceof HTMLInputElement&&!e.disabled&&!e.readOnly&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
function findPair(root=document,preferred){
 const passwords=[...root.querySelectorAll('input[type=password]')].filter(visible);
 if(passwords.length!==1)return null;const password=passwords[0];if(password.autocomplete==='new-password')return null;
 const scope=password.form||root;const inputs=[...scope.querySelectorAll('input')].filter(e=>visible(e)&&['text','email','tel'].includes(e.type)&&!['one-time-code','new-password'].includes(e.autocomplete));
 const rank=e=>e.autocomplete==='username'?100:e.type==='email'?80:/user|email|login|account|phone/i.test(e.name+' '+e.id+' '+e.placeholder)?60:10;
 inputs.sort((a,b)=>rank(b)-rank(a));const username=preferred&&inputs.includes(preferred)&&rank(preferred)>=rank(inputs[0])?preferred:inputs[0];
 return username?{username,password}:null;
}
// Label text that marks a button as the one submitting a login, for apps whose login control is not
// a real submit button. Widened beyond log in / sign in, which missed Continue, Next and similar.
const LOGIN_TEXT=/\b(log[ -]?in|login|sign[ -]?in|signin|log[ -]?on|continue|submit|next|proceed|access|authenticate|verify|unlock|enter)\b/i;
function pairFor(el){if(!(el instanceof HTMLInputElement))return null;const p=findPair(el.form||document,el);return p&&(el===p.username||el===p.password)?p:null;}
let suggestion,saveUI,noticeUI,focusPair,revision=0,lastKey=key(),lastCapture=0,typed=false,snapshot=null;
const style=`:host{all:initial;position:fixed;z-index:2147483647;font:13px/1.45 system-ui,sans-serif;color:#edf0f4;color-scheme:dark}
*{box-sizing:border-box}
.panel{background:#202328;border:1px solid #41464f;border-radius:8px;padding:12px;box-shadow:0 6px 20px #0005;width:300px;max-width:calc(100vw - 20px);font:13px/1.45 system-ui,sans-serif;color:#edf0f4;max-height:calc(100vh - 32px);overflow:auto;scrollbar-width:thin;scrollbar-color:#484d56 transparent}
.head{display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:650;margin-bottom:6px;gap:8px}
.sub{color:#aeb5bf;overflow-wrap:anywhere;margin:4px 0 10px}
button{font:inherit;font-size:12px;font-weight:550;border:1px solid #41464f;border-radius:6px;cursor:pointer;background:#272a30;color:#edf0f4;padding:7px 10px;min-height:33px}
button:hover{background:#33373f;border-color:#565c67}
button:focus-visible{outline:2px solid #96b7ff;outline-offset:2px}
button.primary{background:#4a72bf;border-color:#4a72bf;color:#fff;font-weight:600}
button.primary:hover{background:#3b61ac;border-color:#3b61ac}
button.account{display:block;width:100%;text-align:left;margin:5px 0;overflow-wrap:anywhere;background:#181a1e}
button.account:hover{background:#303b4d;border-color:#627da9}
.buttons{display:flex;gap:8px;justify-content:flex-end}
.close{padding:0 8px;background:transparent;border-color:transparent;color:#aeb5bf;font-size:20px;min-height:28px;line-height:1}
.note{color:#aeb5bf;font-size:11px;margin-top:9px;overflow-wrap:anywhere}
.warn{color:#ffcf8f;font-size:11px;margin-top:9px;padding:7px 8px;border:1px solid #6d5325;border-radius:6px;background:#2a2217;overflow-wrap:anywhere}
@media(prefers-reduced-motion:no-preference){button{transition:background-color .12s,border-color .12s}}
`;
function panel(kind){const host=document.createElement('div');host.dataset.devvault=kind;const shadow=host.attachShadow({mode:'closed'});const css=document.createElement('style');css.textContent=style;const div=document.createElement('div');div.className='panel';shadow.append(css,div);(document.body||document.documentElement).append(host);return {host,div};}
function node(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;}
function button(text,cls,fn){const b=node('button',text,cls);b.type='button';b.addEventListener('click',e=>{if(e.isTrusted)fn();});return b;}
function heading(ui,text,close){const h=node('div','','head');h.append(node('span',text),button('×','close',close));ui.div.append(h);}
function hideSuggestions(){revision++;suggestion?.host.remove();suggestion=null;}
function hideSave(){saveUI?.host.remove();saveUI=null;}
function hideNotice(){noticeUI?.host.remove();noticeUI=null;}
// Shown when a login was detected but no save prompt can be offered, so the attempt is not silent.
function showNotice(title,text){hideNotice();noticeUI=panel('notice');Object.assign(noticeUI.host.style,{top:'16px',right:'16px'});heading(noticeUI,title,hideNotice);noticeUI.div.append(node('div',text,'note'));}
function reposition(){if(!suggestion||!focusPair)return;const el=focusPair.anchor;if(!visible(el)){hideSuggestions();return;}const r=el.getBoundingClientRect(), h=suggestion.host.getBoundingClientRect().height||120;Object.assign(suggestion.host.style,{left:Math.max(8,Math.min(r.left,innerWidth-308))+'px',top:Math.max(8,r.bottom+h+12<innerHeight?r.bottom+5:r.top-h-5)+'px'});}
function setValue(el,v){const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
async function fill(id,pair,expected){if(key()!==expected||!visible(pair.username)||!visible(pair.password))return {ok:false,error:'Page changed; choose again.'};const r=await api('fill',{...context(),id});if(!r.ok||r.locked)return {ok:false,error:r.error||'Vault locked'};if(key()!==expected||!visible(pair.username)||!visible(pair.password))return {ok:false,error:'Page changed; choose again.'};setValue(pair.username,r.username);setValue(pair.password,r.password);hideSuggestions();return {ok:true};}
async function suggest(pair,anchor){hideSuggestions();const rev=revision,expected=key();focusPair={...pair,anchor};if(!document.title.trim())return;const r=await api('suggest',context());if(rev!==revision||expected!==key()||!visible(anchor))return;
 // Say why nothing appeared instead of failing silently; this is what made a stale content script
 // after an extension reload look like DevVault being randomly broken.
 if(!r.ok){if(r.error)showNotice('DevVault could not read this page',r.error);return;}
 if(!r.locked&&!r.items?.length)return;
 suggestion=panel('suggest');heading(suggestion,'DevVault',hideSuggestions);suggestion.div.append(node('div',document.title,'sub'));
 if(r.locked){suggestion.div.append(node('div','Unlock DevVault from the toolbar to see saved logins.','note'));}else{for(const item of r.items){suggestion.div.append(button(item.username,'account',async()=>{const result=await fill(item.id,pair,expected);if(!result.ok&&suggestion)suggestion.div.append(node('div',result.error,'note'));}));}suggestion.div.append(node('div','Matched by site and page title. Click to fill.','note'));if(insecure())suggestion.div.append(node('div',INSECURE_WARNING,'warn'));}reposition();}
function showSave(p){if(!p||saveUI?.token===p.token)return;hideSave();hideNotice();hideSuggestions();saveUI=panel('save');saveUI.token=p.token;Object.assign(saveUI.host.style,{top:'16px',right:'16px'});const dismiss=async()=>{await api('dismiss',{token:p.token});hideSave();};heading(saveUI,p.update?'Update password?':'Save password?',dismiss);saveUI.div.append(node('div',p.site.displayTitle+' · '+p.site.origin+p.site.path,'sub'),node('div',p.username,'sub'));const row=node('div','','buttons');row.append(button('Not now','',dismiss),button(p.update?'Update':'Save','primary',async()=>{const r=await api('save',{token:p.token});if(r.ok&&r.saved){hideSave();}else if(saveUI){saveUI.div.append(node('div',r.error||'Vault locked or request expired.','note'));}}));saveUI.div.append(row,node('div','Save locally in your encrypted vault. Verify the login succeeded.','note'));if(insecure())saveUI.div.append(node('div',INSECURE_WARNING,'warn'));}
async function checkPending(){const r=await api('pending');if(r.ok&&r.pending)showSave(r.pending);}
function captureValues(username,password){if(!username?.trim()||!password)return;
 if(Date.now()-lastCapture<250)return;lastCapture=Date.now();
 // A login was detected, so never fail silently: every outcome below explains itself.
 if(!document.title.trim()){showNotice('Cannot save this login','DevVault identifies a project by its page title, and this page has none. Give the page a stable title, then sign in again.');return;}
 api('capture',{...context(),username,password}).then(r=>{
  if(r.pending)showSave(r.pending);
  else if(r.locked)showNotice('DevVault is locked',r.held
   ?'Unlock DevVault from the toolbar within 2 minutes and the save prompt will appear for this login. Nothing is written to disk until you choose Save.'
   :'Unlock DevVault from the toolbar, then sign in again to save this login. The password you just typed was not stored.');
  else if(!r.ok&&r.error)showNotice('Could not save this login',r.error);});}
function capture(pair){if(pair)captureValues(pair.username.value,pair.password.value);}
document.addEventListener('focusin',e=>{const p=pairFor(e.target);if(p)suggest(p,e.target);else if(e.target?.dataset?.devvault===undefined)hideSuggestions();},true);
document.addEventListener('pointerdown',e=>{if(suggestion&&!e.composedPath().includes(suggestion.host)&&e.target!==focusPair?.anchor)hideSuggestions();},true);
document.addEventListener('submit',e=>{if(e.isTrusted)capture(findPair(e.target));},true);
document.addEventListener('click',e=>{if(!e.isTrusted)return;const b=e.target instanceof Element?e.target.closest('button,input[type=submit],input[type=button],[role=button],a'):null;if(!b)return;
 const text=[b.textContent,b.value,b.getAttribute('aria-label'),b.getAttribute('title'),b.name,b.id].filter(Boolean).join(' ');
 if(b.type==='submit'&&b.form){capture(findPair(b.form));}else if(LOGIN_TEXT.test(text)){capture(findPair(b.form||document));}},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'){hideSuggestions();hideNotice();}if(e.isTrusted&&e.key==='Enter'&&e.target instanceof HTMLInputElement){const p=pairFor(e.target);if(p)capture(p);}},true);
window.addEventListener('scroll',reposition,true);window.addEventListener('resize',reposition);
// Remember what the user typed into a login pair. Only trusted input counts, so values DevVault
// filled itself never trigger a capture. Used by the two navigation fallbacks below.
document.addEventListener('input',e=>{if(!e.isTrusted)return;const p=pairFor(e.target);if(!p)return;typed=true;snapshot={username:p.username.value,password:p.password.value};},true);
// Fallback 1: the page is going away. Covers logins submitted by a control DevVault cannot
// recognize, and forms with no submit event at all. The prompt appears on the next page.
window.addEventListener('pagehide',()=>{if(typed)capture(findPair());},true);
chrome.runtime.onMessage.addListener((m,sender,reply)=>{if(sender.id!==chrome.runtime.id)return;if(m.type==='page-context'){reply({...context(),hasLogin:!!findPair()});return;}if(m.type==='popup-fill'){const p=findPair();if(!p){reply({ok:false,error:'No supported login form found'});return;}fill(m.id,p,key()).then(reply);return true;}if(m.type==='refresh'){hideSuggestions();const p=pairFor(document.activeElement);if(p)suggest(p,document.activeElement);checkPending();reply({ok:true});}});
setInterval(()=>{const k=key();if(k!==lastKey){lastKey=k;hideSuggestions();hideNotice();
 // Fallback 2: a single-page app routed away and took the login form with it, so no unload fired.
 // Only when the form is actually gone, otherwise a title change mid-typing would capture early.
 if(snapshot&&!findPair()){const s=snapshot;snapshot=null;captureValues(s.username,s.password);}
 const p=pairFor(document.activeElement);if(p)suggest(p,document.activeElement);checkPending();}},400);
checkPending();setTimeout(checkPending,700);
})();
