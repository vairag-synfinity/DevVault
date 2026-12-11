const enc = new TextEncoder(), dec = new TextDecoder();
export const ITERATIONS = 600000;
export const random = n => [...crypto.getRandomValues(new Uint8Array(n))];
export const normalizeTitle = t => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
export function identity(href, title) {
  const u = new URL(href);
  // http and https are accepted on any host, including remote plain-HTTP dev servers. Other
  // schemes (file:, chrome:, data:, blob:) have no usable origin, so no project identity can be
  // derived from them. On a plain-HTTP site the credential crosses the network in cleartext.
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw Error('Unsupported site');
  const normalized = normalizeTitle(title);
  if (!normalized || normalized.length > 500) throw Error('A stable page title is required');
  return {origin:u.origin, path:u.pathname.replace(/\/+$/, '') || '/', title:normalized, displayTitle:String(title).trim().slice(0,500)};
}
// Match scope: scheme + hostname, deliberately excluding the port. A dev project keeps its
// identity when it moves from localhost:3000 to localhost:3020. Derived from the stored origin
// so vaults written by earlier versions match without migration. Returns null when the origin is
// unreadable, and same() treats null as "never matches" rather than "matches anything".
export function scope(site){try{const u=new URL(site?.origin);return `${u.protocol}//${u.hostname}`;}catch{return null;}}
// Accepts a full URL or a bare "scheme://host" and reduces it to a comparable scheme + hostname.
// Returns null for anything else, so a malformed stored value can never widen a match.
export function normalizeHost(value){try{const u=new URL(String(value));return (u.protocol==='http:'||u.protocol==='https:')?`${u.protocol}//${u.hostname}`:null;}catch{return null;}}
// Every scheme+host an entry is valid on: its own, plus any the user explicitly linked to it.
// site.hosts is how one project deployed to several hosts — localhost and a remote dev server —
// shares a single credential, without loosening matching for anything the user did not link.
export const hostsOf = site => {const s=scope(site);const extra=Array.isArray(site?.hosts)?site.hosts.map(normalizeHost).filter(Boolean):[];return [...new Set([...(s?[s]:[]),...extra])];};
// Identity is normalized title + any one shared scheme+host. Port and pathname are ignored, so one
// project is one entry across ports and login paths. Hosts remain a hard boundary: matching needs
// an explicit host in common, so a title alone never reaches a host the user did not link.
export const same = (a,b) => {if(!a?.title||a.title!==b?.title)return false;const A=hostsOf(a),B=hostsOf(b);return A.some(h=>B.includes(h));};
export async function derive(password,salt){
  const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  return [...new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new Uint8Array(salt),iterations:ITERATIONS},base,256))];
}
async function importKey(raw){return crypto.subtle.importKey('raw',new Uint8Array(raw),'AES-GCM',false,['encrypt','decrypt']);}
export async function seal(raw,data){const iv=random(12); const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:new Uint8Array(iv)},await importKey(raw),enc.encode(JSON.stringify(data)));return {iv, data:[...new Uint8Array(ciphertext)]};}
export async function open(raw,blob){return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(blob.iv)},await importKey(raw),new Uint8Array(blob.data))));}
