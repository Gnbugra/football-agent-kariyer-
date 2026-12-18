import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const B=await import('football-agent/career-backup.mjs');
test('portable backup losslessly opens both formats without depending on file name or MIME',async()=>{
 const career={version:1,dataset:'Players2',year:2036,week:1,cash:9032000,players:{1:{name:'Çağlar'}},systems:{archive:Array(80).fill('İstanbul · ölümsüz')}}; 
 const plain=JSON.stringify(career);
 const packed=await B.makeCareerBackup(plain);
 assert.deepEqual(await B.readCareerBackup(new Blob([plain],{type:'application/octet-stream'})),career);
 assert.equal(packed.extension,'json.gz');
 assert.equal(packed.blob.type,'application/gzip');
 assert.ok(packed.blob.size<plain.length/4);
 assert.deepEqual(await B.readCareerBackup(new Blob([packed.blob],{type:'application/json'})),career);
});
test('caps compressed and expanded bytes and rejects truncated gzip without accepting partial JSON',async()=>{
 const packed=await B.makeCareerBackup(JSON.stringify({version:1,body:'x'.repeat(5000)}));
 await assert.rejects(B.readCareerBackup(packed.blob,{json:500,gzip:1000}),{code:'json-limit'});
 await assert.rejects(B.readCareerBackup(packed.blob,{json:10000,gzip:9}),{code:'gzip-limit'});
 await assert.rejects(B.readCareerBackup(packed.blob.slice(0,20)));
 await assert.rejects(B.readCareerBackup(new Blob(['{"version":1'])));
 await assert.rejects(B.readCareerBackup(new Blob(['{"version":1}']),{json:2,gzip:100}),{code:'json-limit'});
});
test('plain JSON fallback remains readable if the browser lacks compression',async()=>{
 const real=globalThis.CompressionStream;
 try {
  globalThis.CompressionStream=undefined;
  const r=await B.makeCareerBackup('{"version":1}');
  assert.equal(r.extension,'json');
  assert.deepEqual(await B.readCareerBackup(r.blob),{version:1});
 } finally {globalThis.CompressionStream=real;}
});
