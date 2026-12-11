import {test} from 'node:test';import assert from 'node:assert/strict';
import {identity,same,scope} from '../vault.js';
const id=(url,title)=>identity(url,title);
const T='Project One — Login';

test('a project keeps its identity across ports and login paths',()=>{
 assert(same(id('http://localhost:3000/login',T),id('http://localhost:3020/login',T)));
 assert(same(id('http://localhost:3000/login',T),id('http://localhost:3000/signin',T)));
 assert(same(id('http://localhost:3000/login',T),id('http://localhost:8080/auth/sign-in',T)));
 assert(same(id('https://app.example.test/login',T),id('https://app.example.test:8443/account/login',T)));
 // Title normalization still applies across ports.
 assert(same(id('http://localhost:3000/login','  PROJECT   ONE   —   Login '),id('http://localhost:3020/login',T)));
});

test('hostname and scheme remain hard boundaries',()=>{
 assert(!same(id('http://localhost:3000/login',T),id('http://127.0.0.1:3000/login',T)));
 assert(!same(id('http://localhost:3000/login',T),id('https://localhost:3000/login',T)));
 assert(!same(id('https://app.example.test/login',T),id('https://evil.example.test/login',T)));
 assert(!same(id('https://app.example.test/login',T),id('http://localhost:3000/login',T)));
});

test('a different project title on the same host does not match',()=>{
 assert(!same(id('http://localhost:3000/login',T),id('http://localhost:3000/login','Project Two — Login')));
 assert(!same(id('http://localhost:3000/login',T),id('http://localhost:3020/login','Project Two — Login')));
});

test('scope ignores the port and rejects unreadable origins without matching everything',()=>{
 assert.equal(scope({origin:'http://localhost:3000'}),'http://localhost');
 assert.equal(scope({origin:'https://app.example.test:8443'}),'https://app.example.test');
 for(const broken of [{},{origin:''},{origin:'not-a-url'},{origin:null},null,undefined]){
  assert.equal(scope(broken),null);
  assert(!same(broken,broken),'an unreadable origin must never match');
  assert(!same(broken,id('http://localhost:3000/login',T)));
  assert(!same(id('http://localhost:3000/login',T),broken));
 }
 // An empty title must not become a wildcard either.
 assert(!same({origin:'http://localhost:3000',title:''},{origin:'http://localhost:3020',title:''}));
});

test('vaults written by earlier versions match without migration',()=>{
 // v0.2.x stored only origin/path/title/displayTitle — no scope field.
 const legacy={origin:'http://localhost:3000',path:'/login',title:'project one — login',displayTitle:T};
 assert(same(legacy,id('http://localhost:3020/dashboard/login',T)));
 assert(!same(legacy,id('http://127.0.0.1:3000/login',T)));
});
