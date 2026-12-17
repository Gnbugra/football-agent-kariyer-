import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleExceptionalContracts, trackClubRecovery } from '../public/club-recovery.mjs';
import { payClubSettlements } from '../public/club-season.mjs';
import { chairAction, clubMatchIncome, weeklyClubPayroll } from '../public/clubs.mjs';
import { clubBudget, completeTransfer, newCareer, profile, restoreCareer, rosterIndex } from '../public/engine.mjs';
import { returnExpiredLoans } from '../public/loans.mjs';

const seller = { id: 1, name: 'Seller', rep: 5, lig: 1, ulke: 1 };
const buyer = { id: 2, name: 'Buyer', rep: 5, lig: 1, ulke: 1 };
const worldWith = Players2 => ({ clubs: [seller, buyer], ligs: [], Players2 });
const playerAt = (id, club, maas) => ({ id, club, name: `Player ${id}`, nat: 1, poz: 3, ca: 60, maas, sez_bit: 2030 });

test('a second individually affordable signing cannot consume the existing wage reserve', () => {
  const career = newCareer('Players2', 20);
  const players = Array.from({ length: 13 }, (_, index) => playerAt(index + 1, seller.id, 50000));
  const [first, second] = players;
  const world = worldWith([...players, playerAt(20, buyer.id, 1800000)]);
  career.systems.clubRecords[buyer.id] = { cash: 500000 };
  const offer = { club: buyer, from: seller.id, fee: 30000, commission: 0, salary: 50000, bonus: 0 };
  assert.equal(completeTransfer(world, career, first, offer), '');
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  const before = [clubBudget(loaded, buyer), clubBudget(loaded, seller), loaded.cash];
  assert.match(completeTransfer(world, loaded, second, offer), /maaş rezervi/);
  assert.deepEqual([clubBudget(loaded, buyer), clubBudget(loaded, seller), loaded.cash], before);
  assert.equal(profile(loaded, second).club, seller.id);
});

test('weekly loan shares add up exactly and the parent pays alone after the return date', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [];
  const player = playerAt(1, buyer.id, 5252);
  const world = worldWith([player]);
  career.players[1] = { ...profile(career, player), loan: { club: seller.id, wageShare: 50, untilTurn: 2 } };
  weeklyClubPayroll(world, career, rosterIndex(world, career));
  assert.equal(career.systems.clubRecords[seller.id].weeklyPayroll, 50);
  assert.equal(career.systems.clubRecords[buyer.id].weeklyPayroll, 51);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  loaded.week = 2;
  returnExpiredLoans(world, loaded);
  weeklyClubPayroll(world, loaded, rosterIndex(world, loaded));
  assert.equal(loaded.systems.clubRecords[seller.id].weeklyPayroll, 101);
  assert.equal(loaded.systems.clubRecords[buyer.id].weeklyPayroll, 0);
});

test('debt blocks investment, new staff and larger premiums while allowing cost reductions', () => {
  const career = newCareer('Players2', 20);
  const world = worldWith([playerAt(1, buyer.id, 50000)]);
  career.holdings[buyer.id] = 6000;
  const state = career.systems.clubRecords[buyer.id] = { cash: -20000, premium: 3000 };
  for (const [action, value] of [['training'], ['assistants'], ['premium', 5000]]) {
    assert(chairAction(world, career, buyer, action, value));
    assert.deepEqual(state, { cash: -20000, premium: 3000 });
  }
  assert.equal(chairAction(world, career, buyer, 'premium', 0), '');
  assert.equal(chairAction(world, career, buyer, 'formation', '4-4-2'), '');
  assert.equal(state.cash, -20000);
});

test('a persistent operating deficit triggers recovery and a compensated exit keeps its full liability', () => {
  let career = newCareer('Players2', 20);
  career.systems.activeLeagues = [];
  const players = [3, 8, 7, 5].flatMap((count, poz) => Array.from({ length: count }, (_, index) =>
    ({ ...playerAt(100 + poz * 10 + index, seller.id, poz === 3 && index === 0 ? 52000000 : 10000),
      age: 28, poz, sez_bit: 2027, poz_l_r: poz === 1 && index === 0 ? 3 : 0 })));
  const candidate = players.find(player => player.maas === 52000000);
  const world = worldWith(players);
  const state = career.systems.clubRecords[seller.id] = { cash: 1000000, weeklyPayroll: 1005000, weeklyMedia: 50000 };
  for (let week = 1; week <= 3; week++) trackClubRecovery(career, seller, state, 0);
  assert.equal(state.recovery.active, false);
  trackClubRecovery(career, seller, state, 0);
  assert.equal(state.recovery.active, true);
  career.week = 8;
  career.players[candidate.id] = { ...profile(career, candidate), listed: true, listingSource: 'club', clubListedAt: 4 };

  const squad = rosterIndex(world, career);
  // A queued exit in the same position must count against the departing player's cover.
  const forwards = players.filter(player => player.poz === 3 && player.id !== candidate.id);
  for (const forward of forwards.slice(0, 2)) career.systems.pending[forward.id] = { club: buyer };
  settleExceptionalContracts(world, career, squad);
  assert.equal(profile(career, candidate).club, seller.id);
  career.systems.pending = {};
  settleExceptionalContracts(world, career, squad);
  assert.equal(profile(career, candidate).club, 0);
  assert.equal(state.cash, -2000000);
  const report = career.systems.clubSeasonCurrent[seller.id].settlements[0];
  assert(report.weeklySaving > 0);
  assert.equal(state.contractSettlements[0].remaining + 3000000, report.compensation);
  settleExceptionalContracts(world, career, squad);
  assert.equal(career.systems.clubSeasonCurrent[seller.id].settlements.length, 1);

  career = restoreCareer(JSON.parse(JSON.stringify(career)));
  const paid = career.systems.clubRecords[seller.id];
  let total = 3000000;
  while (paid.contractSettlements.length) total += payClubSettlements(paid);
  assert.equal(total, report.compensation);
  assert.equal(paid.contractSettlementWeekly, 0);
});

test('the same home fixture earns the same gate in either league mode', () => {
  const league = { id: 1, ulke: 1, tip: 1, seviye: 1, rep: 3 };
  const world = { ...worldWith([playerAt(1, seller.id, 100000)]), ligs: [league] };
  const detailed = newCareer('Players2', 1);
  const light = newCareer('Players2', 1);
  detailed.systems.activeLeagues = [1];
  light.systems.activeLeagues = [];
  clubMatchIncome(detailed, seller, buyer, 0, 0);
  weeklyClubPayroll(world, detailed, rosterIndex(world, detailed), new Set());
  weeklyClubPayroll(world, light, rosterIndex(world, light), new Set([seller.id]));
  assert.equal(clubBudget(detailed, seller), clubBudget(light, seller));
});
