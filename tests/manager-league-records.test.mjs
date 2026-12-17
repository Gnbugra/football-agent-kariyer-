import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

// Use the browser's standalone GitHub Pages build, not a possibly older public/ tree.
const html = readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html', import.meta.url), 'utf8');
const { imports } = JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
registerHooks({resolve(specifier, context, next) {
  return imports[specifier] ? {url: imports[specifier], shortCircuit: true} : next(specifier, context);
}});
const fullWorld = JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
const world = { ...fullWorld, ligs: fullWorld.ligs.filter(row => row.id === 7) };
const inter = world.clubs.find(row => row.id === 3077);
const { applyLeagueModes, leagueSeason, matchGoals, newCareer, rosterIndex } = await import('football-agent/engine.mjs');
const { competitionState, simulateLeagues } = await import('football-agent/competitions.mjs');
const { ensureLeagueRosterCoverage } = await import('football-agent/roster-seeding.mjs');
const { detailedManagerRecord, managerFor, managerResult, migrateManagerLeagueRecords } = await import('football-agent/coaches.mjs');
const { coachCareer, coachesView } = await import('football-agent/career-views.mjs');
const counts = ({games, wins, draws, losses}) => [games,wins,draws,losses];
const fixture = () => {
  const c = newCareer('Players2', 44061);
  c.year = 2028;
  c.systems.activeLeagues = [];
  return c;
};
function legacyResults(c, weeks) {
  const rounds = {};
  for (let week = 1; week <= weeks; week++) {
    rounds[week] = Object.fromEntries(leagueSeason(world, 7, c.year, week, c, true).fixtures
      .map(({home,away}) => [home.id, [...matchGoals(home,away,c.year,week),null,null,away.id]]));
  }
  return rounds;
}

test('light matches agree with Serie A standings and reload never double counts', () => {
  let c = fixture();
  ensureLeagueRosterCoverage(world,c);
  for (let week = 1; week <= 17; week++) {
    c.week = week;
    simulateLeagues(world,c,rosterIndex(world,c));
  }
  c = JSON.parse(JSON.stringify(c));
  simulateLeagues(world,c,rosterIndex(world,c)); // same completed match cannot be counted twice
  c.week = 18;
  const table = leagueSeason(world, 7, 2028, c.week,c).standings;
  assert.equal(table.length,20);
  for (const row of table) assert.deepEqual(counts(managerFor(world,c,row.club)),[row.played,row.wins,row.draws,row.losses]);
  const manager = managerFor(world,c,inter);
  assert.deepEqual(counts(manager),[17,13,2,2]);
  assert.match(coachCareer(world,manager), /Kayıtlı lig kariyeri: 17 maç · 13 galibiyet · 2 beraberlik · 2 yenilgi/);
  assert.deepEqual(detailedManagerRecord(manager), {games:0,wins:0,draws:0});
  assert.equal(manager.recent,undefined);
});

test('legacy saved results reattach to original coach before handover and new coach from appointment', () => {
  const c = fixture();
  c.week = 18;
  c.systems.results = {7:legacyResults(c,17)};
  const original = managerFor(world,c,inter);
  original.club = null;
  Object.assign(original.jobs[0],{end:2028,endWeek:9});
  const replacement = { ...original, id:-30, club:inter.id, games:10, wins:6, draws:2, losses:2,
    jobs:[{club:inter.id,start:2028,week:9}] };
  c.systems.managers[-30] = replacement;
  c.systems.clubRecords[inter.id] = {manager:-30};
  assert.equal(migrateManagerLeagueRecords(world,c),true);
  assert.equal(original.games,8);
  assert.equal(replacement.games,19);
  assert.equal(replacement.jobs[0].league.games,9);
  assert.deepEqual(detailedManagerRecord(replacement),{games:10,wins:6,draws:2});
  const restored = JSON.parse(JSON.stringify(c));
  assert.equal(migrateManagerLeagueRecords(world,restored),false);
  assert.equal(managerFor(world,restored,inter).games,19);
});

test('legacy archived light scores are recovered without attributing ambiguous or detailed rows', () => {
  const c = fixture();
  const old = fixture();
  old.year = 2027;
  const previous = legacyResults(old,4);
  const row = week => Object.keys(previous[week]).find(home => +home === inter.id || previous[week][home][4] === inter.id);
  previous[3][row(3)] = previous[3][row(3)].slice(0,2); // already counted by detailed engine
  previous[4][row(4)][2] = 'abandoned';
  competitionState(c).leagueHistory = [{year:2027,lightResults:{7:previous}}];
  c.week=3;
  c.systems.results={7:legacyResults(c,3)}; // the current week is not a settled historical week
  const original = managerFor(world,c,inter);
  Object.assign(original.jobs[0],{end:2028,endWeek:2,reason:'Taraftar ve yönetim baskısı'});
  original.club=null;
  const next={...original,id:-31,club:inter.id,jobs:[{club:inter.id,start:2028,week:2}]};
  c.systems.managers[-31]=next;
  c.systems.clubRecords[inter.id]={manager:-31};
  migrateManagerLeagueRecords(world,c);
  assert.equal(original.games,3);
  assert.equal(next.games,0);
});

test('results stay with match-day manager and cross over into detailed mode without changing old results', () => {
  const c = fixture();
  ensureLeagueRosterCoverage(world,c);
  simulateLeagues(world,c,rosterIndex(world,c));
  const prev = managerFor(world,c,inter);
  const prevCounts=counts(prev);
  const newCoach = {...prev, id:-32, games:0,wins:0,draws:0,losses:0,lightLeague:undefined,
    jobs:[{club:inter.id,start:2029,week:1}]};
  prev.club=null;
  c.systems.managers[-32]=newCoach;
  c.systems.clubRecords[inter.id]={manager:-32};
  c.year++;
  c.systems.results={};
  competitionState(c).lightLeagues={};
  c.systems.leagueModesNext={7:true};
  applyLeagueModes(c);
  simulateLeagues(world,c,rosterIndex(world,c));
  assert.equal(newCoach.games,1);
  assert.equal(newCoach.lightLeague,undefined);
  assert.equal(detailedManagerRecord(newCoach).games,1);
  assert.deepEqual(counts(prev),prevCounts);
  simulateLeagues(world,c,rosterIndex(world,c));
  assert.equal(newCoach.games,1);
});

test('simplified matches do not fire coaches; detailed sacking credits outgoing boss', () => {
  const c = fixture();
  const coach = managerFor(world,c,inter);
  c.systems.clubRecords[inter.id] = { support:10 };
  for (let i=0;i<5;i++) managerResult(world,c,inter,0,1,{light:true});
  assert.equal(managerFor(world,c,inter).id,coach.id);
  assert.equal(coach.recent,undefined);
  for (let i=0;i<5;i++) managerResult(world,c,inter,0,1);
  assert.equal(coach.games,10);
  assert.notEqual(managerFor(world,c,inter).id,coach.id);
  assert.equal(managerFor(world,c,inter).games,0);
});

test('large coaching directories are paginated without dropping profiles', () => {
  const c = fixture();
  const original = managerFor(world,c,inter);
  for(let i=1;i<=55;i++) c.systems.managers[-i]={...original, id:-i, name:`Test-Coach-${i}`, games:1,wins:i};
  const first = coachesView(world,c,{},0);
  const second = coachesView(world,c,{},1);
  assert.match(first,/Sayfa 1 \/ 2/);
  assert.match(second,/Sayfa 2 \/ 2/);
  assert.equal((first.match(/Kayıtlı lig kariyeri/g)||[]).length,40);
  assert.equal((second.match(/Kayıtlı lig kariyeri/g)||[]).length,16);
});
