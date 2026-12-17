import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const E=await import('football-agent/engine.mjs'), C=await import('football-agent/clubs.mjs');
const parent=E.clubFor(world,2186), borrower=E.clubFor(world,3040), player=world.Players2.find(p=>p.name==='Erling Haaland');
const snapshot=(c)=>[parent,borrower].map(club=>C.clubValueBreakdown(world,c,club));
function sample(){
 const c=E.newCareer('Players2',44061);
 C.setupClubEconomy(world,c,E.rosterIndex(world,c));
 return c;
}
test('real club and player: loan changes the sporting roster but never transfers ownership-rights value',()=>{
 const c=sample(), rights=E.clubPlayerRightsValue(c,player), [parent0,borrower0]=snapshot(c);
 const value=E.marketValue(c,player);
 c.players[player.id]={...E.profile(c,player),club:borrower.id,
  loan:{club:parent.id,start:1,untilTurn:27,wageShare:50,fee:0}};
 const [parent1,borrower1]=snapshot(c);assert(rights>0);
 assert.equal(parent1.rightsValue,parent0.rightsValue);
 assert.equal(borrower1.rightsValue,borrower0.rightsValue);
 assert.equal(parent0.sportingSquadValue-parent1.sportingSquadValue,value);
 assert.equal(borrower1.sportingSquadValue-borrower0.sportingSquadValue,value);
 c.players[player.id].contractUntilTurn=E.turn(c);
 const [parent2,borrower2]=snapshot(c);
 assert.equal(parent1.rightsValue-parent2.rightsValue,rights);
 assert.equal(borrower1.sportingSquadValue-borrower2.sportingSquadValue,value);
});
test('recurring operating margin is priced, temporary support and historical capex do not inflate equity',()=>{
 const c=sample(), st=c.systems.clubRecords[parent.id], initial=snapshot(c)[0];
 st.finance.transition=100e6; st.investment=50e6;
 assert.deepEqual(snapshot(c)[0],initial);
 st.finance.sponsorship+=10e6;
 const later=snapshot(c)[0];
 assert.equal(later.annualRevenue-initial.annualRevenue,10e6);
 assert.ok(later.operatingValue>initial.operatingValue&&later.equity>initial.equity);
 assert.equal(initial.rightsValue,later.rightsValue);
});
test('club quotes use same equity as agency stakes, subtract each separately payable obligation, and survive save/load',async()=>{
 const c=sample(), st=c.systems.clubRecords[parent.id], before=snapshot(c)[0];
 st.finance.debt=20e6;st.finance.arrears=5e6;st.finance.workout={balance:2e6};
 st.contractSettlements=[{remaining:3e6}];st.wear=2;
 const b=snapshot(c)[0];
 assert.equal(b.obligations-before.obligations,30e6);
 assert.equal(before.equity-b.equity,30e6+10000);
 assert.equal(C.shareQuote(world,c,parent),Math.round(b.equity/10));
 c.holdings[parent.id]=2500;
 const {agencyRanking}=await import('football-agent/agency-ranking.mjs');
 assert.equal(agencyRanking(world,c).find(x=>x.id===-1).assets,Math.round(b.equity/4));
 assert.deepEqual(snapshot(E.restoreCareer(JSON.parse(JSON.stringify(c))))[0],b);
 st.finance.debt=3e9;
 assert.equal(C.clubValue(world,c,parent),0);
 assert.equal(C.shareQuote(world,c,parent),0);
});
