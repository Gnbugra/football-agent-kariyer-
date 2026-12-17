import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

const decoded = process.env.FOOTBALL_AGENT_SRC;
let full;
if (decoded) {
  full = JSON.parse(readFileSync('world.json'));
  registerHooks({ resolve(s, c, next) {
    return s.startsWith('football-agent/')
      ? { url: new URL('../src/' + s, import.meta.url).href, shortCircuit: true } : next(s, c);
  } });
} else {
  const html = readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html', import.meta.url), 'utf8');
  const { imports } = JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
  registerHooks({ resolve(s, c, next) {
    return imports[s] ? { url: imports[s], shortCircuit: true } : next(s, c);
  } });
  full = JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
}
const { newCareer,profile,weeklyPlayerWages,weeklyWageShare,rosterIndex,clubBudget,transfer,turn,contractEndsAt } = await import('football-agent/engine.mjs');
const { loanListing,loanOffers,acceptLoan,returnExpiredLoans,normalizeLoanTimeline,processLoans,loanLimits,negotiateLoanReturn } = await import('football-agent/loans.mjs');
const { loanAffiliate,weeklyClubPayroll,chairAction } = await import('football-agent/clubs.mjs');
const { loanPanel } = await import('football-agent/career-views.mjs');
const { simulateLeagues } = await import('football-agent/competitions.mjs');
const a = { id:1001,name:'Parent',lig:1,rep:4,ulke:1,stad:3,tesis:1,fans:10000 };
const b = { ...a,id:1002,name:'Affiliate/Borrower',lig:2,rep:2 };
const c = { ...a,id:1003,name:'League2 challenger',lig:2,rep:2 };
const players = [];
for (const [club,ability,qty] of [[a,65,21],[b,48,15],[c,45,19]]) {
  for (let i=0;i<qty;i++) players.push({
    id:club.id*100+i,name:club.name+' P'+i,
    age:20,club:club.id,ca:ability,pa:ability+4,value:1e6,maas:52000,poz:i===0?0:1+(i%3),nat:1,
    karakter:'[]',sez_bit:2026,
  });
}
const toLoan = players.filter(p=>p.club===a.id).slice(1,7);
const w = { ...full,clubs:[a,b,c],ligs:[{id:1,name:'Upper',tip:1,seviye:1,rep:4,ulke:'FRA'},{id:2,name:'Lower',tip:1,seviye:2,rep:2,ulke:'FRA'}],
  Players2:players,fifa_clubs:[] };
function fresh(week=30){
  const k=newCareer('Players2',44061);k.week=week;k.systems.activeLeagues=[];
  for(const club of w.clubs) k.systems.clubRecords[club.id]={cash:5e6};
  return k;
}
function makeClient(k,p,fields={}){k.players[p.id]={...profile(k,p),signed:true,trust:120,...fields};}
function manual(k,p,club=b) {
  if(!profile(k,p).signed) makeClient(k,p);
  assert.equal(loanListing(k,p),'');
  const offer=loanOffers(w,k,p).find(o=>o.club.id===club.id);
  assert.ok(offer);
  assert.equal(acceptLoan(w,k,p,club.id),'');
  return offer;
}

test('manual loan ends with parent contract; normal cash and wages conserve', () => {
  const k=fresh(),p=toLoan[0], parentBefore=clubBudget(k,a),borrowerBefore=clubBudget(k,b),cash=k.cash;
  const before=weeklyPlayerWages(k,rosterIndex(w,k));
  const o=manual(k,p);
  const cut=Math.round(o.fee*.07), expectedShare=weeklyWageShare(p.maas,o.wageShare);
  const post=weeklyPlayerWages(k,rosterIndex(w,k));
  assert.equal(clubBudget(k,a)-parentBefore,o.fee);
  assert.equal(borrowerBefore-clubBudget(k,b),o.fee+cut);
  assert.equal(k.cash-cash,cut);
  assert.equal(before.get(a.id)-post.get(a.id),expectedShare);
  assert.equal(post.get(b.id)-before.get(b.id),expectedShare);
  assert.equal(o.weeks,23);
  assert.equal(profile(k,p).loan.untilTurn,contractEndsAt(k,p));
  k.year++;k.week=1;
  returnExpiredLoans(w,k);
  assert.equal(profile(k,p).loan,undefined);
  assert.equal(profile(k,p).club,0);
});

test('legacy active overhang is clamped, then normalized before playing; reopening is idempotent', () => {
  let k=fresh(29),p=toLoan[0];
  makeClient(k,p,{club:b.id,contractUntilTurn:35,loan:{club:a.id,start:25,untilTurn:70,wageShare:25}});
  normalizeLoanTimeline(w,k);
  assert.equal(profile(k,p).loan.untilTurn,35);
  k=JSON.parse(JSON.stringify(k));k.week=35;
  normalizeLoanTimeline(w,k);
  assert.equal(profile(k,p).club,0);
  assert.equal(profile(k,p).loan,undefined);
  normalizeLoanTimeline(w,k);
  assert.equal(k.logs.filter(line=>line.includes('ana kulübüne döndü')).length,1);
});

test('manual and affiliate paths reject medical, lender position deficits and shared caps', () => {
  const k=fresh(5), injured=toLoan[0];
  makeClient(k,injured,{injuredUntil:turn(k)+10});
  assert.equal(loanListing(k,injured),'');
  assert.equal(loanOffers(w,k,injured).length,0);
  const onlyKeeper=players.find(p=>p.club===a.id&&p.poz===0);
  makeClient(k,onlyKeeper);assert.equal(loanListing(k,onlyKeeper),'');
  assert.equal(loanOffers(w,k,onlyKeeper).length,0);
  for(const p of toLoan.slice(1,3)) manual(k,p);
  k.holdings[a.id]=6100;k.systems.chairClub=a.id;
  assert.equal(chairAction(w,k,a,'affiliate',b.id),'');
  assert.match(loanAffiliate(w,k,a,toLoan[3]),/giden kiralık sınırı/);
  const newParent=players.find(p=>p.club===c.id&&p.poz===2);
  makeClient(k,newParent,{ability:65});assert.equal(loanListing(k,newParent),'');
  assert.ok(!loanOffers(w,k,newParent).some(o=>o.club.id===b.id));
  assert.equal(rosterIndex(w,k).get(b.id).filter(p=>profile(k,p).loan).length,loanLimits.incoming);
});

test('affiliate requires effective lower division, caps its dates and shows unsigned terms', () => {
  const k=fresh(7),p=toLoan[0];
  k.holdings[a.id]=6100;k.systems.chairClub=a.id;
  assert.equal(chairAction(w,k,a,'affiliate',b.id),'');
  const wb=weeklyPlayerWages(k,rosterIndex(w,k));
  k.systems.divisions[b.id]=1;
  assert.match(loanAffiliate(w,k,a,p),/Uygun bir alt takım/);
  k.systems.divisions[b.id]=2;
  k.players[p.id]={...profile(k,p),contractUntilTurn:20};
  assert.equal(loanAffiliate(w,k,a,p),'');
  assert.equal(profile(k,p).loan.untilTurn,20);
  assert.equal(profile(k,p).loan.wageShare,100);
  const wa=weeklyPlayerWages(k,rosterIndex(w,k));
  assert.equal(wa.get(b.id)-wb.get(b.id),1000);
  assert.equal(wb.get(a.id)-wa.get(a.id),1000);
  const view=loanPanel(w,k,p);
  assert.match(view,/Kiralık sözleşmesi/);
  assert.match(view,/kiralayan %100/);
  assert.match(view,/13 hafta kaldı/);
  assert.match(view,/Anlaşmalı dönüş iste/);
});

test('pending loans revalidate parent term, medical and belonging before any money moves', () => {
  const k=fresh(9),p=toLoan[0];
  const before=k.cash;
  manual(k,p);
  assert.ok(k.systems.loanMarket[p.id].agreement);
  assert.equal(profile(k,p).loan,undefined);
  assert.match(transfer(w,k,p,c.id),/mevcut kiralama/);
  k.week=25;processLoans(w,k);assert.ok(k.systems.loanMarket[p.id].agreement);
  k.week=26;
  k.players[p.id].contractUntilTurn=31;
  processLoans(w,k);
  assert.equal(k.systems.loanMarket[p.id].agreement,undefined);
  assert.equal(profile(k,p).loan,undefined);
  assert.equal(k.cash,before);
  assert.equal(clubBudget(k,b),5e6);
});

test('related pending approval still pays no agency commission at next registration', () => {
  const k=fresh(9),p=toLoan[0];
  manual(k,p);
  k.week=26;
  k.holdings[b.id]=6000;k.systems.chairClub=b.id;
  const cash=k.cash;
  processLoans(w,k);
  assert.ok(profile(k,p).loan);
  assert.equal(k.cash,cash);
});

test('bonus forecast matches the contractual parent who really pays in matches', () => {
  const k=fresh(1),p=toLoan[0];
  k.systems.activeLeagues=[2];
  makeClient(k,p,{matchBonus:1000,goalBonus:0});
  manual(k,p);
  const before=clubBudget(k,a);
  simulateLeagues(w,k,rosterIndex(w,k));
  assert.equal(before-clubBudget(k,a),1000);
  weeklyClubPayroll(w,k,rosterIndex(w,k),new Set());
  assert.ok(k.systems.clubRecords[a.id].weeklyPlayerBonuses>0);
  assert.equal(k.systems.clubRecords[b.id].weeklyPlayerBonuses,0);
});

test('mutual return requires club authority, a window and four elapsed weeks', () => {
  const k=fresh(1),p=toLoan[0];
  manual(k,p);
  const afterFee=clubBudget(k,b);
  assert.match(negotiateLoanReturn(w,k,p),/başkanı görüşebilir/);
  k.holdings[b.id]=6000;k.systems.chairClub=b.id;
  k.week=4;assert.match(negotiateLoanReturn(w,k,p),/dört hafta/);
  k.week=9;assert.match(negotiateLoanReturn(w,k,p),/kayıt dönemi/);
  k.week=5;k.systems.clubRecords[a.id].cash=0;
  assert.match(negotiateLoanReturn(w,k,p),/mali onay/);
  k.systems.clubRecords[a.id].cash=5e6;
  assert.equal(negotiateLoanReturn(w,k,p),'');
  assert.equal(clubBudget(k,b),afterFee);
  assert.equal(profile(k,p).club,a.id);
  assert.equal(profile(k,p).registrationPending,undefined);
  assert.equal(profile(k,p).loan,undefined);
});

test('automatic loans keep first XI fit and see clubs through effective divisions', () => {
  const k=fresh(2);k.systems.activeLeagues=[1];
  const altered={...w,clubs:[a,{...b,lig:0},c]};
  k.systems.divisions[b.id]=2;
  processLoans(altered,k);
  const news=k.systems.clubLoanNews;
  assert.ok(news.some(row=>row.reason?.squadRole==='İlk 11 adayı'));
  assert.ok(news.some(row=>row.to===b.id));
  assert.equal(news.filter(row=>row.from===a.id).length,loanLimits.outgoing);
  assert.ok(news.every(row=>row.weeks>=loanLimits.minWeeks));
});
