import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
const E=await import('football-agent/engine.mjs');
const N=await import('football-agent/scout-network.mjs');
const S=await import('football-agent/scouting.mjs');
const A=await import('football-agent/agency.mjs');
const {economyWorldForCareer,normalizeEconomyWorld}=await import('football-agent/club-economy.mjs');
const {scoutNetworkView}=await import('football-agent/scout-network-view.mjs');
const {talentsView}=await import('football-agent/talents-view.mjs');
const setup=()=>E.newCareer('Players2',44061);
const nations=N.scoutNetworkNations(world);
const nat=code=>nations.find(n=>n.kisa===code).id;
const tur=nat('TUR'),fra=nat('FRA'),alg=nat('ALG');
const act=(c,s,id)=>N.scoutNetworkAction(world,c,s,id);
const progress=(c,id)=>N.scoutNetworkEntries(c).find(row=>row.nation===id)?.progress;
const save=c=>E.restoreCareer(JSON.parse(JSON.stringify(c)));
test('initial 2 countries are free; extra slots unlock exactly at 20, 30, 45, 65, 90, 120',()=>{
 const c=setup(), cash=c.cash;
 assert.equal(act(c,'add',tur),'');assert.equal(act(c,'add',fra),'');
 assert.match(act(c,'add',alg),/20/);
 assert.notEqual(act(c,'add',fra),'');assert.notEqual(act(c,'add',999999),'');
 const ids=[alg,...nations.filter(n=>![tur,fra,alg].includes(n.id)).slice(0,6).map(n=>n.id)];
 for(const [i,level] of [20,30,45,65,90,120].entries()){
  c.respect=level-1;assert.equal(N.scoutNetworkCapacity(c.respect),i+2);
  assert.notEqual(act(c,'add',ids[i]),'');
  c.respect=level;assert.equal(N.scoutNetworkCapacity(c.respect),i+3);
  assert.equal(act(c,'add',ids[i]),'');
  assert.equal(c.cash,cash);assert.equal(c.respect,level);
 }
 assert.match(act(c,'add',ids[6]),/8 ülke/);
});

test('each active country gains 25 per completed week, no duplicate ticks or reload bonus',()=>{
 let c=setup();act(c,'add',tur);act(c,'add',fra);
 for(let step=0;step<=5;step++){
  c.week=step+1;
  N.advanceScoutNetwork(c);N.advanceScoutNetwork(c);
  assert.equal(progress(c,tur),Math.min(100,step*25));
  assert.equal(progress(c,fra),Math.min(100,step*25));
  assert.equal(N.scoutNetworkActive(c).size,step<4?0:2);
  c=save(c);
 }
 c.year++;c.week=1;N.advanceScoutNetwork(c);assert.equal(progress(c,tur),100);
});

test('pause retains progress, removal clears it, and respect loss does not remove existing countries',()=>{
 let c=setup();
 c.respect=30;for(const id of [tur,fra,alg])assert.equal(act(c,'add',id),'');
 c.week=2;N.advanceScoutNetwork(c);act(c,'toggle',tur);
 c.week=3;N.advanceScoutNetwork(c);c=save(c);
 assert.equal(progress(c,tur),25);assert.equal(progress(c,fra),50);
 c.respect=10;assert.equal(N.scoutNetworkEntries(c).length,3);
 assert.notEqual(act(c,'add',nat('ESP')),'');
 act(c,'toggle',tur);N.advanceScoutNetwork(c);assert.equal(progress(c,tur),25);
 c.week=4;N.advanceScoutNetwork(c);assert.equal(progress(c,tur),50);
 act(c,'remove',alg);act(c,'remove',tur);
 assert.equal(act(c,'add',tur),'');assert.equal(progress(c,tur),0);
});

test('only enabled 100% countries supply ready-to-sign youth and existing signed rules stay intact',()=>{
 let c=setup();
 const p=(id,nat)=>({id,name:'Oyuncu '+id,nat,age:17,club:0,poz:1,ca:42,pa:52,karakter:'[]'});
 const a=p(200001,tur),b=p(200002,fra),d=p(200003,alg);
 const w={...world,Players2:[a,b,d]};
 for(const p of [a,b,d])c.players[p.id]={...E.profile(c,p),rival:-1,trust:67};
 c.week=2;assert.equal(S.discoverPlayers(w,c,w.Players2),0);
 act(c,'add',tur);act(c,'add',fra);act(c,'toggle',fra);
 for(let i=3;i<=6;i++){c.week=i;N.advanceScoutNetwork(c);}
 assert.equal(S.discoverPlayers(w,c,w.Players2),1);
 assert.deepEqual(S.youthRecommendations(w,c).map(x=>x.player.id),[a.id]);
 assert.match(talentsView(w,c),/Oyuncu 200001/);
 act(c,'toggle',tur);assert.equal(S.youthRecommendations(w,c).length,0);
 act(c,'toggle',tur);assert.equal(S.youthRecommendations(w,c).length,1);
 act(c,'remove',tur);assert.equal(S.youthRecommendations(w,save(c)).length,0);
});

test('real weekly career tick increases network at no charge or respect change while keeping manual scouting separate',()=>{
 let c=setup();
 const w=economyWorldForCareer(world,normalizeEconomyWorld(world),c);
 assert.equal(act(c,'add',tur),'');assert.equal(act(c,'add',fra),'');
 c.systems.scoutReports=[{source:'Manual scout'}];
 for(let i=1;i<=4;i++){
  const result=A.advanceCareer(w,c);
  assert.equal(progress(c,tur),i*25);
  assert.equal(progress(c,fra),i*25);
  assert.equal(result.net,-400);
  assert.equal(c.respect,10);
  if(i===2)c=save(c);
 }
 assert.equal(N.scoutNetworkActive(c).size,2);
 assert.deepEqual(c.systems.scoutReports,[{source:'Manual scout'}]);
 assert.match(scoutNetworkView(w,c),/100/);
 assert.match(scoutNetworkView(w,c),/20 saygınlık gerekir/);
 assert.match(scoutNetworkView(w,c),/Türkiye/);
});

test('three new career datasets receive affordable real game-state trials when two ready countries have no prospects',()=>{
 for(const ds of Object.keys(E.datasets)){
  let c=E.newCareer(ds,44061);
  const w=economyWorldForCareer(world,normalizeEconomyWorld(world),c);
  act(c,'add',tur);act(c,'add',fra);
  for(let week=1;week<=5;week++){
   const result=A.advanceCareer(w,c);
   if(week<5) assert.equal(result.discoveries,0);
   else assert.equal(result.discoveries,2);
  }
  assert.equal(c.week,6);
  assert.equal(c.respect,10);
  assert.equal(c.cash,58000);
  const seen=new Set(), listed=S.youthRecommendations(w,c);
  assert.equal(listed.length,2);
  for(const {player,terms} of listed){
   assert.equal(player.source,'youth-open-trial');
   assert.equal(E.profile(c,player).club,0);
   assert.equal(E.playerAgency(c,player),-1);
   assert.equal(E.clubPlayerRightsValue(c,player),0);
   assert.equal(E.annualSalary(c,player),0);
   assert.ok(terms.age>=15&&terms.age<=20&&terms.contacts<=2&&terms.cost<=3600);
   assert.ok(player.pa<=69);
   seen.add(player.nat);
  }
  assert.deepEqual(seen,new Set([tur,fra]));
  assert.match(talentsView(w,c),/Yerel seçme adayı \(oyun üretimi\)/);
  c=save(c);
  assert.equal(S.discoverPlayers(w,c,E.careerPlayers(w,c)),0);
  assert.equal(c.systems.youth.filter(p=>p.source==='youth-open-trial').length,2);
  console.log(ds,'H6',listed.map(({player:p})=>[p.id,p.name,p.nat]));
 }
});

test('trials never replace available natural candidates, cannot be farmed by country switching or bankrupt agency',()=>{
 const c=setup();c.respect=120;c.week=2;
 const countries=['TUR','FRA','GER','ENG','ESP','ITA'].map(nat);
 for(const id of countries)assert.equal(act(c,'add',id),'');
 for(const row of N.scoutNetworkEntries(c))row.progress=100;
 const real={id:999001,name:'Mevcut genç',age:18,nat:tur,club:0,poz:1,ca:42,pa:52};
 const w={...world,Players2:[real]};
 c.players[real.id]={...E.profile(c,real),rival:-1,trust:67};
 assert.equal(S.discoverPlayers(w,c,E.careerPlayers(w,c)),2);
 assert.equal(c.systems.youth.filter(p=>p.source==='youth-open-trial').length,1);
 assert.ok(S.youthRecommendations(w,c).some(v=>v.player.id===real.id));
 for(const k of [6,10,14,18,22]){
  for(const p of c.systems.youth.filter(p=>p.source==='youth-open-trial')){
   c.players[p.id].signed=true;
  }
  c.week=k;S.discoverPlayers(w,c,E.careerPlayers(w,c));
 }
 assert.equal(c.systems.youth.filter(p=>p.source==='youth-open-trial').length,4);
 assert.equal(c.systems.youthOpenTrials.nations.includes(tur),false);
 const old=c.systems.youth.length;
 c.year++;c.week=2;c.cash=0;
 c.players[real.id].signed=true;
 for(const p of c.systems.youth)c.players[p.id].signed=true;
 assert.equal(S.discoverPlayers(w,c,E.careerPlayers(w,c)),0);
 assert.equal(c.systems.youth.length,old);
});
