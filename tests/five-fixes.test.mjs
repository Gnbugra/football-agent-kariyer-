import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer } from '../public/agency.mjs';
import { rivalPersonnel } from '../public/agency-personnel.mjs';
import { competitionState, finishSeason, simulateLeagues } from '../public/competitions.mjs';
import { chance, clubBudget, completeTransfer, leagueSeason, newCareer, offers, profile, restoreCareer, rosterIndex } from '../public/engine.mjs';
import { prepareLiveMatch, tickLiveMatch } from '../public/live-match.mjs';
import { refillSeasonRosters } from '../public/roster-seeding.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('live matches use player character when deciding whether to show a card', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1];
  const { home } = leagueSeason(world, 1, career.year, career.week, career, true).fixtures[0];
  career.holdings[home.id] = 6000;
  const session = prepareLiveMatch(world, career, 1, home.id);
  session.homeTeam.coachTraits = [];
  // Use the same card roll for both players. It sits between normal and aggressive risk.
  do {
    session.seed++;
  } while (chance(session.seed + 612.17) <= 0.024 || chance(session.seed + 612.17) >= 0.036);
  const player = session.homeTeam.starters[Math.floor(chance(session.seed + 613.17) * session.homeTeam.starters.length)];
  const cards = trait => {
    const match = structuredClone(session);
    match.traits[player.id] = [trait];
    tickLiveMatch(match, 1);
    return match.events.filter(event => event.id === player.id && event.type.endsWith('kart')).length;
  };
  assert.equal(cards(13), 1);
  assert.equal(cards(44), 0);
});

test('legacy incomplete detailed leagues do not award an undeserved title', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1, 2];
  for (const week of [37, 38]) {
    career.week = week;
    simulateLeagues(world, career, rosterIndex(world, career));
  }
  finishSeason(world, career);
  const competitions = competitionState(career);
  const history = competitions.leagueHistory[0];
  assert(history.tables[1].every(row => row.played === 2));
  assert(history.incompleteLeagues.includes(1));
  assert(!competitions.champions.some(row => row.type === 'league-1'));
  assert(!history.movements.some(movement => movement.upper === 1 || movement.lower === 1));
});

test('a live match stops when a team loses its seventh player and saves the walkover', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1];
  const { home, away } = leagueSeason(world, 1, career.year, career.week, career, true).fixtures[0];
  career.holdings[home.id] = 6000;
  for (const player of rosterIndex(world, career).get(home.id).slice(7)) {
    career.players[player.id] = { ...profile(career, player), injuredUntil: 4 };
  }
  const session = prepareLiveMatch(world, career, 1, home.id);
  assert(session);
  session.seed += 3;
  tickLiveMatch(session, 90);
  assert.equal(session.homeTeam.starters.length, 6);
  assert(session.minute < 90);
  assert.equal(session.stoppage.winnerId, away.id);
  const stopped = structuredClone(session);
  tickLiveMatch(session, 90);
  assert.deepEqual(session, stopped);
  const result = advanceCareer(world, career, session).archive.matches[1].find(match => match.home === home.id);
  assert.equal(result.stoppedAt, stopped.minute);
  assert.equal(result.winnerId, away.id);
  assert.equal(result.unplayed, 'walkover');
  assert.equal(result.timeline.at(-1).minute, stopped.minute);
  const table = leagueSeason(world, 1, career.year, career.week, career).standings;
  assert.equal(table.find(row => row.club.id === away.id).points, 3);
});

test('a rich low-reputation club cannot submit or execute a star transfer', () => {
  const career = newCareer('Players2', 20);
  const player = world.Players2.find(item => item.name === 'Kylian Mbappé');
  const club = world.clubs.find(item => item.lig === 112 && item.rep === 1);
  career.systems.clubRecords[club.id] = { cash: 250000000, relation: 100 };
  assert.equal(offers(world, career, player, club).length, 0);
  const cash = clubBudget(career, club);
  assert.match(completeTransfer(world, career, player, { club, fee: 180200000, commission: 13000000, salary: 12000000, bonus: 240000 }), /itibarı/);
  assert.equal(profile(career, player).club, player.club);
  assert.equal(clubBudget(career, club), cash);
});

test('annual roster filling signs a suitable free player before generating youth', () => {
  const career = newCareer('Players2', 20);
  career.year++;
  career.systems.activeLeagues = [1];
  const club = world.clubs.find(item => item.id === 2186);
  const keeper = { id: 910001, name: 'Available goalkeeper', poz: 0, ca: 80, pa: 80, age: 24, nat: club.ulke, club: 0, value: 100000 };
  const smallWorld = { ...world, clubs: [club], Players2: [keeper] };
  refillSeasonRosters(smallWorld, career);
  assert.equal(profile(career, keeper).club, club.id);
  assert.equal(career.systems.youth.filter(player => player.club === club.id && player.poz === 0).length, 1);
  assert.equal(rosterIndex(smallWorld, career).get(club.id).length, 18);
});

test('rival agency presidents are replaced at retirement across long and reloaded careers', () => {
  const career = newCareer('Players2', 20);
  const before = rivalPersonnel(world, career).map(team => team.president);
  const retirementYear = Math.min(...before.map(person => person.born + 70));
  career.year = retirementYear - 1;
  assert.deepEqual(rivalPersonnel(world, career).map(team => team.president), before);
  career.year++;
  const next = rivalPersonnel(world, career);
  for (const [index, person] of before.entries()) {
    if (person.born + 70 === retirementYear) assert.notEqual(next[index].president.id, person.id);
    else assert.deepEqual(next[index].president, person);
  }
  career.year = 2076;
  const later = rivalPersonnel(world, career);
  assert(later.every(team => career.year - team.president.born < 70));
  assert.equal(new Set(later.flatMap(team => [team.president.name, ...team.employees.map(person => person.name)])).size, 280);
  assert.deepEqual(later, rivalPersonnel(world, restoreCareer(JSON.parse(JSON.stringify(career)))));
});
