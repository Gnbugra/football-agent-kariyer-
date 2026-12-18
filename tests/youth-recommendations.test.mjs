import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const full=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
const E=await import('football-agent/engine.mjs');
const S=await import('football-agent/scouting.mjs');
const {newsView}=await import('football-agent/management.mjs');
const {talentsView}=await import('football-agent/talents-view.mjs');
const {advanceCareer}=await import('football-agent/agency.mjs');
const {normalizeEconomyWorld,economyWorldForCareer}=await import('football-agent/club-economy.mjs');
const player=(id,age,pa=30)=>({id,name:'Oyuncu '+id,age,pa,ca:42,club:0,nat:1,poz:1,karakter:'[]',sez_bit:0});
function add(c,p,score,state={}){
 c.players[p.id]={...E.profile(c,p),trust:score-Math.floor(c.respect/3),rival:-1,...state};
 return p;
}
const current=(c,players)=>S.youthRecommendations({...full,Players2:players},c);
const scheduled=()=>{const c=E.newCareer('Players2',44061);c.week=2;
 c.systems.youthScoutNetwork=[{nation:1,enabled:true,progress:100,updatedAt:2}];return c;};
test('only free unattached players aged 15–20 inclusive qualify, even without high potential',()=>{
 const c=scheduled();
 const valid=[add(c,player(10,15),65),add(c,player(11,20),61)];
 const invalid=[
  add(c,player(12,14,100),87),add(c,player(13,21,100),87),
  add(c,player(14,17,100),87,{club:7}),
  add(c,player(15,17,100),87,{rival:2}),
  add(c,player(16,17,100),87,{club:7,rival:2}),
  add(c,player(17,17,100),87,{signed:true}),
  add(c,player(18,17,100),87,{retired:true}),
  add(c,player(19,17,100),87,{deceased:true}),
  add(c,player(20,17,100),87,{loan:{club:12}}),
  add(c,player(21,17,100),87),
 ];
 c.systems.pending[21]={club:{id:99}};
 assert.equal(S.discoverPlayers(full,c,[...invalid,...valid,valid[0]]),2);
 assert.deepEqual(current(c,[...valid,...invalid]).map(item=>item.player.id),[10,11]);
 assert.equal(invalid.every(p=>S.discoveryTerms(c,p)===null),true);
 assert.equal(S.discoverPlayers(full,c,valid),0);
});
test('uses actual contact gain, signing threshold and exact 20% cash cap',()=>{
 const c=scheduled();
 const p=add(c,player(10,15),51), ready=add(c,player(11,20),71);
 assert.deepEqual(S.discoveryTerms(c,p),{age:15,score:51,minimum:71,gap:20,contacts:2,cost:3600});
 c.cash=17999;assert.equal(S.discoveryTerms(c,p),null);
 c.cash=18000;assert.equal(S.discoveryTerms(c,p).cost,3600);
 c.scout=8;c.cash=9000;assert.equal(S.discoveryTerms(c,p).cost,1800);
 c.cash=0;assert.equal(S.discoveryTerms(c,ready).contacts,0);
 const total=c.cash;
 assert.equal(E.sign(c,ready),'');assert.equal(c.cash,total);assert.equal(S.discoveryTerms(c,ready),null);
});
test('sorts by nearest signing; higher potential never beats a better gap, then breaks equal gaps',()=>{
 const c=scheduled();
 const farther=add(c,player(10,17,96),60);
 const low=add(c,player(11,17,43),65);
 const high=add(c,player(12,17,90),65);
 assert.equal(S.discoverPlayers(full,c,[farther,low,high]),2);
 assert.deepEqual(current(c,[farther,low,high]).map(item=>item.player.id),[12,11]);
});
test('rechecks displayed recommendations; ignores legacy lists and cycles without inventing players',()=>{
 let c=scheduled();
 const p=add(c,player(10,20),69),q=add(c,player(11,18),60),r=add(c,player(12,19),55);
 const w={...full,pla_names:[],Players2:[p,q,r]};
 c.systems.playerDiscoveries=[{id:p.id},{id:q.id},{id:r.id}];c.systems.scoutReports=[{source:'Existing manual report'}];
 assert.equal(S.youthRecommendations(w,c).length,0);
 c.week=1;assert.equal(S.discoverPlayers(w,c,w.Players2),0);
 c.week=2;assert.equal(S.discoverPlayers(w,c,w.Players2),2);
 c=E.restoreCareer(JSON.parse(JSON.stringify(c)));
 assert.equal(S.discoverPlayers(w,c,w.Players2),0);
 let view=talentsView(w,c);
 assert.match(view,/Yetenekler/);
 assert.match(view,/İmzaya 2 puan · 1 temas/);
 c.players[10].club=8;c.players[11].rival=2;
 assert.equal(S.youthRecommendations(w,c).length,0);
 assert.doesNotMatch(talentsView(w,c),/Oyuncu 10|Oyuncu 11|Oyuncu 12/);
 c.week=5;assert.equal(S.discoverPlayers(w,c,w.Players2),0);
 c.week=6;assert.equal(S.discoverPlayers(w,c,w.Players2),1);
 assert.deepEqual(S.youthRecommendations(w,c).map(item=>item.player.id),[12]);
 c.week=10;c.players[12].retired=true;
 assert.equal(S.discoverPlayers(w,c,w.Players2),0);
 assert.match(talentsView(w,c),/Şu an uygun aday yok/);
 assert.deepEqual(c.systems.scoutReports,[{source:'Existing manual report'}]);
 assert.equal(c.systems.youth.length,0);
});
test('actual beginning in the three bundled seasons never recommends a rostered young player',()=>{
 for(const dataset of Object.keys(E.datasets)){
  const c=E.newCareer(dataset,44061);
  const w=economyWorldForCareer(full,normalizeEconomyWorld(full),c);
  c.week=1;advanceCareer(w,c);const after=advanceCareer(w,c);
  assert.equal(after.discoveries,0,dataset);
  assert.equal(c.systems.youthDiscoveryRound.candidates.length,0,dataset);
  assert.match(talentsView(w,c),/Şu an uygun aday yok/);
 }
});

test('full weekly engine surfaces an actual young player after his contract expires',()=>{
 const c=E.newCareer('Players2',44061);c.week=13;
 const w=economyWorldForCareer(full,normalizeEconomyWorld(full),c);
 const p=w.Players2.find(x=>E.ageAt(c,x)===18&&x.club>0&&x.poz===3);
 c.systems.youthScoutNetwork=[{nation:p.nat,enabled:true,progress:100,updatedAt:13}];
 add(c,p,68,{contractUntilTurn:13}); // Mimic a club contract ending this week, no market transfer.
 assert.equal(S.discoveryTerms(c,p),null);
 const after=advanceCareer(w,c);
 assert.equal(c.players[p.id].club,0);
 assert.equal(E.playerAgency(c,p),-1);
 assert.equal(after.discoveries,1);
 assert.equal(S.youthRecommendations(w,c)[0].player.id,p.id);
 assert.match(talentsView(w,c),/data-action="player"/g);
 assert.equal(c.players[p.id].signed,false);
});

test('talents has dedicated navigation, Turkish scouting columns, and linkable profiles only on its own screen',()=>{
 const c=scheduled();
 const a=add(c,{...player(10,20),boy:185,kilo:78,ayak:'Left'},70);
 const b=add(c,{...player(11,15,99),ayak:'Right'},65);
 const w={...full,Players2:[a,b]};
 assert.equal(S.discoverPlayers(w,c,w.Players2),2);
 const closest=talentsView(w,c), young=talentsView(w,c,'age');
 assert.ok(closest.indexOf('data-talent-id="10"')<closest.indexOf('data-talent-id="11"'));
 assert.ok(young.indexOf('data-talent-id="11"')<young.indexOf('data-talent-id="10"'));
 assert.match(closest,/185.*78/s);
 assert.match(closest,/>Sol</);
 assert.match(closest,/>Sağ</);
 assert.match(closest,/aria-label="Sana Bakışı"/);
 for(const target of ['#talents','#scout','#office-scouts','#office-staff','#favorites']){
  assert.ok(closest.includes(`href="${target}"`),target);
 }
 assert.match(closest,/action="player" data-id="10"/);
 c.logs.unshift('2026 · H2 — Ajans ağı, Oyuncu 10 için kulüpsüz genç önerisi gönderdi.');
 const news=newsView(w,c,{});
 assert.doesNotMatch(news,/Oyuncu 10|data-talent-id|Gelen futbolcu önerileri/);
 assert.match(news,/Karar bekleyen olaylar/);
});
