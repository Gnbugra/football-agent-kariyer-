import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

const html = readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html', import.meta.url), 'utf8');
const { imports } = JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(specifier, context, next) {
  return imports[specifier] ? {url: imports[specifier], shortCircuit: true} : next(specifier, context);
}});
const world = JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
const { clubBudget, clubFor, newCareer, profile, offers, completeTransfer, relatedClubDeal, counterOffer } = await import('football-agent/engine.mjs');
const { acceptLoan, loanOffers, counterLoan, processLoans } = await import('football-agent/loans.mjs');
const buyer = clubFor(world,3076);
const player = world.Players2.find(x=>x.name==='Giovanni Leoni');
const source = clubFor(world,player.club);
function transferSetup(side) {
  const c = newCareer('Players2',44061);
  c.week=6;
  c.systems.clubRecords[buyer.id]={cash:500000000,relation:10};
  c.players[player.id]={...profile(c,player),signed:true,trust:100};
  if(side === 'buyer') c.holdings[buyer.id]=6000;
  if(side === 'seller') {
    c.holdings[source.id]=6000;
    c.systems.chairClub=null;
    c.systems.clubRecords[source.id]={chairResigned:true};
  }
  return c;
}
test('ordinary agency transfer still pays the same agent commission',()=>{
 const c=transferSetup();
 const quote=offers(world,c,player,buyer)[0];
 assert.ok(quote.commission>0);
 const cash=c.cash;
 assert.equal(completeTransfer(world,c,player,quote),'');
 assert.equal(c.cash-cash,quote.commission);
});
for (const side of ['buyer','seller']) test(`paid agency transfer with ${side} controlled cannot pay commission`,()=>{
 const c=transferSetup(side);
 const quote=offers(world,c,player,buyer)[0];
 assert.ok(relatedClubDeal(c, source.id, buyer.id));
 assert.equal(quote.commission,0);
 const cash=c.cash, sellerCash=clubBudget(c,source), buyerCash=clubBudget(c,buyer);
 // Same settlement path as a pre-update pending deal.
 const inflated={...quote,fee:quote.fee*2,commission:250000};
 assert.match(completeTransfer(world,c,player,inflated),/Bağımsız kurul/);
 assert.equal(clubBudget(c,buyer),buyerCash);
 assert.equal(completeTransfer(world,c,player,{...quote,commission:250000}),'');
 assert.equal(c.cash,cash);
 assert.equal(clubBudget(c,buyer),buyerCash-quote.fee);
 assert.equal(clubBudget(c,source),sellerCash+quote.fee);
 assert.equal(c.systems.transfers[0].relatedParty,true);
});
function loanSetup(related) {
 const c=transferSetup();
 c.systems.loanMarket={[player.id]:{ since:6, offers:{} }};
 const raw=loanOffers(world,c,player).find(offer=>offer.fee>0);
 assert.ok(raw,'positive loan quote');
 if(related) c.holdings[raw.club.id]=6000;
 return [c,raw];
}
test('paid loan to controlled borrower is independently reviewed and pays no commission',()=>{
 const [c,raw]=loanSetup(true);
 const cash=c.cash, buyerCash=clubBudget(c,raw.club), parentCash=clubBudget(c,source);
 assert.match(counterLoan(world,c,player,raw.club.id,'fee'),/bağımsız kurul/);
 assert.equal(acceptLoan(world,c,player,raw.club.id),'');
 assert.equal(c.cash,cash);
 assert.equal(clubBudget(c,raw.club),buyerCash-raw.fee);
 assert.equal(clubBudget(c,source),parentCash+raw.fee);
 assert.equal(c.systems.clubLoanNews[0].relatedParty,true);
});
test('old unrelated loan still pays normal commission; late mismatched related terms do not settle',()=>{
 const [c,raw]=loanSetup(false);
 const cash=c.cash;
 assert.equal(acceptLoan(world,c,player,raw.club.id),'');
 assert.equal(c.cash-cash,Math.round(raw.fee*0.07));
 const [legacy,old]=loanSetup(true);
 legacy.systems.loanMarket[player.id].agreement={club:old.club.id,from:source.id,fee:old.fee*2,wageShare:old.wageShare,weeks:old.weeks};
 const oldCash=legacy.cash;
 processLoans(world,legacy);
 assert.equal(profile(legacy,player).club,source.id);
 assert.equal(legacy.cash,oldCash);
 assert.ok(legacy.logs.some(x=>x.includes('Bağımsız kurul')));
});
test('selling an ownership stake after signing a related pending loan never activates a commission',()=>{
 const [c]=loanSetup(false);
 c.week=12;
 const quote=loanOffers(world,c,player).find(x=>x.fee>0);
 c.holdings[quote.club.id]=6000;
 assert.equal(acceptLoan(world,c,player,quote.club.id),'');
 assert.equal(c.systems.loanMarket[player.id].agreement.relatedParty,true);
 delete c.holdings[quote.club.id];
 const cash=c.cash;
 c.week=26;
 processLoans(world,c);
 assert.equal(profile(c,player).club,quote.club.id);
 assert.equal(c.cash,cash);
});
