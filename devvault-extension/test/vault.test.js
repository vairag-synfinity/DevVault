import {test} from 'node:test';import assert from 'node:assert/strict';import {identity,same,random,derive,seal,open} from '../vault.js';
test('same localhost, different project titles are isolated',()=>{const a=identity('http://localhost:3000/login','Project One — Login');const b=identity('http://localhost:3000/login','Project Two — Login');assert(!same(a,b));assert(same(a,identity('http://localhost:3000/login/','  PROJECT ONE — LOGIN ')));});
test('scheme and hostname separate projects, port and path do not',()=>{const a=identity('http://localhost:3000/login','Login');
 for(const url of ['https://localhost:3000/login','http://127.0.0.1:3000/login'])assert(!same(a,identity(url,'Login')),url+' must not match');
 for(const url of ['http://localhost:3001/login','http://localhost:3000/admin','http://localhost:9999/'])assert(same(a,identity(url,'Login')),url+' must match');});
test('reject blank title and schemes with no usable origin',()=>{
 assert.throws(()=>identity('http://localhost:3000/',' '),/stable page title/);
 assert.throws(()=>identity('https://app.example.test/',''),/stable page title/);
 assert.throws(()=>identity('https://app.example.test/','x'.repeat(501)),/stable page title/);
 for(const url of ['file:///c:/app/login.html','chrome://settings','data:text/html,<form>','about:blank','ftp://files.example.test/'])
  assert.throws(()=>identity(url,'Login'),/Unsupported site|Invalid URL/,url+' must be rejected');
});
test('plain HTTP is accepted on any host, and stays separate from HTTPS',()=>{
 // Remote plain-HTTP dev servers are supported; the credential crosses the network in cleartext.
 for(const url of ['http://example.com/login','http://ec2-1-2-3-4.ap-southeast-2.compute.amazonaws.com/login','http://52.62.60.51:8080/login','http://dev.internal/login'])
  assert.equal(identity(url,'Project One — Login').title,'project one — login',url+' must be accepted');
 // A credential saved over HTTPS must never be offered on the spoofable HTTP version of that host.
 const secure=identity('https://app.example.test/login','Project One — Login');
 const plain=identity('http://app.example.test/login','Project One — Login');
 assert(!same(secure,plain),'http and https must remain distinct identities');
 assert(same(plain,identity('http://app.example.test:8080/signin','Project One — Login')));
});
test('encrypted storage roundtrip, random IV, incorrect key and corruption rejected',async()=>{const salt=random(16);const key=await derive('test-master-password',salt);const wrong=await derive('wrong-master-password',salt);const data=[{username:'test@example.test',password:'test-secret'}];const a=await seal(key,data);const b=await seal(key,data);assert.notDeepEqual(a.iv,b.iv);assert.deepEqual(await open(key,a),data);await assert.rejects(open(wrong,a));a.data[0]^=1;await assert.rejects(open(key,a));});
