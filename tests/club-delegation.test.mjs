import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

// Run against the exact standalone Pages bundle (or decoded modules while developing).
const htmlPath = process.env.FOOTBALL_AGENT_HTML;
let world;
if (process.env.FOOTBALL_AGENT_SRC) {
  world = JSON.parse(readFileSync('world.json'));
  registerHooks({ resolve(s, c, next) {
    return s.startsWith('football-agent/')
      ? { url: new URL('../src/' + s, import.meta.url).href, shortCircuit: true } : next(s, c);
  } });
} else {
  const html = readFileSync(htmlPath ?? new URL('../index.html', import.meta.url), 'utf8');
  const { imports } = JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
  registerHooks({ resolve(s, c, next) { return imports[s] ? { url: imports[s], shortCircuit: true } : next(s, c); } });
  world = JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
}
const { clubBudget, leagueSeason, newCareer } = await import('football-agent/engine.mjs');
const { canDirectMatches, chairAction, clubState } = await import('football-agent/clubs.mjs');
const { coordinatorBlock, coordinatorWindow, delegateTransfer, recruitmentLimits } = await import('football-agent/agency.mjs');
const { prepareLiveMatch, tickLiveMatch } = await import('football-agent/live-match.mjs');
const { dressingRoom } = await import('football-agent/dressing-room.mjs');
const { clubManagement } = await import('football-agent/management.mjs');

function chair(club, opts={}) {
  const c = newCareer('Players2', 44061);
  c.week = 2;
  c.holdings[club.id] = 6000;
  c.systems.chairClub = club.id;
  c.systems.clubRecords[club.id] = {...opts};
  return c;
}

const inter = world.clubs.find(c => c.id === 3077);
test('tactical authority is opt-in even when the president has a legacy custom formation', () => {
  let c = chair(inter, { formation: '4-3-3', captain: world.Players2.find(p=>p.club===inter.id).id });
  let state = clubState(c, inter);
  assert.equal(canDirectMatches(c, inter), false);
  assert.match(chairAction(world,c,inter,'formation','4-4-2'), /önce saha/);
  assert.match(chairAction(world,c,inter,'captain',state.captain), /önce saha/);
  assert.equal(state.formation, '4-3-3');
  assert.match(clubManagement(world,c,inter,{}), /Eski kayıtlı kaptan\/diziliş korunuyor/);
  assert.doesNotMatch(clubManagement(world,c,inter,{}), /id="club-formation"/);
  assert.equal(chairAction(world,c,inter,'take-tactics'), '');
  assert.equal(chairAction(world,c,inter,'formation','4-4-2'), '');
  assert.equal(chairAction(world,c,inter,'captain',state.captain), '');
  c = JSON.parse(JSON.stringify(c));
  state = clubState(c, inter);
  assert.equal(canDirectMatches(c, inter), true);
  assert.match(clubManagement(world,c,inter,{}), /id="club-formation"/);
  assert.equal(chairAction(world,c,inter,'return-tactics'), '');
  assert.equal(canDirectMatches(c, inter), false);
  assert.equal(state.formation,undefined);
  assert.equal(state.captain,undefined);
  const roster = world.Players2.filter(p=>p.club===inter.id);
  assert.ok(dressingRoom(c, inter, roster).captain);
});

test('chair can only start a new interactive match when intervention is enabled', () => {
  const c = chair(inter);
  c.systems.activeLeagues = [7];
  c.week=1;
  const fixture = leagueSeason(world,7,c.year,1,c,true).fixtures.find(m=>m.home.id===inter.id||m.away.id===inter.id);
  assert.ok(fixture);
  assert.equal(prepareLiveMatch(world,c,7,fixture.home.id),null);
  assert.equal(chairAction(world,c,inter,'take-tactics'),'');
  const live = prepareLiveMatch(world,c,7,fixture.home.id);
  assert.ok(live);
  assert.equal(live[live.side],inter.id);
  tickLiveMatch(live,10);
  const checkpoint = JSON.parse(JSON.stringify(live));
  assert.equal(chairAction(world,c,inter,'return-tactics'),'');
  assert.equal(tickLiveMatch(checkpoint,90).minute,90); // checkpoint engine is not rewritten
  assert.equal(prepareLiveMatch(world,c,7,fixture.home.id),null);
});

test('unsuccessful coordinator search is recorded, retried next week, limited each window', () => {
  const c = chair(inter, { coordinator: 1, cash: 0 });
  for (let week=2; week<=6; week++){
    c.week=week;
    assert.match(delegateTransfer(world,c,inter), /uygun bir oyuncu bulamadı/);
    assert.match(delegateTransfer(world,c,inter), /bu hafta aday taradı/);
  }
  const state=clubState(c,inter);
  assert.equal(state.recruitmentAttempts,recruitmentLimits.attempts);
  assert.equal(state.recruitmentRun.attempts,recruitmentLimits.attempts);
  c.week=7;
  assert.match(delegateTransfer(world,c,inter),/arama sınırına/);
  c.week=9;
  assert.match(delegateTransfer(world,c,inter),/kayıt dönemi kapalı/);
  c.week=26;
  assert.equal(coordinatorWindow(c,state).attempts,0);
  assert.match(delegateTransfer(world,c,inter),/uygun bir oyuncu bulamadı/);
  assert.equal(state.recruitmentAttempts,recruitmentLimits.attempts+1);
});

test('published budget refusing lower or already committed spend does not mutate transfer state', () => {
  const club=world.clubs.find(c=>c.id===3076);
  const c=chair(club,{coordinator:1,cash:500000000});
  const state=clubState(c,club);
  const cash=clubBudget(c,club);
  assert.match(chairAction(world,c,club,'recruitment-budget','-5'),/Geçerli/);
  assert.equal(chairAction(world,c,club,'recruitment-budget','0'),'');
  assert.match(delegateTransfer(world,c,club),/bütçesi kapalı/);
  assert.equal(state.recruitmentAttempts,undefined);
  assert.equal(chairAction(world,c,club,'recruitment-budget','1'),'');
  assert.match(delegateTransfer(world,c,club),/uygun bir oyuncu bulamadı/);
  assert.equal(clubBudget(c,club),cash);
  assert.equal(c.systems.transfers.length,0);
  assert.equal(chairAction(world,c,club,'recruitment-budget',''),'');
  assert.equal(state.recruitmentBudget,undefined);
  state.recruitmentRun.deals=recruitmentLimits.deals;
  c.week++;
  assert.match(coordinatorBlock(c,state),/anlaşma sınırına/);
});
