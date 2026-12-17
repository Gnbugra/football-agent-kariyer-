import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const {newCareer, rosterIndex}=await import('football-agent/engine.mjs');
const {marketCapacity,spreadMarket}=await import('football-agent/market-capacity.mjs');

test('market capacity scales with registered domestic participation, bounded by the network budget',()=>{
 const c=newCareer('Players2',44061);
 const actual=rosterIndex(world,c);
 assert.ok(marketCapacity(world,c,actual,'transfer')>7);
 assert.ok(marketCapacity(world,c,actual,'transfer')<=26);
 assert.ok(marketCapacity(world,c,actual,'loan')>3);
 const empty=new Map();
 assert.ok(marketCapacity(world,c,empty,'transfer')<marketCapacity(world,c,actual,'transfer'));
 assert.ok(marketCapacity(world,c,empty,'loan')<marketCapacity(world,c,actual,'loan'));
});

test('market rounds give each country a turn, preserving rankings and varying the starting market',()=>{
 const input=[['TR',1],['TR',2],['FR',1],['EN',1],['EN',2],['TR',3]];
 const rows=spreadMarket(input,x=>x[0],0);
 assert.deepEqual(rows,[['TR',1],['FR',1],['EN',1],['TR',2],['EN',2],['TR',3]]);
 assert.equal(spreadMarket(input,x=>x[0],1)[0][0],'FR');
 assert.deepEqual(spreadMarket([],x=>x,0),[]);
 assert.deepEqual(spreadMarket([['TR',1],['TR',2]],x=>x[0],8),[['TR',1],['TR',2]]);
});
