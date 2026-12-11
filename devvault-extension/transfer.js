import {identity,same,scope,normalizeHost,random,derive,seal,open} from './vault.js';
const FORMAT='devvault-encrypted-v1';
const bytes=(x,n)=>Array.isArray(x)&&x.length===n&&x.every(v=>Number.isInteger(v)&&v>=0&&v<=255);
const b64=a=>btoa(Array.from(a,b=>String.fromCharCode(b)).join(''));
const unb64=s=>Array.from(atob(s),c=>c.charCodeAt(0));
export function strong(p){if(typeof p!=='string'||p.length<12||p.length>1024)throw Error('Use a passphrase of 12–1024 characters.');}
export function credential(x){
 if(!x||typeof x.username!=='string'||!x.username.trim()||x.username.length>2048||typeof x.password!=='string'||!x.password||x.password.length>4096)throw Error('Invalid username or password.');
 const site=identity(x.url??(x.site?.origin+x.site?.path),x.title??x.site?.displayTitle);
 // Linked hosts survive backup, import and sharing, but are re-validated here so an imported file
 // cannot inject a malformed or over-long list. The entry's own host is never duplicated into it.
 const raw=Array.isArray(x.site?.hosts)?x.site.hosts:Array.isArray(x.hosts)?x.hosts:[];
 const hosts=[...new Set(raw.map(normalizeHost).filter(h=>h&&h!==scope(site)))].slice(0,20);
 return {site:hosts.length?{...site,hosts}:site,username:x.username,password:x.password};
}
export function mergeItems(items,incoming){const out=[...items];let added=0,skipped=0;for(const x of incoming){const v=credential(x);if(out.some(y=>same(y.site,v.site)&&y.username===v.username)){skipped++;continue;}out.push({...v,id:crypto.randomUUID(),updatedAt:Date.now()});added++;}return {items:out,added,skipped};}
export function encodeVault(vault){return {format:FORMAT,salt:b64(vault.salt),iv:b64(vault.blob.iv),data:b64(vault.blob.data)};}
export async function makeShare(items,password){strong(password);const salt=random(16),raw=await derive(password,salt);return encodeVault({salt,blob:await seal(raw,items)});}
export async function decodeBackup(file,password){
 if(!file||file.format!==FORMAT||typeof file.salt!=='string'||typeof file.iv!=='string'||typeof file.data!=='string'||file.data.length>5_000_000||file.salt.length!==24||file.iv.length!==16)throw Error('Invalid DevVault backup.');
 const salt=unb64(file.salt),iv=unb64(file.iv),data=unb64(file.data);if(!bytes(salt,16)||!bytes(iv,12)||data.length<16)throw Error('Invalid backup data.');
 if(typeof password!=='string'||password.length>1024)throw Error('Invalid passphrase.');
 let items;try{items=await open(await derive(password,salt),{iv,data});}catch{throw Error('Incorrect passphrase or damaged backup.');}
 if(!Array.isArray(items)||items.length>10000)throw Error('Invalid backup contents.');return items.map(credential);
}
