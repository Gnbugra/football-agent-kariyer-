import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
const html=readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const E=await import('football-agent/engine.mjs'), A=await import('football-agent/agency.mjs'),
 C=await import('football-agent/clubs.mjs'), Q=await import('football-agent/club-economy.mjs'),
 R=await import('football-agent/roster-seeding.mjs');
const datasets=process.argv[2] ? [process.argv[2]] : ['Players2','Players25','Players24'];
if (process.env.FOOTBALL_AGENT_COMMUNITY_SOAK !== '1') console.log('Opt-in: FOOTBALL_AGENT_COMMUNITY_SOAK=1 node tests/community-roster-soak.mjs [dataset]');

if (process.env.FOOTBALL_AGENT_COMMUNITY_SOAK === '1') for(const dataset of datasets){
 let c=E.newCareer(dataset,44061);
 const game=Q.verifiedSaudiWorld(Q.normalizeEconomyWorld(world),c);
 E.repairClubDivisions(game,c); R.seedLeagueRosters(game,c); R.ensureLeagueRosterCoverage(game,c); C.setupClubEconomy(game,c,E.rosterIndex(game,c));
 const transfers=new Set(), loans=new Set();
 const seasons=Number(process.env.FOOTBALL_AGENT_VALUATION_SEASONS)||2;
 let reloads=0, protectedClubs=0, finiteClubs=0, fundedFees=0, maxSave=0, empty=0, under=0, noGK=0;
 const domestic=new Set(game.ligs.filter(l=>l.tip===1).map(l=>l.id));
 for(let week=1;week<=seasons*52;week++){
  A.advanceCareer(game,c);
  for(const d of c.systems.transfers){
   assert(E.transferWindow(d.week)); assert(Number.isSafeInteger(d.fee)&&d.fee>=0);
   const key=[d.year,d.week,d.pid,d.from,d.to].join('/');
   if(!transfers.has(key)) fundedFees+=d.fee;
   transfers.add(key);
  }
  for(const d of c.systems.clubLoanNews??[]){
   assert(E.transferWindow(d.week)); assert(Number.isSafeInteger(d.fee)&&d.fee>=0);
   loans.add([d.year,d.week,d.pid,d.from,d.to].join('/'));
  }
  assert(Number.isFinite(c.cash));
  if(week%13===0){
   const rosters=E.rosterIndex(game,c), ctx=C.clubValuationContext(game,c,rosters);
   const players=E.careerPlayers(game,c);
   assert.equal(new Set(players.map(p=>p.id)).size,players.length);
   for(const p of players){
    const val=E.marketValue(c,p);
    assert(Number.isSafeInteger(val)&&val>=0);
    const st=E.profile(c,p), rights=E.clubPlayerRightsValue(c,p);
    assert(Number.isSafeInteger(rights)&&rights>=0&&rights<=val);
    if(st.retired||!st.club||E.contractEndsAt(c,p,st)<=E.turn(c)) assert.equal(rights,0);
   }
   for (const club of game.clubs.filter(cl=>cl.id>0&&domestic.has(E.divisionFor(c,cl)))) {
      const lineup=(rosters.get(club.id)??[]).filter(p=>!E.awaitingRegistration(c,p)&&E.contractEndsAt(c,p)>E.turn(c));
      if(!lineup.length)empty++;if(lineup.length<11)under++;if(!lineup.some(p=>p.poz===0))noGK++;
   }
   for(const club of game.clubs.filter(cl=>cl.id>0&&cl.rep>0&&E.divisionFor(c,cl))){
    const b=C.clubValueBreakdown(game,c,club,ctx),quote=C.shareQuote(game,c,club,ctx);
    assert(Number.isSafeInteger(b.equity)&&b.equity>=0);
    assert(Number.isSafeInteger(quote)&&quote>=0);
    if(!b.equity){ assert.equal(quote,0); protectedClubs++; }
    finiteClubs++;
   }
   const raw=JSON.stringify(c);maxSave=Math.max(maxSave,Buffer.byteLength(raw));c=E.restoreCareer(JSON.parse(raw));reloads++;
   console.log(JSON.stringify({checkpoint:week,dataset,empty,under,noGK,maxSave,transfers:transfers.size,loans:loans.size,generated:players.filter(p=>p.community).length}));
  }
 }
 assert.equal(empty,0); assert.equal(under,0); assert.equal(noGK,0);
 assert(maxSave<35*1024*1024,'portable save within app limit');
 assert(transfers.size>seasons*30,`stalled transfer market: ${transfers.size}`);
 assert(loans.size>seasons*10,`stalled loan market: ${loans.size}`);
 console.log(JSON.stringify({dataset,seasons,weeks:seasons*52,reloads,finiteClubs,protectedClubs,transfers:transfers.size,loans:loans.size,fundedFees,maxSave,empty,under,noGK}));
}
