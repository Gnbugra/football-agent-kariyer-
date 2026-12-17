import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer } from '../public/agency.mjs';
import { competitionState, simulateLeagues } from '../public/competitions.mjs';
import { canFundClubCommitment, clubCashForecast, clubFor, divisionFor, leagueSeason, newCareer, prefersReliefLoan,
  repairClubDivisions, restoreCareer, rosterIndex, scheduleLeagueMode } from '../public/engine.mjs';
import { liveDecision, prepareLiveMatch, tickLiveMatch } from '../public/live-match.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('enabling MLS in week nine preserves first eight rounds, crowns a champion and enables details next season', () => {
  let career = newCareer('Players2', 20);
  for (let week = 1; week <= 8; week++) advanceCareer(world, career);
  const old = structuredClone(career.systems.results[39]);
  assert.equal(Object.keys(old).length, 8);
  assert.equal(divisionFor(career, clubFor(world, 3429)), 39);
  assert(Object.values(competitionState(career).lightMinutes).some(minutes => minutes > 0));
  const table = leagueSeason(world, 39, career.year, career.week, career).standings;
  scheduleLeagueMode(career, 39);
  career = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert(!career.systems.activeLeagues.includes(39));
  assert.deepEqual(leagueSeason(world, 39, career.year, career.week, career).standings, table);
  for (let week = 9; week <= 52; week++) {
    advanceCareer(world, career);
    if (week < 52) for (const [round, results] of Object.entries(old)) {
      assert.deepEqual(career.systems.results[39][round], results);
    }
  }
  assert(competitionState(career).champions.some(champion => champion.type === 'league-39'));
  assert(competitionState(career).leagueHistory[0].tables[39].every(row => row.played > 8));
  assert.deepEqual(Object.fromEntries(Object.keys(old).map(week => [week, competitionState(career).leagueHistory[0].lightResults[39][week]])), old);
  assert(career.systems.activeLeagues.includes(39));
  advanceCareer(world, career);
  assert(competitionState(career).lineups[39]?.length);
});

test('club data migration postpones changes to a season with untouched fixtures', () => {
  const career = newCareer();
  career.week = 9;
  career.systems.results[39] = { 1: { 3430: [1, 0] } };
  repairClubDivisions(world, career);
  assert.equal(divisionFor(career, clubFor(world, 3429)), 0);
  assert.deepEqual(career.systems.results[39][1][3430], [1, 0]);
  assert(world.Players2.every(player => !player.club || clubFor(world, player.club)));
});

test('a budget that lasts four weeks cannot fund a commitment with a 13-week deficit', () => {
  const career = newCareer();
  const club = clubFor(world, 2186);
  career.systems.clubRecords[club.id] = { cash: 100000, weeklyMedia: 5000, weeklyMembers: 1000 };
  const payroll = new Map([[club.id, 14000]]);
  assert.equal(clubCashForecast(career, club, payroll), -4000);
  assert(!canFundClubCommitment(career, club, payroll, 0, 1000));
  assert(canFundClubCommitment(career, club, payroll, 0, -2000));
  const young = { id: 177777, club: club.id, age: 20, ca: 65, maas: 260000, value: 1000000 };
  assert(prefersReliefLoan(career, club, young, payroll));
  career.systems.clubRecords[club.id].cash = -120000;
  assert(!prefersReliefLoan(career, club, young, payroll));
});

test('a player entering at 89 records one minute and replacing a keeper records the new position and club goal', () => {
  const career = newCareer('Players2', 20);
  const fixture = leagueSeason(world, 13, career.year, career.week, career, true).fixtures[0];
  career.holdings[fixture.home.id] = 5100;
  const session = prepareLiveMatch(world, career, 13, fixture.home.id);
  const team = session.homeTeam;
  const keeper = team.starters.find(player => team.roles[player.id] === 0);
  const substitute = team.bench.find(player => player.poz !== 0);
  session.minute = 89;
  assert.equal(liveDecision(session, 'substitution', keeper.id, substitute.id), '');
  const replacement = team.starters.find(player => team.roles[player.id] === 0);
  assert(replacement && replacement.id !== keeper.id);
  assert(session.events.some(event => event.type === 'Kaleci değişti' && event.id === replacement.id));
  team.goals++;
  session.events.push({ minute: 90, side: 'home', type: 'Gol', id: substitute.id, player: substitute.name });
  tickLiveMatch(session, 90);
  simulateLeagues(world, career, rosterIndex(world, career), session);
  const row = competitionState(career).lineups[13][0].homePlayers.find(player => player.id === substitute.id);
  assert.equal(row.minutes, 1);
  assert.equal(row.positions[0][1], 89);
  const tally = competitionState(career).leagueStats[13][substitute.id];
  assert.equal(tally.clubs[fixture.home.id].minutes, 1);
  assert(tally.clubs[fixture.home.id].goals >= 1);
});
