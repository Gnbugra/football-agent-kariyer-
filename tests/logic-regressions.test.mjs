import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer, renewContract } from '../public/agency.mjs';
import { clubLineup, competitionState, simulateCups, simulateLeagues } from '../public/competitions.mjs';
import { clubBudget, clubFor, eligibleTransfer, leagueSeason, newCareer, profile, restoreCareer, rosterIndex, turn } from '../public/engine.mjs';
import { matchTimeline } from '../public/history.mjs';
import { prepareLiveMatch } from '../public/live-match.mjs';
import { processLoans } from '../public/loans.mjs';
import { leaguePlayoff } from '../public/tournaments.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('league fixtures apply the seven-player minimum in live and automatic play', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1];
  const { home, away } = leagueSeason(world, 1, career.year, career.week, career, true).fixtures[0];
  const rosters = rosterIndex(world, career);
  career.holdings[home.id] = 6000;
  for (const player of rosters.get(home.id).slice(6)) {
    career.players[player.id] = { ...profile(career, player), injuredUntil: turn(career) + 2 };
  }
  const single = structuredClone(career);
  assert.equal(prepareLiveMatch(world, single, 1, home.id), null);
  const singleResult = advanceCareer(world, single).archive.matches[1].find(match => match.home === home.id);
  assert.equal(singleResult.unplayed, 'walkover');
  assert.equal(singleResult.winnerId, away.id);
  assert.deepEqual([singleResult.homeGoals, singleResult.awayGoals], [0, 0]);
  assert.deepEqual(matchTimeline(singleResult), []);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(single)));
  const table = leagueSeason(world, 1, loaded.year, loaded.week, loaded).standings;
  assert.equal(table.find(row => row.club.id === away.id).points, 3);
  assert.equal(table.find(row => row.club.id === home.id).losses, 1);
  for (const player of rosters.get(away.id).slice(6)) {
    career.players[player.id] = { ...profile(career, player), injuredUntil: turn(career) + 2 };
  }
  const both = advanceCareer(world, career).archive.matches[1].find(match => match.home === home.id);
  assert.equal(both.unplayed, 'abandoned');
  assert.deepEqual([both.homePlayers, both.awayPlayers], [[], []]);
  const after = leagueSeason(world, 1, career.year, career.week, career).standings;
  assert(after.filter(row => [home.id, away.id].includes(row.club.id)).every(row => row.points === 0 && row.played === 0));
});

test('continental and domestic finals already underway survive a league being disabled', () => {
  const career = newCareer('Players2', 20);
  const state = competitionState(career);
  const teams = [2186, 2192];
  career.week = 50;
  career.systems.activeLeagues = [];
  state.cups['cup-8'] = { title: 'Champions League', rounds: [{ week: 44, stage: 'Yarı final', matches: [] }],
    groups: [], next: [...teams] };
  state.cups['domestic-ENG'] = { rounds: [{ week: 44, stage: 'Son 4', matches: [] }], next: [...teams] };
  simulateCups(world, career, rosterIndex(world, career));
  for (const key of ['cup-8', 'domestic-ENG']) {
    const cup = state.cups[key];
    assert.equal(cup.rounds.at(-1).stage, 'Final');
    assert(teams.some(id => clubFor(world, id).name === cup.winner));
    assert.equal(cup.complete, true);
  }
  assert.equal(state.cups['cup-9'], undefined);
});

test('youth titles and bonuses apply to eligible youth players, excluding senior teammates', () => {
  const career = newCareer('Players2', 20);
  const state = competitionState(career);
  career.week = 50;
  career.systems.activeLeagues = [1];
  const teams = [2186, 2192];
  const rosters = rosterIndex(world, career);
  state.cups['cup-231'] = { title: 'Europa Youth League', rounds: [], groups: [], next: teams };
  const clients = teams.map(id => {
    const senior = rosters.get(id).find(player => player.age >= 28);
    const youth = rosters.get(id).find(player => player.age <= 20);
    for (const player of [senior, youth]) {
      career.players[player.id] = { ...profile(career, player), signed: true, cupBonus: 360000 };
    }
    return { senior, youth };
  });
  const cash = career.cash;
  simulateCups(world, career, rosters);
  const [champion] = state.cups['cup-231'].next;
  const { senior, youth } = clients.find(entry => entry.youth.club === champion);
  assert.equal(profile(career, senior).trophies, undefined);
  assert.equal(profile(career, senior).earnings, undefined);
  assert.equal(profile(career, youth).trophies, 1);
  assert.equal(profile(career, youth).earnings, 25200);
  assert.equal(career.cash - cash, 25200);
});

test('continental matches use eligible players from previously empty squads', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1];
  career.week = 7;
  const rosters = rosterIndex(world, career);
  const empty = new Set(world.clubs.filter(club => !rosters.get(club.id)?.length).map(club => club.id));
  simulateCups(world, career, rosters);
  const round = competitionState(career).cups['cup-8'].rounds[0];
  const match = round.matches.find(game => empty.has(game.home) || empty.has(game.away));
  assert(match);
  assert.equal(match.unplayed, undefined);
  for (const [side, goals] of [match.aGoals, match.bGoals].entries()) {
    const roster = rosters.get(side === 0 ? match.home : match.away);
    assert.equal(match.players[side].length, 11);
    assert.equal(match.players[side].reduce((sum, player) => sum + player[2], 0), goals);
    assert(match.players[side].every(([id]) => roster.some(player => player.id === id)));
  }
});

test('a cup walkover or cancellation creates no simulated goals or statistics', () => {
  const career = newCareer('Players2', 20);
  const teams = [1, 2, 3, 4].map(id => ({ id, name: String(id) }));
  const lineup = team => ({ players: team.id === 1 ? Array.from({ length: 7 }, (_, id) => ({ id })) : [] });
  const simulated = () => assert.fail('Teams cannot simulate a match with fewer than seven players');
  const { winner, matches } = leaguePlayoff(career, 10, teams, lineup, simulated);
  assert.equal(winner, 1);
  assert.deepEqual(matches.map(match => match.unplayed), ['walkover', 'abandoned', 'bye']);
  assert(matches.every(match => match.aGoals === 0 && match.bGoals === 0 && !match.players && !match.shootout));
});

test('match and goal bonuses come out of the contract holder’s budget', () => {
  const base = newCareer('Players2', 20);
  base.systems.activeLeagues = [1];
  const manCity = clubFor(world, 2186);
  const arsenal = clubFor(world, 2192);
  const first = simulateLeagues(world, structuredClone(base), rosterIndex(world, base));
  const scorer = [...first.played.values()].find(row => row.goals);
  const player = world.Players2.find(item => item.id === scorer.id);
  const borrower = clubFor(world, player.club);
  const parent = borrower.id === manCity.id ? arsenal : manCity;
  base.players[player.id] = { ...profile(base, player), signed: true, trust: 125,
    loan: { club: parent.id, untilTurn: 26, wageShare: 55 } };
  const withBonus = structuredClone(base);
  Object.assign(withBonus.players[player.id], { matchBonus: 500000, goalBonus: 40000 });
  const result = advanceCareer(world, withBonus);
  advanceCareer(world, base);
  const game = result.archive.matches[1].flatMap(match => [...match.homePlayers, ...match.awayPlayers])
    .find(row => row.id === player.id);
  assert(game.goals > 0);
  const bonus = 500000 + 40000 * game.goals;
  const earned = Math.round(bonus * 0.07);
  assert.equal(clubBudget(base, parent) - clubBudget(withBonus, parent), bonus);
  assert.equal(clubBudget(base, borrower), clubBudget(withBonus, borrower));
  assert.equal(withBonus.cash - base.cash, earned);
  assert.equal(withBonus.players[player.id].earnings - (base.players[player.id].earnings ?? 0), earned);
});

test('a championship bonus is charged to the winning club once', () => {
  const career = newCareer('Players2', 20);
  career.week = 50;
  career.systems.activeLeagues = [1];
  const home = clubFor(world, 2186);
  const away = clubFor(world, 2192);
  const squad = rosterIndex(world, career);
  competitionState(career).cups['domestic-ENG'] = { rounds: [], next: [home.id, away.id] };
  for (const club of [home, away]) {
    const player = squad.get(club.id)[0];
    career.players[player.id] = { ...profile(career, player), signed: true, cupBonus: 360000 };
  }
  const base = structuredClone(career);
  for (const player of Object.values(base.players)) player.cupBonus = 0;
  simulateCups(world, base, rosterIndex(world, base));
  simulateCups(world, career, squad);
  const cup = competitionState(career).cups['domestic-ENG'];
  const champion = clubFor(world, cup.next[0]);
  const runner = champion.id === home.id ? away : home;
  const bonus = 360000;
  assert.equal(clubBudget(base, champion) - clubBudget(career, champion), bonus);
  assert.equal(clubBudget(base, runner), clubBudget(career, runner));
  assert.equal(career.cash - base.cash, Math.round(bonus * 0.07));
  const settledBalance = clubBudget(career, champion);
  simulateCups(world, career, squad);
  assert.equal(clubBudget(career, champion), settledBalance);
});

test('players returning from both loan types wait for squad and foreign-player places', () => {
  const career = newCareer('Players2', 20);
  career.week = 12;
  const parent = clubFor(world, 2186);
  const borrower = clubFor(world, 2192);
  const localWorld = { ...world, ligs: world.ligs.map(league => league.id === parent.lig ? { ...league, ysinir: 1 } : league) };
  const squad = rosterIndex(world, career).get(parent.id);
  for (const player of squad.slice(35)) career.players[player.id] = { ...profile(career, player), club: 0 };
  const returning = rosterIndex(world, career).get(borrower.id).filter(player => player.nat !== parent.ulke).slice(0, 2);
  for (const [index, player] of returning.entries()) {
    career.players[player.id] = { ...profile(career, player), ability: 99,
      loan: index ? { club: parent.id, until: career.year } : { club: parent.id, untilTurn: 12 } };
  }
  processLoans(localWorld, career);
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  const available = () => clubLineup(restored, parent, rosterIndex(world, restored).get(parent.id)).available;
  for (const player of returning) {
    const state = profile(restored, player);
    assert.equal(state.club, parent.id);
    assert.equal(state.loan, undefined);
    assert.equal(state.registrationPending, 12);
    assert(!available().some(item => item.id === player.id));
  }
  assert(!eligibleTransfer(localWorld, restored, returning[0], parent));
  for (const [index, player] of squad.slice(0, 35).entries()) {
    if (player.nat !== parent.ulke) {
      restored.players[player.id] = { ...profile(restored, player), club: index % 2 ? 0 : parent.id, nation: parent.ulke };
    }
  }
  processLoans(localWorld, restored);
  assert.equal(returning.filter(player => available().some(item => item.id === player.id)).length, 1);
  assert.equal(returning.filter(player => profile(restored, player).registrationPending != null).length, 1);
});

test('a wealthy low-reputation club cannot renew a star but his original club can', () => {
  const career = newCareer('Players2', 20);
  const player = world.Players2.find(item => item.name === 'Kylian Mbappé');
  const small = world.clubs.find(item => item.lig === 112 && item.rep <= 2);
  const original = clubFor(world, player.club);
  const state = career.players[player.id] = { ...profile(career, player), club: small.id,
    signed: true, trust: 145, contract: career.year, salary: 2000000 };
  for (const club of [small, original]) career.systems.clubRecords[club.id] = { cash: 250000000 };
  const oldTerms = { ...state };
  assert.match(renewContract(world, career, player), /itibarı/);
  assert.deepEqual(state, oldTerms);
  state.club = original.id;
  assert.equal(renewContract(world, career, player), '');
  assert.equal(state.contract, career.year + 3);
});
