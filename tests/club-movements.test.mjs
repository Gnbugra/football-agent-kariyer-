import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { academyPlayer } from '../public/clubs.mjs';
import { clubLineup, competitionState } from '../public/competitions.mjs';
import { advanceCareer } from '../public/agency.mjs';
import { awaitingRegistration, canReleaseRotationPlayer, clubBudget, clubFor, completeTransfer, newCareer, profile, restoreCareer, rosterIndex, turn } from '../public/engine.mjs';
import { processLoans } from '../public/loans.mjs';
import { closePlayerSeason } from '../public/player-lifecycle.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));
const seller = clubFor(world, 2186);
const buyer = clubFor(world, 2192);

test('long-term free veterans retire while recent free agents and represented players stay eligible', () => {
  const career = newCareer('Players2', 20);
  career.year = 2029;
  career.systems.activeLeagues = [];
  const players = [1, 2, 3].map(id => ({ id, name: String(id), age: 28, club: 0, ca: 65, pa: 65 }));
  for (const player of players) {
    career.players[player.id] = { ...profile(career, player), signed: player.id === 3,
      freeSince: turn(career) - (player.id === 2 ? 103 : 104) };
  }
  closePlayerSeason({ ...world, clubs: [], Players2: players }, career);
  assert.equal(profile(career, players[0]).retired, true);
  assert(!profile(career, players[1]).retired);
  assert(!profile(career, players[2]).retired);
});

test('a saved outgoing loan cannot take a squad below eleven registered players after a sale', () => {
  const career = newCareer('Players2', 20);
  const squad = rosterIndex(world, career).get(seller.id);
  const recruit = squad.find(player => player.ca < 80);
  const loanee = squad.find(player => player.id !== recruit.id && player.ca < 80);
  const keep = new Set([recruit, loanee, ...squad.filter(player => player !== recruit && player !== loanee).slice(0, 10)]);
  for (const player of squad) {
    if (!keep.has(player)) career.players[player.id] = { ...profile(career, player), club: 0 };
  }
  for (const player of rosterIndex(world, career).get(buyer.id).slice(25)) {
    career.players[player.id] = { ...profile(career, player), club: 0 };
  }
  career.players[loanee.id] = { ...profile(career, loanee), signed: true };
  career.systems.loanMarket = {
    [loanee.id]: { offers: {}, agreement: { from: seller.id, club: buyer.id, fee: 10000, weeks: 13, wageShare: 30 } },
  };
  const offer = { from: seller.id, club: buyer, fee: 10000, commission: 700, salary: 200000, bonus: 4000 };
  assert.equal(completeTransfer(world, career, recruit, offer), '');
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  const balances = [clubBudget(loaded, seller), clubBudget(loaded, buyer), loaded.cash];
  processLoans(world, loaded);
  assert.equal(profile(loaded, loanee).club, seller.id);
  assert.equal(profile(loaded, loanee).loan, undefined);
  assert.deepEqual([clubBudget(loaded, seller), clubBudget(loaded, buyer), loaded.cash], balances);
  assert.equal(loaded.systems.loanMarket[loanee.id].agreement, undefined);
});

test('academy graduates at a full club wait for a place before entering the lineup', () => {
  const career = newCareer('Players2', 20);
  career.holdings[seller.id] = 6000;
  assert.equal(academyPlayer(world, career, seller), '');
  const [graduate] = career.systems.youth;
  const roster = rosterIndex(world, career).get(seller.id);
  assert(awaitingRegistration(career, graduate));
  assert(!clubLineup(career, seller, roster).available.includes(graduate));
  for (const player of roster.filter(player => player.id !== graduate.id).slice(34)) {
    career.players[player.id] = { ...profile(career, player), club: 0 };
  }
  processLoans(world, career);
  assert(!awaitingRegistration(career, graduate));
  assert(clubLineup(career, seller, rosterIndex(world, career).get(seller.id)).available.includes(graduate));
});

test('invalid saved transfer amounts cannot debit the buyer or credit the seller', () => {
  const career = newCareer('Players2', 20);
  const recruit = rosterIndex(world, career).get(seller.id).find(player => player.ca < 80);
  const before = [clubBudget(career, seller), clubBudget(career, buyer), career.cash];
  const offer = { from: seller.id, club: buyer, fee: -10000, commission: 0, salary: 200000, bonus: 4000 };
  assert(completeTransfer(world, career, recruit, offer));
  assert.deepEqual([clubBudget(career, seller), clubBudget(career, buyer), career.cash], before);
  assert.equal(profile(career, recruit).club, seller.id);
});

test('one slot at the end of the window admits one transfer and keeps the returning loan waiting', () => {
  const career = newCareer('Players2', 20);
  career.week = 7;
  career.systems.activeLeagues = [];
  const rosters = rosterIndex(world, career);
  const incoming = rosters.get(seller.id).filter(player => player.ca < 80).slice(0, 3).sort((a, b) => a.id - b.id);
  const buyerRoster = rosters.get(buyer.id);
  for (let index = buyerRoster.length; index < 34; index++) {
    career.systems.youth.push({ ...buyerRoster[0], id: 1900000000 + index, club: buyer.id, nat: buyer.ulke });
  }
  assert.equal(rosterIndex(world, career).get(buyer.id).length, 34);
  for (const player of rosters.get(buyer.id).slice(34)) {
    career.players[player.id] = { ...profile(career, player), club: 0 };
  }
  for (const player of incoming.slice(0, 2)) {
    career.players[player.id] = { ...profile(career, player), signed: true };
    career.systems.pending[player.id] = { from: seller.id, club: buyer, fee: 10000, commission: 700, salary: 200000, bonus: 4000 };
  }
  const returning = incoming[2];
  career.players[returning.id] = { ...profile(career, returning), loan: { club: buyer.id, untilTurn: 8, wageShare: 30 } };
  const baseline = structuredClone(career);
  baseline.systems.pending = {};
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  advanceCareer(world, loaded);
  advanceCareer(world, baseline);
  assert.equal(loaded.week, 8);
  assert.equal(profile(loaded, incoming[0]).club, buyer.id);
  assert.equal(profile(loaded, incoming[1]).club, seller.id);
  assert.equal(profile(loaded, returning).club, buyer.id);
  assert(awaitingRegistration(loaded, returning));
  assert.equal(rosterIndex(world, loaded).get(buyer.id).filter(player => !awaitingRegistration(loaded, player)).length, 35);
  assert.equal(clubBudget(baseline, buyer) - clubBudget(loaded, buyer), 10700);
  assert.equal(clubBudget(loaded, seller) - clubBudget(baseline, seller), 10000);
  assert.equal(loaded.cash - baseline.cash, 700);
  assert.equal(Object.keys(loaded.systems.pending).length, 0);
});

test('reloading before a cup final, the season rollover and window close matches uninterrupted play', () => {
  const career = newCareer('Players2', 20);
  career.week = 50;
  career.systems.activeLeagues = [];
  competitionState(career).cups['domestic-ENG'] = {
    rounds: [{ week: 44, stage: 'Yarı final', matches: [] }],
    next: [seller.id, buyer.id],
  };
  const reload = value => restoreCareer(JSON.parse(JSON.stringify(value)));
  restoreCareer(career);
  let reloaded = reload(career);
  const year = career.year;
  while (career.year === year || career.week <= 8) {
    const summary = advanceCareer(world, career);
    reloaded = reload(reloaded);
    const persistedSummary = advanceCareer(world, reloaded);
    assert.deepEqual(JSON.parse(JSON.stringify(persistedSummary)), JSON.parse(JSON.stringify(summary)));
    assert.deepEqual(JSON.parse(JSON.stringify(reloaded)), JSON.parse(JSON.stringify(career)));
  }
  const competitions = competitionState(reloaded);
  assert.equal(competitions.cupHistory.filter(item => item.year === year).length, 1);
  assert.equal(competitions.champions.filter(item => item.year === year && item.type === 'domestic-ENG').length, 1);
});

test('automatic departures preserve position cover and window limits after reloading', () => {
  const career = newCareer('Players2', 20);
  const squad = [3, 7, 7, 5].flatMap((count, poz) => Array.from({ length: count }, (_, index) => ({
    id: 100 + poz * 10 + index, name: `Reserve ${poz}-${index}`, club: seller.id, age: 24,
    nat: buyer.ulke, poz, ca: 65, pa: 68, value: 100000,
  })));
  const fixture = { ...world, clubs: [seller, buyer], Players2: squad };
  const makeOffer = { from: seller.id, club: buyer, fee: 10000, commission: 700, salary: 200000, bonus: 4000 };
  const pick = position => squad.find(player => player.poz === position);
  const keeper = pick(0);
  career.systems.pending[squad[1].id] = { club: buyer };
  assert(!canReleaseRotationPlayer(career, seller, keeper, squad));
  delete career.systems.pending[squad[1].id];
  assert(canReleaseRotationPlayer(career, seller, keeper, squad));

  for (const position of [1, 2, 3]) {
    assert.equal(completeTransfer(fixture, career, pick(position), makeOffer, false, { automatic: true }), '');
  }
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  loaded.systems.transfers = [];
  const balances = [clubBudget(loaded, seller), clubBudget(loaded, buyer)];
  assert(completeTransfer(fixture, loaded, keeper, makeOffer, false, { automatic: true }));
  assert.deepEqual([clubBudget(loaded, seller), clubBudget(loaded, buyer)], balances);
  loaded.week = 26;
  assert.equal(completeTransfer(fixture, loaded, keeper, makeOffer, false, { automatic: true }), '');
  assert.equal(rosterIndex(fixture, loaded).get(seller.id).length, 18);
  assert(!canReleaseRotationPlayer(loaded, seller, squad[1], rosterIndex(fixture, loaded).get(seller.id)));
});

test('selling one right-back blocks an NPC loan of his only cover until a replacement is registered', () => {
  const career = newCareer('Players2', 20);
  career.week = 2;
  career.systems.activeLeagues = [];
  const squad = [3, 8, 7, 5].flatMap((count, poz) => Array.from({ length: count }, (_, index) => ({
    id: 100 + poz * 10 + index, name: `Reserve ${poz}-${index}`, club: seller.id, age: 20,
    nat: buyer.ulke, poz, poz_l_r: poz === 1 && index < 2 ? 3 : 0, ca: 72, pa: 78,
    value: 1000000, maas: 260000, sez_bit: 2028,
  })));
  const [first, second] = squad.filter(player => player.poz_l_r === 3);
  const replacement = { ...second, id: 501, name: 'New right-back', club: 0 };
  const fixture = { ...world, clubs: [seller, buyer], Players2: [...squad, replacement] };
  career.players[first.id] = { ...profile(career, first), withoutMinutes: 8 };
  const offer = { from: seller.id, club: buyer, fee: 10000, commission: 700, salary: 200000, bonus: 4000 };
  assert.equal(completeTransfer(fixture, career, first, offer, false, { automatic: true }), '');
  assert.deepEqual(career.systems.transfers[0].reason,
    { role: 'rb', vacancy: true, squadRole: 'İlk 11 adayı', withoutMinutes: 8 });

  for (const registrationPending of [2, undefined]) {
    career.systems.loanMarket = { [second.id]: { automatic: true, since: 2, offers: {} } };
    career.players[replacement.id] = { ...profile(career, replacement), club: seller.id, registrationPending };
    assert.equal(canReleaseRotationPlayer(career, seller, second, rosterIndex(fixture, career).get(seller.id)),
      registrationPending === undefined);
  }
  delete career.players[replacement.id];
  processLoans(fixture, career);
  assert.equal(profile(career, second).club, seller.id);
  const buyerRoster = rosterIndex(fixture, career).get(buyer.id);
  assert(clubLineup(career, buyer, buyerRoster).players.some(player => player.id === first.id));
});
