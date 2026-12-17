import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const data=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const E=await import('football-agent/engine.mjs'),C=await import('football-agent/clubs.mjs'),
 R=await import('football-agent/roster-seeding.mjs'),Q=await import('football-agent/club-economy.mjs'),
 L=await import('football-agent/player-lifecycle.mjs'),M=await import('football-agent/competitions.mjs');
function staged(ds='Players2'){
 const c=E.newCareer(ds,44061);
 const w=Q.verifiedSaudiWorld(Q.normalizeEconomyWorld(data),c);
 E.repairClubDivisions(w,c);R.seedLeagueRosters(w,c);
 return [w,c];
}
function registered(c,roster){return (roster??[]).filter(p=>!E.awaitingRegistration(c,p)&&E.contractEndsAt(c,p)>E.turn(c));}
function domestic(w,c) {
 const ids=new Set(w.ligs.filter(l=>l.tip===1).map(l=>l.id)), grouped=new Map();
 for(const club of w.clubs)if(club.id>0&&ids.has(E.divisionFor(c,club))){
  const key=E.divisionFor(c,club);
  if(!grouped.has(key))grouped.set(key,[]);
  grouped.get(key).push(club);
 }
 return [...grouped.values()].filter(x=>x.length>1).flat();
}
test('all three starts restore genuine domestic rosters, not independent/placeholder clubs',()=>{
 for(const ds of Object.keys(E.datasets)){
  const [w,c]=staged(ds), before=E.rosterIndex(w,c), participants=domestic(w,c);
  assert(participants.length>3000);
  assert(participants.filter(cl=>!before.has(cl.id)).length>2500);
  assert(R.ensureLeagueRosterCoverage(w,c)>30000);
  const after=E.rosterIndex(w,c), all=E.careerPlayers(w,c), community=all.filter(p=>p.community);
  assert.equal(new Set(all.map(p=>p.id)).size,all.length);
  for(const club of participants){
   const reg=registered(c,after.get(club.id));
   assert(reg.length>=14,`${ds} ${club.name}: ${reg.length}`);
   assert(reg.some(p=>p.poz===0),`${ds} ${club.name} missing GK`);
   assert(reg.filter(p=>p.community).every(p=>p.nat===club.ulke && Number.isFinite(E.annualSalary(c,p))));
  }
  assert(community.every(p=>E.divisionFor(c,E.clubFor(w,p.club))>0));
  const once=JSON.stringify(c.systems.communityRosters);
  assert(once.length<1900000);
  assert.equal(R.ensureLeagueRosterCoverage(w,c),0);
  assert.equal(JSON.stringify(c.systems.communityRosters),once);
  const r=E.restoreCareer(JSON.parse(JSON.stringify(c)));
  assert.equal(R.ensureLeagueRosterCoverage(w,r),0);
  const p=community.at(-1);
  assert.deepEqual(E.playerFor(w,r,p.id),p);
 }
});
test('legacy midseason repair protects old rows, loans and results; unpaid locals do not become estimated salaries',()=>{
 const [w,c]=staged(); c.week=23;
 const cl=domestic(w,c).find(x=>x.id>0&&!E.rosterIndex(w,c).has(x.id));
 const source=w.Players2.find(x=>x.club&&x.poz===0);
 c.systems.results[cl.lig]={1:{[cl.id]:[2,1,null,null]}};
 c.players[source.id]={...E.profile(c,source),club:cl.id,contractUntilTurn:100,loan:{club:source.club,untilTurn:28,wageShare:55,fee:20000,start:10}};
 c.systems.clubRecords[cl.id]={cash:0,recovery:{active:true},finance:{arrears:450000}};
 const before=structuredClone(c.players[source.id]), results=JSON.stringify(c.systems.results);
 R.ensureLeagueRosterCoverage(w,c);
 const locals=registered(c,E.rosterIndex(w,c).get(cl.id)).filter(p=>p.community);
 assert(locals.length>=13);assert(locals.every(p=>E.annualSalary(c,p)===0));
 assert.deepEqual(c.players[source.id],before);assert.equal(JSON.stringify(c.systems.results),results);
 assert.equal(c.systems.clubRecords[cl.id].finance.arrears,450000);assert.equal(c.systems.clubRecords[cl.id].cash,0);
});
test('expired cohorts get new IDs, a tracked identity is retained, and later depletion repairs again',()=>{
 const [w,c]=staged(); R.ensureLeagueRosterCoverage(w,c);
 const [id,entry]=Object.entries(c.systems.communityRosters).find(([,e])=>e[1].length>=14);
 const old=registered(c,E.rosterIndex(w,c).get(+id)).filter(p=>p.community);
 const keep=old[0];
 c.players[keep.id]={...E.profile(c,keep),signed:true};
 c.systems.extras={favorites:[old[1].id]};
 c.year+=5;
 L.closePlayerSeason(w,c);
 assert(E.playerFor(w,c,keep.id)); assert(E.playerFor(w,c,old[1].id));
 const roster=registered(c,E.rosterIndex(w,c).get(+id));
 assert(roster.length>=14 && roster.some(p=>p.poz===0));
 assert(roster.some(p=>p.community && !old.find(x=>x.id===p.id)));
 assert(c.systems.communityRosters[id][0]>entry[1].length);
});
test('light fixtures with too few registered players get no ordinary score or phantom minutes',()=>{
 const [w,c]=staged();
 c.systems.activeLeagues=[];
 const without=new Map();
 M.simulateLeagues(w,c,without);
 const fixtures=Object.values(c.systems.results).flatMap(year=>Object.values(year[1]??{}));
 assert(fixtures.length>1000);
 assert(fixtures.every(row=>row[0]===0&&row[1]===0&&row[2]==='abandoned'));
 assert.equal(Object.keys(M.competitionState(c).lightMinutes).length,0);
});
test('new local registration cannot instantly create transfer or loan income; amateur rights stay zero',async()=>{
 const [w,c]=staged(); c.week=23;
 const cl=domestic(w,c).find(x=>!E.rosterIndex(w,c).has(x.id));
 c.systems.clubRecords[cl.id]={cash:0,recovery:{active:true},finance:{arrears:450000}};
 R.ensureLeagueRosterCoverage(w,c);
 const candidate=registered(c,E.rosterIndex(w,c).get(cl.id)).find(p=>p.community);
 const state=c.players[candidate.id]={...E.profile(c,candidate),signed:true,trust:125};
 assert.equal(E.communityRegistrationWait(c,candidate,state),8);
 assert.ok(E.marketValue(c,candidate)>0);assert.equal(E.clubPlayerRightsValue(c,candidate),0);
 assert.deepEqual(E.offers(w,c,candidate),[]);
 const {loanListing}=await import('football-agent/loans.mjs');
 assert.match(loanListing(c,candidate),/amatör/i);
 c.week+=8;
 assert.equal(E.communityRegistrationWait(c,candidate,state),0);
 assert.equal(E.transferFee(c,candidate),0);
 assert.match(loanListing(c,candidate),/amatör/i);
});
