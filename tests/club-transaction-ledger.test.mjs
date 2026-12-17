import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const {newCareer,profile,clubBudget,clubFor,completeTransfer,nextWeek,annualSalary}=await import('football-agent/engine.mjs');
const {archiveClubSeasons,recordClubLoan}=await import('football-agent/club-season.mjs');
const {loanOffers,acceptLoan}=await import('football-agent/loans.mjs');

test('bonservis, ajans komisyonu ve kulüp kasaları aynı işlemi açıklar',()=>{
 const c=newCareer('Players2',44061); c.week=6;
 const p=world.Players2.find(x=>x.name==='Giovanni Leoni');
 const seller=clubFor(world,p.club), buyer=clubFor(world,3076);
 assert.notEqual(seller?.id,buyer.id);
 c.players[p.id]={...profile(c,p),signed:true,trust:100};
 c.systems.clubRecords[buyer.id]={cash:120000000};
 const a=clubBudget(c,buyer), b=clubBudget(c,seller), money=c.cash;
 const fee=3780000,commission=264600;
 const terms={club:buyer,from:seller.id,fee,commission,salary:795800,bonus:100};
 assert.equal(completeTransfer(world,c,p,terms),'');
 const book=c.systems.clubSeasonCurrent;
 assert.equal(book[buyer.id].purchaseFeesPaid,fee);
 assert.equal(book[buyer.id].transferCommissionsPaid,commission);
 assert.equal(book[buyer.id].purchases,1);
 assert.equal(book[seller.id].saleIncome,fee);
 assert.equal(c.cash-money,commission);
 assert.equal(a-clubBudget(c,buyer),fee+commission);
 assert.equal(clubBudget(c,seller)-b,fee);
 archiveClubSeasons(c);
 assert.equal(c.systems.clubSeasonHistory[0].clubs[buyer.id].transferCommissionsPaid,commission);
});

test('haftalık maaş payı hem ajans hem futbolcu kaydında bir kez görünür',()=>{
 const c=newCareer('Players2',44061);
 const p=world.Players2.find(x=>x.club>0);
 c.players[p.id]={...profile(c,p),salary:795800,signed:true,earnings:6};
 const before=c.cash;
 const fee=nextWeek(world,c);
 assert.equal(fee,383);
 assert.equal(fee,Math.round(annualSalary(c,p)*0.025/52));
 assert.equal(c.players[p.id].earnings,389);
 assert.equal(c.cash,before+fee-300-c.scout*100);
});

test('kiralık masrafı bedel ve komisyonu ayrı tutar, eski kayıt geriye dönük uydurulmaz',()=>{
 const c=newCareer('Players2',44061);
 recordClubLoan(c,{pid:1,from:1,to:2,fee:5000},90000,90000,1);
 recordClubLoan(c,{pid:2,from:1,to:2,fee:147000,commission:10290},90000,90000,1);
 const rows=c.systems.clubSeasonCurrent;
 assert.equal(rows[1].loanFeesReceived,152000);
 assert.equal(rows[2].loanFeesPaid,152000);
 assert.equal(rows[2].loanFeesRecorded,147000);
 assert.equal(rows[2].loanCommissionsPaid,10290);
 assert.equal(rows[2].loanFeesRecorded+rows[2].loanCommissionsPaid,157290);
});

test('manuel kiralama ödemesi gerçek masrafla aynı komisyonu kaydeder',()=>{
 const c=newCareer('Players2',44061);c.week=6;
 const p=world.Players2.find(x=>x.name==='Giovanni Leoni');
 const lender=clubFor(world,p.club);
 c.players[p.id]={...profile(c,p),signed:true,trust:100,contract:2028,salary:795800};
 c.systems.loanMarket={[p.id]:{since:1,offers:{}}};
 const [offer]=loanOffers(world,c,p);
 assert.ok(offer&&offer.fee>0);
 const borrower=offer.club;
 const before=clubBudget(c,borrower), received=clubBudget(c,lender), agency=c.cash;
 assert.equal(acceptLoan(world,c,p,borrower.id),'');
 const book=c.systems.clubSeasonCurrent,commission=Math.round(offer.fee*.07);
 assert.equal(book[borrower.id].loanFeesRecorded,offer.fee);
 assert.equal(book[borrower.id].loanCommissionsPaid,commission);
 assert.equal(before-clubBudget(c,borrower),offer.fee+commission);
 assert.equal(clubBudget(c,lender)-received,offer.fee);
 assert.equal(c.cash-agency,commission);
});
