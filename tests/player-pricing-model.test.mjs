import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

const html=readFileSync(process.env.FOOTBALL_AGENT_HTML??new URL('../index.html',import.meta.url),'utf8');
const {imports}=JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(s,c,n){ return imports[s]?{url:imports[s],shortCircuit:true}:n(s,c); }});
const world=JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1],'base64')))['./world.json'];
const E=await import('football-agent/engine.mjs');
const X=await import('football-agent/career-extras.mjs');
const newSave=(key='Players2')=>E.newCareer(key,44061);
const find=(name,key='Players2')=>world[key].find(x=>x.name===name);
const ronaldo='Cristiano Ronaldo', mbappe='Kylian Mbappé';

test('cross-snapshot veteran inflation is normalized without flattening prime stars',()=>{
  const results=Object.keys(E.datasets).map(key=>{
    const c=newSave(key);
    return [E.marketValue(c,find(ronaldo,key)),E.marketValue(c,find(mbappe,key))];
  });
  assert.ok(results[0][0]>2e6 && results[0][0]<results[1][0]);
  assert.ok(results[0][0]<10e6 && results[2][0]<16e6);
  assert.ok(results.every(([vet,prime])=>prime>=135e6 && prime<=190e6 && vet<prime*.12));
  // Identical non-Ronaldo inputs receive identical correction: no identity override.
  const c=newSave(), copied={...find(ronaldo),name:'Veteran example', id:800001};
  assert.equal(E.marketValue(c, copied), E.marketValue(c, find(ronaldo)));
});
test('missing or extreme database value uses a sane baseline and bounded premium',()=>{
  const c=newSave(),p=find('Arda Güler');
  const missing={...p,value:0}, veryHigh={...p,value:1e12}, absurdAbility={...p,ca:99999,pa:99999,value:9e20};
  assert.ok(E.marketValue(c,missing)>10e6);
  assert.ok(E.marketValue(c,veryHigh)/E.marketValue(c,missing)<2.1);
  assert.ok(E.marketValue(c,absurdAbility)<=250e6);
});
test('editing talent resets the base evaluation for both existing and previously unseen state',()=>{
  const c=newSave(),p=find('Arda Güler'),original=E.marketValue(c,p);
  assert.equal(X.editDatabase(world,c,'players',p.id,{name:p.name,ca:93,pa:96}),'');
  let edited=X.careerWorld(world,c).Players2.find(x=>x.id===p.id);
  assert.ok(E.marketValue(c,edited)>original*2);
  assert.equal(edited.marketSourceCa,p.ca);
  c.players[p.id]={...E.profile(c,edited),signed:true,trust:120,contractUntilTurn:70};
  assert.equal(X.editDatabase(world,c,'players',p.id,{name:p.name,ca:69,pa:73}),'');
  edited=X.careerWorld(world,c).Players2.find(x=>x.id===p.id);
  assert.ok(E.marketValue(c,edited)<original*.30);
  const loaded=E.restoreCareer(JSON.parse(JSON.stringify(c)));
  assert.equal(E.marketValue(loaded,X.careerWorld(world,loaded).Players2.find(x=>x.id===p.id)),E.marketValue(c,edited));
  assert.equal(E.contractEndsAt(loaded,edited),70);
});
test('intrinsic value and contract rights distinguish player, expiry, free agent and loan parent',()=>{
  const c=newSave(), p=find(mbappe), before=E.marketValue(c,p);
  const state=c.players[p.id]={...E.profile(c,p),contractUntilTurn:157};
  const full=E.clubPlayerRightsValue(c,p);
  state.contractUntilTurn=2;
  const one=E.clubPlayerRightsValue(c,p);
  assert.ok(full>0 && full<=before);
  assert.ok(one>0 && one<full*.03);
  state.loan={club:state.club,untilTurn:40};
  state.club=3076;
  assert.equal(E.clubPlayerRightsValue(c,p),one);
  state.contractUntilTurn=1;
  assert.equal(E.clubPlayerRightsValue(c,p),0);
  assert.equal(E.marketValue(c,p),before);
  delete state.loan;
  state.club=0;
  state.contractUntilTurn=100;
  assert.equal(E.clubPlayerRightsValue(c,p),0);
  assert.equal(E.marketValue(c,p),before);
  state.retired=true;
  assert.equal(E.marketValue(c,p),0);
});
test('actual buyer quotes approach expiry smoothly rather than jump at 52 weeks',()=>{
  const c=newSave(),p=find('Giovanni Leoni'),buyer=E.clubFor(world,3076);
  c.week=6;
  c.systems.clubRecords[buyer.id]={cash:500000000,relation:10};
  const state=c.players[p.id]={...E.profile(c,p),signed:true,trust:300};
  const quote=weeks=>{
    state.contractUntilTurn=E.turn(c)+weeks;
    return E.offers(world,c,p,buyer)[0].fee;
  };
  const phases=[1,13,26,52,53,104,156].map(quote);
  assert.ok(phases.every((x,i)=>i===0||x>phases[i-1]));
  assert.ok(phases[4]/phases[3]<1.025);
  assert.ok(phases[0]/phases[6]<.025);
  state.listed=true;
  assert.ok(E.transferFee(c,p,{listed:true})<E.transferFee(c,p,{listed:false}));
  assert.equal(E.transferFee(c,p,{demand:0.16,wageRelief:true})<E.transferFee(c,p,{demand:0.16}),true);
});
test('pre-contract zero fee, settled legacy fees and wages stay intact',()=>{
  const c=newSave(),p=find('Giovanni Leoni'),buyer=E.clubFor(world,3076);
  c.week=52;
  c.systems.clubRecords[buyer.id]={cash:500e6,relation:10};
  c.players[p.id]={...E.profile(c,p),signed:true,trust:300,contract:c.year,salary:795800};
  const pre=E.offers(world,c,p,buyer)[0];
  assert.ok(pre.preContract);
  assert.equal(pre.fee,0);
  assert.equal(pre.commission,0);
  assert.equal(E.annualSalary(c,p),795800);
  E.setContractDuration(c,c.players[p.id],156);
  c.week=6;
  const historic={club:buyer,from:p.club,fee:3780000,salary:795800,bonus:3200,commission:264600};
  const cash=c.cash, seller=E.clubBudget(c,E.clubFor(world,p.club));
  assert.equal(E.completeTransfer(world,c,p,historic),'');
  assert.equal(E.clubBudget(c,E.clubFor(world,p.club)),seller+historic.fee);
  assert.equal(c.cash,cash+historic.commission);
});
