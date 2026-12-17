import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { changeNation } from '../public/agency.mjs';
import { clubLineup, competitionState, simulateCups, simulateLeagues } from '../public/competitions.mjs';
import { clubFor, completeTransfer, leagueSeason, newCareer, profile, registerWaitingPlayers, restoreCareer, rosterIndex } from '../public/engine.mjs';
import { repairThinRosters } from '../public/roster-seeding.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('thin squads can sign a free player only in a window and within budget and nationality limits', () => {
  const career = newCareer('Players2', 20);
  const club = { ...clubFor(world, 2186), rep: 4 };
  const foreign = { id: 920001, name: 'Foreign', poz: 0, ca: 60, pa: 60, age: 24, nat: -1, club: 0, value: 100000 };
  const local = { ...foreign, id: 920002, name: 'Local', nat: club.ulke };
  const existing = { ...foreign, id: 920003, club: club.id, poz: 3 };
  const localWorld = { ...world, clubs: [club], Players2: [foreign, local, existing],
    ligs: world.ligs.map(league => league.id === club.lig ? { ...league, ysinir: 1 } : league) };
  career.week = 9;
  repairThinRosters(localWorld, career, [club]);
  assert.equal(profile(career, local).club, 0);
  career.week = 26;
  career.systems.clubRecords[club.id] = { cash: 0 };
  repairThinRosters(localWorld, career, [club]);
  assert.equal(profile(career, local).club, 0);
  career.systems.clubRecords[club.id].cash = 10000000;
  repairThinRosters(localWorld, career, [club]);
  assert.equal(profile(career, local).club, club.id);
  assert.equal(profile(career, foreign).club, 0);
});

test('injuries and bans combine at kickoff and the walkover survives a save round trip', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1];
  const { home, away } = leagueSeason(world, 1, career.year, career.week, career, true).fixtures[0];
  const rosters = rosterIndex(world, career);
  for (const [index, player] of rosters.get(home.id).slice(6).entries()) {
    career.players[player.id] = { ...profile(career, player), [index % 2 ? 'injuredUntil' : 'suspendedUntil']: 4 };
  }
  assert.equal(clubLineup(career, home, rosters.get(home.id)).players.length, 6);
  const match = simulateLeagues(world, career, rosters);
  assert(!match.scheduledClubs.has(home.id));
  assert.deepEqual(career.systems.results[1][1][home.id], [0, 0, 'walkover', away.id]);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  const table = leagueSeason(world, 1, career.year, 2, loaded).standings;
  assert.equal(table.find(row => row.club.id === away.id).points, 3);
  assert.equal(table.find(row => row.club.id === home.id).losses, 1);
});

test('a same-week sale releases a single slot to the oldest registration after reload', () => {
  const career = newCareer('Players2', 20);
  const seller = clubFor(world, 2186);
  const buyer = clubFor(world, 2192);
  const roster = rosterIndex(world, career);
  const squad = roster.get(seller.id);
  assert(squad.length >= 37);
  for (const player of squad.slice(37)) career.players[player.id] = { ...profile(career, player), club: 0 };
  const [first, second] = squad.slice(35);
  career.players[first.id] = { ...profile(career, first), registrationPending: 2 };
  career.players[second.id] = { ...profile(career, second), registrationPending: 3 };
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  const outgoing = squad.slice(0, 35).find(player => player.ca < 80);
  assert.equal(completeTransfer(world, loaded, outgoing, { club: buyer, from: seller.id, fee: 10000,
    commission: 700, salary: 200000, bonus: 4000 }), '');
  assert.equal(profile(loaded, first).registrationPending, undefined);
  assert.equal(profile(loaded, second).registrationPending, 3);
});

test('a blocked foreign player keeps his position while a local player takes the available slot', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  const localWorld = { ...world, ligs: world.ligs.map(league => league.id === club.lig ? { ...league, ysinir: 1 } : league) };
  const squad = rosterIndex(world, career).get(club.id);
  const [foreign, local] = squad.slice(34, 36);
  for (const [index, player] of squad.entries()) {
    career.players[player.id] = { ...profile(career, player), nation: index === 0 || player === foreign ? -1 : club.ulke };
    if (index >= 36) career.players[player.id].club = 0;
  }
  career.players[foreign.id].registrationPending = 2;
  career.players[local.id].registrationPending = 3;
  registerWaitingPlayers(localWorld, career);
  assert.equal(profile(career, foreign).registrationPending, 2);
  assert.equal(profile(career, local).registrationPending, undefined);
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  restored.players[squad[0].id].club = 0;
  registerWaitingPlayers(localWorld, restored);
  assert.equal(profile(restored, foreign).registrationPending, undefined);
});

test('a registered youth player cannot change nationality into a full foreign quota', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  const foreignNation = world.nats.find(nation => nation.id > 0 && nation.id !== club.ulke).id;
  const youth = { id: 930001, name: 'Youth', age: 18, nat: club.ulke, club: club.id, ca: 60 };
  const other = { ...youth, id: 930002, nat: foreignNation };
  const localWorld = { ...world, Players2: [youth, other],
    ligs: world.ligs.map(league => league.id === club.lig ? { ...league, ysinir: 1 } : league) };
  career.players[youth.id] = { ...profile(career, youth), signed: true };
  assert.match(changeNation(localWorld, career, youth, foreignNation), /kontenjanı dolu/);
  assert.equal(profile(career, youth).nation, undefined);
  career.players[other.id] = { ...profile(career, other), club: 0 };
  assert.equal(changeNation(localWorld, career, youth, foreignNation), '');
});

test('injured and banned players cannot appear or earn match bonuses in either same-week competition', () => {
  const career = newCareer('Players2', 20);
  career.week = 10;
  career.systems.activeLeagues = [1];
  const { home, away } = leagueSeason(world, 1, career.year, career.week, career, true).fixtures[0];
  const other = world.clubs.filter(club => club.lig === 1 && club.id !== home.id && club.id !== away.id).slice(0, 2);
  const rosters = rosterIndex(world, career);
  const unavailable = rosters.get(home.id).slice(6);
  for (const [index, player] of unavailable.entries()) {
    career.players[player.id] = { ...profile(career, player), signed: true, matchBonus: 10000,
      [index % 2 ? 'injuredUntil' : 'suspendedUntil']: 13 };
  }
  competitionState(career).cups['domestic-ENG'] = { rounds: [], next: [home.id, away.id, ...other.map(club => club.id)] };
  const before = career.cash;
  const { played, scheduledClubs } = simulateLeagues(world, career, rosters);
  simulateCups(world, career, rosters, played, scheduledClubs);
  const competition = competitionState(career);
  const leagueMatch = competition.lineups[1].find(match => match.home === home.id);
  const cupMatch = competition.cups['domestic-ENG'].rounds[0].matches[0];
  assert.equal(leagueMatch.winnerId, away.id);
  assert.equal(cupMatch.winnerId, away.id);
  assert.equal(leagueMatch.unplayed, 'walkover');
  assert.equal(cupMatch.unplayed, 'walkover');
  assert(cupMatch.players === undefined && leagueMatch.homePlayers.length === 0);
  assert(unavailable.every(player => !played.has(player.id) && !competition.clubCupStats?.[player.id]));
  assert.equal(career.cash, before);
});
