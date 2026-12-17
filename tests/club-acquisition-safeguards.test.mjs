import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
const html = readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html', import.meta.url), 'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const {newCareer,buyShares,shareAcquisition,presidentClubId,clubBudget}=await import('football-agent/engine.mjs');
const {sellShares}=await import('football-agent/clubs.mjs');
const club={id:4209,name:'Sportivo Trinidense',rep:1};
const wages=new Map([[club.id,12000]]);
function career() {
  const c=newCareer('Players2',44061);
  c.week=9; c.cash=9000000;
  c.systems.clubRecords[club.id]={cash:75000,finance:{arrears:450000,debt:120000,weeklyPrincipal:1500,
    overhead:180000,media:600000,members:60000,sponsorship:60000,matchday:10000,weeks:[9,11,13,15],
    transition:90000000},contractSettlements:[{remaining:80000,weekly:10000,weeks:8}]};
  return c;
}

test('distressed buy cannot gain even minority control at the former taban price via normal action',()=>{
  const c=career(), before=structuredClone(c);
  assert.match(buyShares(c,club,1000),/mali plan/i);
  assert.match(buyShares(c,club,1000,{wages}),/ayrı onay/);
  assert.deepEqual(c,before);
  assert.equal(presidentClubId(c),null);
});

test('approved new ownership pays seller and actual capital separately, honors old bank debt and no double debit',()=>{
  const c=career(), f=c.systems.clubRecords[club.id].finance;
  const terms=shareAcquisition(c,club,0,wages), before=c.cash;
  assert.ok(terms.restricted); assert.ok(terms.capital > f.arrears);
  assert.equal(terms.quantity,5100); assert.equal(terms.price,0);
  const clone=structuredClone(c);
  clone.systems.clubRecords[club.id].finance.transition=0;
  assert.deepEqual(terms,shareAcquisition(clone,club,0,wages));
  assert.equal(buyShares(c,club,0,{wages,approvedRescueTotal:terms.total}),'');
  assert.equal(c.cash,before-terms.total);
  assert.equal(c.holdings[club.id],5100); assert.equal(presidentClubId(c),club.id);
  assert.equal(f.arrears,0); assert.equal(f.debt,120000);
  assert.equal(clubBudget(c,club),75000+terms.capital-450000);
  assert.equal(c.systems.clubSeasonCurrent[club.id].capitalContributions,terms.capital);
  assert.equal(c.systems.clubSeasonCurrent[club.id].capitalArrearsPaid,450000);
  assert.match(buyShares(c,club,0,{wages,approvedRescueTotal:terms.total}),/toparlanma/);
  assert.match(sellShares(c,club,0),/satış teklifi yok/);
  assert.equal(c.cash,before-terms.total);
});

test('stale capital, insufficient agency cash, second chair and out-of-window changes are nonmutating',()=>{
  for (const kind of ['stale','cash','second','closed']) {
    const c=career(), t=shareAcquisition(c,club,1000,wages);
    if(kind==='stale') c.systems.clubRecords[club.id].finance.arrears+=1234;
    if(kind==='cash') c.cash=t.total-1;
    if(kind==='closed') c.week=26;
    if(kind==='second') {
      c.holdings[4444]=6000; c.systems.chairClub=4444;
    }
    const before=structuredClone(c);
    assert.ok(buyShares(c,club,1000,{wages,approvedRescueTotal:t.total}),kind);
    assert.deepEqual(c,before,kind);
  }
});

test('existing shares are counted toward 51% and healthy minority trades remain unchanged',()=>{
  const c=career(); c.holdings[club.id]=4000;
  const t=shareAcquisition(c,club,1000,wages); assert.equal(t.quantity,1100);
  assert.equal(buyShares(c,club,1000,{wages,approvedRescueTotal:t.total}),'');
  assert.equal(c.holdings[club.id],5100);
  const healthy=career(); healthy.systems.clubRecords[club.id]={cash:75000};
  const start=healthy.cash;
  assert.equal(buyShares(healthy,club,100000),'');
  assert.equal(healthy.cash,start-103000);
  assert.equal(healthy.holdings[club.id],1000);
  assert.equal(sellShares(healthy,club,100000),'');
  assert.equal(healthy.cash,start-3000);
  assert.match(buyShares(healthy,club),/fiyatı doğrulanamadı/);
});
