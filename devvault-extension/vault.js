const enc = new TextEncoder(), dec = new TextDecoder();
export const ITERATIONS = 600000;
export const random = n => [...crypto.getRandomValues(new Uint8Array(n))];
export const normalizeTitle = t => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
export function identity(href, title) {
  const u = new URL(href);
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname)))) throw Error('Unsupported site');
  const normalized = normalizeTitle(title);
  if (!normalized || normalized.length > 500) throw Error('A stable page title is required');
  return {origin:u.origin, path:u.pathname.replace(/\/+$/, '') || '/', title:normalized, displayTitle:String(title).trim().slice(0,500)};
}
export const same = (a,b) => a.origin===b.origin && a.path===b.path && a.title===b.title;
export async function derive(password,salt){
  const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  return [...new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new Uint8Array(salt),iterations:ITERATIONS},base,256))];
}
async function importKey(raw){return crypto.subtle.importKey('raw',new Uint8Array(raw),'AES-GCM',false,['encrypt','decrypt']);}
export async function seal(raw,data){const iv=random(12); const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:new Uint8Array(iv)},await importKey(raw),enc.encode(JSON.stringify(data)));return {iv, data:[...new Uint8Array(ciphertext)]};}
export async function open(raw,blob){return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(blob.iv)},await importKey(raw),new Uint8Array(blob.data))));}
