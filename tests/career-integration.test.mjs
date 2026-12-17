import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer, companyAction, sponsorDeal, sponsorOffers, startProgram } from '../public/agency.mjs';
import { sellShares, shareQuote } from '../public/clubs.mjs';
import { companyOffering, executeCompanyOffering } from '../public/company-finance.mjs';
import { continentalSlots } from '../public/competition-finance.mjs';
import { competitionState } from '../public/competitions.mjs';
import { chance, leagueSeason, newCareer, profile, restoreCareer, rosterIndex } from '../public/engine.mjs';
import { scoutAction, scoutCandidates } from '../public/scouting.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));
const reload = career => restoreCareer(JSON.parse(JSON.stringify(career)));

test('a completed season connects promotion playoffs to the new fixtures and continental qualifiers', () => {
  let career = newCareer('Players2', 30);
  const upper = world.ligs.find(league => league.id === 13);
  const lower = world.ligs.find(league => league.ulke === upper.ulke && league.tip === 1 && league.seviye === 2);
  career.systems.activeLeagues = [upper.id, lower.id];
  for (let week = 1; week <= 52; week++) advanceCareer(world, career);
  career = reload(career);
  assert.equal(career.year, 2027);
  assert.equal(career.week, 1);
  const state = competitionState(career);
  const history = state.leagueHistory[0];
  const movement = history.movements.find(item => item.upper === upper.id && item.lower === lower.id);
  const playoff = history.playoffs[`${upper.name} · Yükselme play-off 1`];
  assert.equal(movement.up.length, 3);
  assert.equal(movement.down.length, 3);
  assert.equal(movement.up.at(-1), playoff.at(-1).winnerId);
  assert.equal(state.associationHistory[0].year, 2026);
  assert(state.cupHistory[0].cups['domestic-TUR'].winner);
  const season = leagueSeason(world, upper.id, career.year, career.week, career, true);
  const standingIds = new Set(season.standings.map(row => row.club.id));
  const fixtureIds = new Set(season.fixtures.flatMap(match => [match.home.id, match.away.id]));
  for (const id of movement.up) {
    assert(standingIds.has(id));
    assert(fixtureIds.has(id));
  }
  for (const id of movement.down) assert(!standingIds.has(id));
  assert.equal(standingIds.size, history.tables[upper.id].length);

  const firstCup = world.ligs.find(item => item.tip === 2 && item.kita === upper.kita && item.seviye === 1);
  const qualified = history.tables[upper.id].slice(0, continentalSlots(career, upper)[0]).map(row => row.id);
  for (let week = 1; week <= 13; week++) {
    advanceCareer(world, career);
    if (week === 7) {
      assert(competitionState(career).cups[`cup-${firstCup.id}`].qualifying);
      career = reload(career);
    }
  }
  const cup = competitionState(career).cups[`cup-${firstCup.id}`];
  assert.equal(cup.qualifying, undefined);
  assert(cup.rounds.length > 1);
  assert.equal(new Set(cup.rounds.map(round => round.week)).size, cup.rounds.length);
  for (const round of cup.rounds) {
    const participants = round.matches.flatMap(match => [match.home, match.away]).filter(Boolean);
    assert.equal(new Set(participants).size, participants.length, `duplicate qualifier in week ${round.week}`);
  }
  const entries = new Set([...cup.groups.flat(), ...cup.rounds.flatMap(round => round.matches.flatMap(match => [match.home, match.away]))]);
  for (const id of qualified) assert(entries.has(id), `missing qualifier ${id}`);
  const domesticEntries = [...entries].filter(id => standingIds.has(id));
  assert.deepEqual(domesticEntries.sort((a, b) => a - b), qualified.sort((a, b) => a - b));
  for (const id of movement.down) assert(!entries.has(id));
  advanceCareer(world, career);
  assert.equal(cup.rounds.at(-1).stage, 'Grup · 1');
  assert.equal(cup.rounds.at(-1).week, 14);
});

test('scouting, support, sponsorship, an IPO and a share sale reconcile in the same career', () => {
  let career = newCareer('Players2', 20);
  career.cash = 250000;
  career.systems.activeLeagues = [];
  const player = world.Players2.find(item => item.id === 70700);
  career.players[player.id] = { ...profile(career, player), signed: true, trust: 125, salary: 520000 };
  const club = world.clubs.find(item => item.lig === 13);
  career.holdings[club.id] = 1250;
  const scout = scoutCandidates(world, career)[0];
  const opening = career.cash;
  assert.equal(scoutAction(world, career, scout.id, 'hire'), '');
  assert.equal(startProgram(career, player, 'psychologist'), '');
  assert.equal(companyAction(career, 0, 'sports', 'create'), '');
  const company = career.systems.companies[0];
  const offer = companyOffering(company, 40);
  assert.equal(executeCompanyOffering(career, company.id, 40), '');
  const quote = shareQuote(career, club, rosterIndex(world, career).get(club.id));
  assert.equal(sellShares(career, club, quote), '');
  assert.equal(career.holdings[club.id], 250);
  const sponsor = sponsorOffers(world, career, player, 'player').find(item => !item.special);
  assert.equal(sponsorDeal(world, career, player, 'player', sponsor.index), '');
  assert.equal(career.cash, opening - scout.fee - 2600 - 85000 + offer.net + quote);
  career = reload(career);
  const weekOpening = career.cash;
  advanceCareer(world, career);
  const account = career.systems.accounts[0];
  const variation = chance(20 + company.id * 31 + 1) - 0.35;
  const companyIncome = Math.round(Math.round(450 * (0.65 + variation) / 100) * 100 * 0.6);
  const sponsorIncome = Math.round(sponsor.weekly * 0.1);
  assert.equal(account.companyIncome, companyIncome);
  assert.equal(account.staffExpense, scout.weekly);
  assert.equal(account.sponsorIncome, sponsorIncome);
  assert.equal(account.salaryIncome, 250);
  assert.equal(account.opening, weekOpening);
  assert.equal(account.closing, weekOpening + 250 + sponsorIncome + companyIncome - scout.weekly - 400);
  assert.equal(career.cash, account.closing);
});

