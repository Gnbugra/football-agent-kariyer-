import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const {newCareer}=await import('football-agent/engine.mjs');
const {playerMarketTags}=await import('football-agent/career-views.mjs');
const p={id:1234,club:91,ca:69,sez_bit:2028};
const codes=html=>[...html.matchAll(/data-player-market="([^"]+)"/g)].map(row=>row[1]);
function sample(){
 const c=newCareer('Players2',32);
 c.week=12;
 c.players[p.id]={club:91,ability:69,contractUntilTurn:100};
 return c;
}
test('transfer and loan list tags reflect independent active flags and disappear when removed',()=>{
 const c=sample(), s=c.players[p.id];
 assert.deepEqual(codes(playerMarketTags(c,p)),[]);
 s.listed=true;
 assert.match(playerMarketTags(c,p),/>Transfer Listesi</);
 c.systems.loanMarket={[p.id]:{automatic:true,since:12}};
 assert.deepEqual(codes(playerMarketTags(c,p)),['transfer','loan-list']);
 assert.match(playerMarketTags(c,p),/>Kiralık Listesi</);
 delete s.listed;
 assert.deepEqual(codes(playerMarketTags(c,p)),['loan-list']);
 delete c.systems.loanMarket[p.id];
 assert.equal(playerMarketTags(c,p),'');
});
test('a completed loan displays Kiralık instead of the listing badges',()=>{
 const c=sample(), s=c.players[p.id];s.listed=true;
 c.systems.loanMarket={[p.id]:{since:11}};
 s.club=92;s.loan={club:91,start:10,untilTurn:28,wageShare:50};
 assert.deepEqual(codes(playerMarketTags(c,p)),['on-loan']);
 assert.match(playerMarketTags(c,p),/>Kiralık</);
 s.loan.untilTurn=12;
 assert.equal(playerMarketTags(c,p),'');
});
test('retired, free, expired and deceased players cannot display stale listings',()=>{
 for(const patch of [{retired:true},{deceased:true},{club:0},{contractUntilTurn:12}]){
  const c=sample();
  Object.assign(c.players[p.id],{listed:true},patch);
  c.systems.loanMarket={[p.id]:{since:11}};
  assert.equal(playerMarketTags(c,p),'');
 }
});
