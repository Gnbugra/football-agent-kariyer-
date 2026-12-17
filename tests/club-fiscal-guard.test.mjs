import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const [{discretionaryAllowance, operatingCommitments},{newCareer, repairClubDivisions, divisionFor, profile,
  annualSalary, clubDiscretionaryAllowance, rosterIndex, weeklyPlayerWages},{chairAction},{trackClubRecovery}] = await Promise.all([
 import('football-agent/club-economy.mjs'),import('football-agent/engine.mjs'),import('football-agent/clubs.mjs'),
 import('football-agent/club-recovery.mjs')]);
const plan=()=>({year:2026,media:2000000,sponsorship:0,members:2000000,matchday:0,weeks:[],overhead:1000000,arrears:0,debt:0,transition:0});
test('cash-rich but structurally insolvent clubs cannot turn one-off support into a new capex budget',()=>{
 const f=plan();f.transition=20000000;
 assert.equal(discretionaryAllowance(f,25000000,1,1,90000),0);
 assert.equal(discretionaryAllowance(f,25000000,1,1,90000,[{weekly:500000,end:2}]),0);
 assert.equal(f.arrears,0);
});
test('fiscal forecast preserves a cash reserve, charges annual overhead, and debits earlier commitments',()=>{
 const f=plan();
 const legit=discretionaryAllowance(f,2000000,1,1,25000);
 assert.equal(legit,365000);
 assert.ok(discretionaryAllowance(f,800,2,2,30000)<1000);
 assert.equal(discretionaryAllowance(f,2000000,1,1,25000,[],[],legit/2),legit/2);
 assert.ok(discretionaryAllowance(f,2000000,1,1,30000)<legit);
 f.workout={balance:10000,weekly:50};
 assert.equal(discretionaryAllowance(f,2000000,1,1,25000),0);
});
test('forecast counts debt service, last settlement payment, and only the contracted weeks of sponsorship',()=>{
 const f=plan();f.debt=520000;f.weeklyPrincipal=10000;
 const x=operatingCommitments(f,15000,[{weekly:10000,end:9}],[{remaining:30000,weeks:52,weekly:500}],4);
 assert.equal(x.revenue,4050000);
 assert.equal(x.ongoing,780000+1000000+520000+44200+30000);
});
test('early warning uses capped sponsorship and longer runway without touching cash, arrears or a contract',()=>{
 const c=newCareer('Players2',44061);
 const club=world.clubs.find(c=>c.id===3076);
 const state=c.systems.clubRecords[club.id]={cash:1500000,finance:{...plan(),weeklyStay:95000,arrears:45000}};
 const before={cash:state.cash,arrears:state.finance.arrears};
 for(let i=0;i<3;i++) trackClubRecovery(c,club,state,70000);
 assert.ok(state.recovery.active);assert.equal(state.recovery.level,'restricted');
 assert.deepEqual({cash:state.cash,arrears:state.finance.arrears},before);
});
test('new facility spending respects the reserve; a rejected bid has no cash or level side effect',()=>{
 const club=world.clubs.find(x=>x.id===3076),c=newCareer('Players2',44061);
 c.holdings[club.id]=6000;c.systems.chairClub=club.id;
 const state=c.systems.clubRecords[club.id]={cash:25000000,finance:{...plan(),transition:100000000}};
 const wages=weeklyPlayerWages(c,rosterIndex(world,c));
 assert.equal(clubDiscretionaryAllowance(c,club,wages),0);
 assert.match(chairAction(world,c,club,'training'),/26 haftalık/);
 assert.equal(state.training,undefined);assert.equal(state.cash,25000000);assert.equal(state.discretionary,undefined);
});
test('Belgrano affiliation applies only at a clean season boundary, with contract and liability unchanged',()=>{
 const club=world.clubs.find(x=>x.id===6199),c=newCareer('Players25',44061);
 const player=world.Players25.find(x=>x.club===club.id);
 const wage=annualSalary(c,player);
 c.week=12;
 c.systems.results[37]={1:{3393:[1,0]}};
 c.systems.clubRecords[club.id]={cash:123,finance:{...plan(),year:c.year+1,arrears:20000}};
 repairClubDivisions(world,c);
 assert.equal(divisionFor(c,club),0);
 assert.deepEqual(c.systems.results[37],{1:{3393:[1,0]}});
 c.year++;c.week=1;c.systems.results={};
 repairClubDivisions(world,c);
 assert.equal(divisionFor(c,club),37);
 assert.equal(c.systems.clubRecords[club.id].finance.arrears,20000);
 assert.equal(c.systems.clubRecords[club.id].finance.year,null);
 assert.equal(c.systems.clubRecords[club.id].cash,123);
 assert.equal(profile(c,player).club,club.id);
 assert.equal(annualSalary(c,player),wage);
 c.systems.divisions[club.id]=83;repairClubDivisions(world,c);
 assert.equal(divisionFor(c,club),83);
});
test('verified Saudi clubs get the mapped country and tier only before the next unplayed season', async () => {
 const {verifiedSaudiWorld}=await import('football-agent/club-economy.mjs');
 const c=newCareer('Players25',44061);
 c.week=23;c.systems.results[103]={1:{4458:[1,0]}};
 const p=world.Players25.find(p=>p.club===4458);
 const info=c.systems.clubRecords[4458]={cash:1234,finance:{...plan(),arrears:450000}};
 const salary=annualSalary(c,p);
 assert.strictEqual(verifiedSaudiWorld(world,c),world);
 assert.deepEqual(c.systems.results[103],{1:{4458:[1,0]}});
 c.year++;c.week=1;c.systems.results={};
 const current=verifiedSaudiWorld(world,c);
 assert.equal(current.clubs.find(x=>x.id===4458).ulke,163);
 assert.equal(current.clubs.find(x=>x.id===4458).lig,22);
 assert.equal(current.clubs.find(x=>x.id===5142).lig,22);
 assert.equal(world.clubs.find(x=>x.id===4458).lig,103);
 assert.equal(info.finance.arrears,450000);assert.equal(info.cash,1234);
 assert.equal(p.club,4458);assert.equal(annualSalary(c,p),salary);
 assert.strictEqual(verifiedSaudiWorld(world,c),current);
});
test('wage relief preserves reserves and only permits one compensated exit per market window', async () => {
 const {settleExceptionalContracts}=await import('football-agent/club-recovery.mjs');
 const {ageAt,canReleaseRotationPlayer}=await import('football-agent/engine.mjs');
 const c=newCareer('Players2',44061);
 const club=world.clubs.find(x=>x.id===3076);
 const info=c.systems.clubRecords[club.id]={cash:10000,weeklyPayroll:160000,finance:plan(),
   recovery:{active:true,streak:8,weeklyIncome:50000,weeklyGap:125000}};
 const roster=rosterIndex(world,c).get(club.id);
 const candidates=roster.filter(p=>ageAt(c,p)>=23&&canReleaseRotationPlayer(c,club,p,roster));
 assert.ok(candidates.length>=2);
 c.week=5;
 for(const p of candidates)c.players[p.id]={...profile(c,p),salary:2080000,contract:2028,listingSource:'club',clubListedAt:1,listed:true};
 settleExceptionalContracts(world,c,rosterIndex(world,c));
 assert.equal(info.cash,10000);
 assert.equal(info.contractSettlements.length,1);
 const first=info.recovery.lastSettlement;
 assert.equal(first.compensation,info.contractSettlements[0].remaining);
 assert.ok(first.weeklySaving>0);
 assert.equal(info.recovery.wageRelief.count,1);
 c.week=8;settleExceptionalContracts(world,c,rosterIndex(world,c));
 assert.equal(info.contractSettlements.length,1);
});
test('a club cannot paper over wage stress with a huge new settlement guarantee', async () => {
 const {settleExceptionalContracts}=await import('football-agent/club-recovery.mjs');
 const {ageAt,canReleaseRotationPlayer}=await import('football-agent/engine.mjs');
 const c=newCareer('Players2',44061);
 const club=world.clubs.find(x=>x.id===3076);
 const info=c.systems.clubRecords[club.id]={cash:10000,weeklyPayroll:160000,finance:plan(),
   recovery:{active:true,streak:8,weeklyIncome:18000,weeklyGap:125000}};
 const roster=rosterIndex(world,c).get(club.id);
 const p=roster.find(p=>ageAt(c,p)>=23&&canReleaseRotationPlayer(c,club,p,roster));
 assert.ok(p);
 c.week=5;
 c.players[p.id]={...profile(c,p),salary:2080000,contract:2028,listingSource:'club',clubListedAt:1,listed:true};
 settleExceptionalContracts(world,c,rosterIndex(world,c));
 assert.equal(profile(c,p).club,club.id);
 assert.equal(annualSalary(c,p),2080000);
 assert.equal(info.contractSettlements,undefined);
 assert.equal(info.cash,10000);
});
