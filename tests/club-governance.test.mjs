import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
const html = readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html', import.meta.url), 'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const [{newCareer, buyShares, presidentClubId, setClubPresidency, canFundClubCommitment, clubBudget, turn}, 
 {advanceClubGovernance, clubBoardView, clubElectionAction, isMemberClub, normalizeClubGovernance},
 {clubState, seasonClubMaintenance, lightClubSupport, sellShares, serviceClubFacilities}] = await Promise.all([
 import('football-agent/engine.mjs'),import('football-agent/club-governance.mjs'),import('football-agent/clubs.mjs')]);
const fb=world.clubs.find(c=>c.id===3149), juve=world.clubs.find(c=>c.id===3076), inter=world.clubs.find(c=>c.id===3077);
const getCareer=()=>newCareer('Players2',44061);
const at=(c,t)=>{ c.year=2026+Math.floor((t-1)/52);c.week=(t-1)%52+1; };

test('member clubs cannot sell control; shareholder clubs still elect the majority owner',()=>{
 const c=getCareer(); c.week=12;c.cash=1000000000;
 assert.ok(isMemberClub(fb.id));assert.ok(!isMemberClub(juve.id));
 const cash=c.cash;
 assert.match(buyShares(c,fb,10000000),/hisse alımı yok/);
 assert.equal(c.cash,cash);
 assert.match(setClubPresidency(c,fb,'take'),/üyelerin seçimiyle/);
 for(let i=0;i<6;i++)assert.equal(buyShares(c,juve,10000000),'');
 assert.equal(presidentClubId(c),juve.id);
});

test('legacy member-club chair, money, roster, and shares survive migration, but shares no longer lock presidency',()=>{
 const c=getCareer();c.week=18;c.holdings[fb.id]=6000;c.systems.chairClub=fb.id;
 c.systems.clubRecords[fb.id]={cash:1234567,chairSince:2,formation:'4-4-2',captain:321};
 normalizeClubGovernance(world,c);
 assert.equal(presidentClubId(c),fb.id);
 assert.equal(c.systems.clubMandate.legacy,true);
 assert.equal(clubBudget(c,fb),1234567);
 assert.equal(clubState(c,fb).formation,'4-4-2');
 assert.equal(c.holdings[fb.id],6000);
 const snapshot=JSON.parse(JSON.stringify(c));
 normalizeClubGovernance(world,snapshot);
 assert.deepEqual(snapshot,c);
 assert.equal(sellShares(c,fb,1000000),'');
 assert.equal(c.holdings[fb.id],5000);
 assert.equal(presidentClubId(c),fb.id);
 assert.equal(setClubPresidency(c,fb,'resign'),'');
 assert.equal(presidentClubId(c),null);
 assert.equal(c.holdings[fb.id],5000);
 assert.equal(clubState(c,fb).captain,undefined);
});

test('memberships require time, candidacy requires the window, election resolves once, and a mandate can expire',()=>{
 const c=getCareer();c.respect=110;
 const chair=clubBoardView(world,c,fb);
 c.systems.clubRecords[fb.id].relation=10;
 assert.equal(clubElectionAction(world,c,fb,'join'),'');
 assert.match(clubElectionAction(world,c,fb,'stand','academy'),/sekiz hafta/);
 at(c,10);
 assert.match(clubElectionAction(world,c,fb,'stand','academy'),/12 ila 4/);
 at(c,chair.termEnd-7);
 assert.equal(clubElectionAction(world,c,fb,'stand','academy'),'');
 const due=chair.termEnd;
 at(c,due-1);advanceClubGovernance(world,c);assert.equal(presidentClubId(c),null);
 at(c,due);advanceClubGovernance(world,c);assert.equal(presidentClubId(c),fb.id);
 assert.equal(clubState(c,fb).strategy,'young');
 const vote = {...chair.lastVote};
 assert.equal(vote.won,true);
 assert.equal(c.holdings[fb.id],undefined);
 advanceClubGovernance(world,c);assert.deepEqual(chair.lastVote,vote);
 at(c,chair.termEnd);advanceClubGovernance(world,c);
 assert.equal(presidentClubId(c),null);assert.match(chair.lastChange,/Üye seçimi/);
});

test('persistently weak NPC boards can change; confidence never seizes a majority shareholder',()=>{
 const c=getCareer();c.holdings[juve.id]=6000;c.systems.chairClub=juve.id;
 const ai=clubBoardView(world,c,inter);
 const human=clubBoardView(world,c,juve);
 for(const board of [ai,human])Object.assign(board,{ confidence:20,lowReviews:2,oversight:true, since:1 });
 at(c,34);advanceClubGovernance(world,c);
 assert.equal(ai.seq,1);assert.equal(ai.history.length,1);
 assert.equal(human.seq,0);assert.equal(c.holdings[juve.id],6000);
 assert.equal(presidentClubId(c),juve.id);
 c.systems.clubRecords[juve.id].cash=100000;
 assert.equal(canFundClubCommitment(c,juve,new Map(),30000),false);
 assert.equal(canFundClubCommitment(c,juve,new Map(),0),true);
});

test('both ownership modes can pay maintenance once and insolvent clubs cannot borrow to repair',()=>{
 const c=getCareer();c.week=1;
 c.holdings[juve.id]=6000;c.systems.chairClub=juve.id;
 c.systems.clubRecords[juve.id]={cash:100000000,autoMaintenance:true};
 c.systems.clubRecords[inter.id]={cash:100000000};
 c.systems.clubRecords[fb.id]={cash:0};
 seasonClubMaintenance(world,c);
 assert.equal(clubState(c,juve).wear,0);assert.equal(clubBudget(c,juve),99995000);
 assert.equal(clubState(c,inter).wear,0);assert.equal(clubBudget(c,inter),99995000);
 assert.equal(clubState(c,fb).wear,1);assert.equal(clubBudget(c,fb),0);
 serviceClubFacilities(world,c,new Map(),true);
 assert.equal(clubBudget(c,inter),99995000);
});

test('light results feed board-visible support; AI investment is a bounded real cash expense',()=>{
 const c=getCareer();c.week=9;advanceClubGovernance(world,c,0);
 const state=clubState(c,inter);
 Object.assign(state,{cash:25000000,wear:0});
 lightClubSupport(c,inter,2,1);assert.ok(state.support>65);
 const cash=state.cash;
 serviceClubFacilities(world,c,new Map([[inter.id,[world.Players2.find(p=>p.club===inter.id)]]]));
 const investment=state.lastBoardInvestment;
 assert.ok(investment);assert.equal(state.cash,cash-investment.cost);
 serviceClubFacilities(world,c,new Map([[inter.id,[world.Players2.find(p=>p.club===inter.id)]]]));
 assert.equal(state.cash,cash-investment.cost);
});
