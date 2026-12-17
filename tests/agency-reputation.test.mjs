import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const payload=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')));
const data=payload['./world.json'];
const E=await import('football-agent/engine.mjs');
const R=await import('football-agent/agency-reputation.mjs');
const A=await import('football-agent/agency.mjs');
const L=await import('football-agent/loans.mjs');
const { recordClubLoanMinutes }=await import('football-agent/club-season.mjs');
const { economyWorldForCareer,normalizeEconomyWorld }=await import('football-agent/club-economy.mjs');
const { playerManagement,officeView }=await import('football-agent/management.mjs');
const tr=payload['./assets/locale/i18n_tr.json'];
const p=data.Players2.find(x=>x.name==='Giovanni Leoni');
const rich=(c,id)=>((c.systems.clubRecords[id]??={}).cash=500e6);
const signed=(c,p,fields={})=>c.players[p.id]={...E.profile(c,p),signed:true,trust:105,...fields};
const restore=c=>E.restoreCareer(JSON.parse(JSON.stringify(c)));
const start=(c,p)=>R.clientServiceAction(data,c,p,'start');
const finish=(c,p)=>R.clientServiceAction(data,c,p,'finish');

function chooseStarter(w,c,except){
 const valid=x=>!except?.has(x.id)&&E.ageAt(c,x)>=17&&E.ageAt(c,x)<=30&&E.playerAgency(c,x)<0;
 for(const p of w[c.dataset].filter(valid)){
  const terms=E.signingTerms(c,p), score=E.affinity(c,p);
  if(p.club>0 && score+3*(12+c.scout)>=terms.minimum && E.annualSalary(c,p)>0)return p;
 }
}

for(const dataset of ['Players24','Players25','Players2'])test(`new ${dataset} save reaches 20 using two inexpensive real clients and weekly progression`,()=>{
 let c=E.newCareer(dataset,44061);
 const w=economyWorldForCareer(data,normalizeEconomyWorld(data),c);
 const first=chooseStarter(w,c);assert.ok(first);const second=chooseStarter(w,c,new Set([first.id]));
 assert.ok(second);
 // Scout in week one, then build each relationship independently rather than waiting on one client.
 const initialCash=c.cash;
 let contacts=0, measuredWeeklyNet=0;
 for(let week=1;week<=10;week++){
  assert.equal(c.week,week);
  for(const player of week>=2&&week<=6?[first,second].filter(p=>!c.players[p.id]?.signed):[]){
   if(E.affinity(c,player)<E.signingTerms(c,player).minimum){assert.equal(E.contact(c,player),'');contacts++;}
   if(E.affinity(c,player)>=E.signingTerms(c,player).minimum){
    assert.equal(E.sign(c,player),'');
    assert.equal(start(c,player),'');
    assert.match(finish(c,player),/hafta daha/);
   }
  }
  for(const p of [first,second])if(R.clientServiceStatus(c,p).weeks===0){assert.equal(finish(c,p),'');c=restore(c);}
  if(c.respect===20)break;
  measuredWeeklyNet+=A.advanceCareer(w,c).net;
  // Defer all random events. No transfers/loans for our clients.
  delete c.systems.eventPrompt;
 }
 assert.equal(c.respect,20,JSON.stringify([first,second].map(p=>[p.name,E.affinity(c,p),E.signingTerms(c,p),R.clientServiceStatus(c,p)])));
 assert.equal(c.cash,initialCash+measuredWeeklyNet-contacts*E.contactCost);
 assert.deepEqual(c.systems.reputationHistory.map(x=>x.delta).sort(),[2,2,3,3]);
 assert.equal(c.systems.transfers.some(t=>[first.id,second.id].includes(t.pid)),false);
 assert.equal(R.seasonalReputation(c,'service'),6);
 assert.match(playerManagement(w,c,first,tr),/Tamamlandı · \+3 Saygınlık/);
 assert.match(officeView(w,c),/Kariyer planı 6\/6/);
 console.log(dataset,first.name,second.name,'hafta',c.week,'saygınlık',c.respect,'temas maliyeti',contacts*E.contactCost);
});

test('service cannot finish early, start twice, bulk farm, or repeat after re-sign/reload',()=>{
 let c=E.newCareer('Players2',32);
 const q=data.Players2.find(x=>x.id!==p.id),r=data.Players2.find(x=>x.id!==p.id&&x.id!==q.id);
 for(const x of [p,q,r]) signed(c,x,{agencyChangedAt:1,trust:90});
 assert.equal(start(c,p),''); assert.notEqual(start(c,p),'');
 c.week=4;assert.notEqual(finish(c,p),'');assert.equal(c.respect,10);
 c=restore(c);c.week=5;assert.equal(finish(c,p),'');assert.equal(c.players[p.id].trust,93);
 assert.notEqual(finish(c,p),'');assert.equal(c.respect,13);
 c.players[p.id].representationCredited=true;c.players[p.id].signed=false;c.players[p.id].rival=-1;c.players[p.id].trust=200;
 assert.equal(E.sign(c,p),'');assert.equal(c.respect,13);
 assert.notEqual(start(c,p),'');
 assert.equal(start(c,q),'');assert.equal(start(c,r),'');
 c.week=9;assert.equal(finish(c,q),'');assert.notEqual(finish(c,r),'');
 c.year++;c.week=1;assert.equal(finish(c,r),'');assert.equal(c.respect,19);
});

test('expired representation cancels a pending service and legacy paid representation cannot pay +2 again',()=>{
 const c=E.newCareer('Players2',32);
 const state=signed(c,p,{earnings:100,rival:-1,agencyChangedAt:1,trust:120});
 assert.equal(start(c,p),'');
 c.week=9;state.signed=false;
 assert.notEqual(finish(c,p),'');
 assert.equal(E.sign(c,p),'');assert.equal(c.respect,10);
 assert.notEqual(finish(c,p),'');
 assert.equal(start(c,p),'');
});

test('renewal is awarded only when it succeeds, never for a related club',()=>{
 for(const controlled of [false,true]){
  const c=E.newCareer('Players2',44061); c.week=17;
  const s=signed(c,p,{contract:c.year});rich(c,p.club);
  if(controlled)c.holdings[p.club]=6000;
  assert.equal(A.renewContract(data,c,p),'');
  assert.equal(s.contractUntilTurn,E.turn(c)+156);
  assert.equal(c.respect,controlled?10:12);
  assert.notEqual(A.renewContract(data,c,p),'');
  assert.equal(c.respect,controlled?10:12);
 }
});

test('paid third-party sponsorship earns +1 only once and previous deals are not credited',()=>{
 for(const controlled of [false,true]){
  let c=E.newCareer('Players2',44061);c.week=2;
  const w=economyWorldForCareer(data,normalizeEconomyWorld(data),c);
  signed(c,p);
  const q=data.Players2.find(x=>x.id!==p.id&&x.club===p.club);signed(c,q);
  c.systems.sponsors.push({target:q.id,type:'player',slot:'player',name:'Old deal',weekly:1300,end:53});
  if(controlled)c.holdings[p.club]=6000;
  const offer=A.sponsorOffers(w,c,p,'player','player')[0];
  assert.ok(offer?.weekly);
  assert.equal(A.sponsorDeal(w,c,p,'player',offer.index,'player'),'');
  assert.equal(c.respect,10);
  A.advanceCareer(w,c);
  assert.equal(c.respect,controlled?10:11);
  assert.ok(c.systems.accounts[0].sponsorIncome>0);
  c=restore(c);
  A.advanceCareer(w,c);
  assert.equal(c.respect,controlled?10:11);
 }
});

test('actual signed loan requires 270 played minutes and 8 weeks, reload and repeat cannot duplicate',()=>{
 for(const controlled of [false,true]){
  let c=E.newCareer('Players2',44061);c.week=6;signed(c,p);
  assert.equal(L.loanListing(c,p),'');
  const offer=L.loanOffers(data,c,p).find(item=>item.fee>0);
  if(controlled)c.holdings[offer.club.id]=6000;
  assert.equal(L.acceptLoan(data,c,p,offer.club.id),'');
  assert.equal(c.respect,10);
  recordClubLoanMinutes(c,p.id,180);
  c.week=12;R.settleLoanReputation(c,[p]);assert.equal(c.respect,10);
  recordClubLoanMinutes(c,p.id,89);
  c.week=13;R.settleLoanReputation(c,[p]);assert.equal(c.respect,10);
  recordClubLoanMinutes(c,p.id,1);
  c=restore(c);
  R.settleLoanReputation(c,[p]);R.settleLoanReputation(c,[p]);
  assert.equal(c.respect,controlled?10:11);
 }
});

test('independent professional rewards have a separate eight-point season cap',()=>{
 const c=E.newCareer('Players2',44061);
 const players=data.Players2.slice(100,106);
 for(const p of players)signed(c,p);
 for(const p of players.slice(0,4))assert.equal(R.grantProfessionalReputation(c,p,'renewal',p.club),2);
 assert.equal(R.grantProfessionalReputation(c,players[4],'sponsor',players[4].club),0);
 assert.equal(c.respect,18);
 c.year++;assert.equal(R.grantProfessionalReputation(c,players[0],'renewal',players[0].club),2);
 assert.equal(R.grantProfessionalReputation(c,players[0],'renewal',players[0].club),0);
 assert.equal(c.respect,20);
});
