import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer, startProgram } from '../public/agency.mjs';
import { agencyRanking } from '../public/agency-ranking.mjs';
import { clubValue } from '../public/clubs.mjs';
import { annualSalary, clubBudget, clubFor, counterOffer, marketValue, negotiatedOffer, newCareer, offers, profile, restoreCareer, transfer } from '../public/engine.mjs';
import { applyInjury } from '../public/player-character.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('market value follows form and ability in fresh quotes, assets and reloaded careers', () => {
  const career = newCareer('Players2', 20);
  const player = world.Players2.find(item => item.name === 'Lionel Messi');
  const club = clubFor(world, player.club);
  const buyer = world.clubs.find(item => item.name === 'Arsenal');
  career.systems.clubRecords[buyer.id] = { cash: 150000000 };
  const state = career.players[player.id] = { ...profile(career, player), signed: true };
  const initial = marketValue(career, player);
  const salary = annualSalary(career, player);
  const initialClubValue = clubValue(career, club, [player]);
  const initialOffer = offers(world, career, player, buyer)[0];
  assert.equal(initial, player.value);

  assert.equal(startProgram(career, player, 'psychologist'), '');
  const afterProgram = marketValue(career, player);
  assert(afterProgram > initial);
  assert(offers(world, career, player, buyer)[0].fee > initialOffer.fee);
  assert.equal(clubValue(career, club, [player]) - initialClubValue, afterProgram - initial);
  assert.equal(agencyRanking(world, career).find(row => row.id === -1).portfolioValue, afterProgram);

  state.ability += 1;
  assert(marketValue(career, player) > afterProgram);
  state.ability -= 2;
  state.form = 50;
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert(marketValue(restored, player) < initial);
  assert.equal(marketValue(restored, player), marketValue(career, player));
  assert.equal(annualSalary(restored, player), salary);
  assert.equal(player.value, initial);
});

test('a major injury cancels a queued transfer at registration and later quotes reflect the injury', () => {
  const career = newCareer('Players2', 20);
  career.week = 25;
  career.systems.activeLeagues = [];
  const player = world.Players2.find(item => item.name === 'Lionel Messi');
  const buyer = world.clubs.find(item => item.name === 'Arsenal');
  const seller = clubFor(world, player.club);
  career.systems.clubRecords[buyer.id] = { cash: 150000000 };
  const state = career.players[player.id] = { ...profile(career, player), signed: true, trust: 125 };
  const price = marketValue(career, player);
  const [original] = offers(world, career, player, buyer);
  assert.equal(transfer(world, career, player, buyer.id), '');
  assert(career.systems.pending[player.id]);
  applyInjury(career, player, state, 8);
  assert(marketValue(career, player) < price);
  assert.equal(offers(world, career, player, buyer).length, 0);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  const control = structuredClone(loaded);
  delete control.systems.pending[player.id];
  advanceCareer(world, loaded);
  advanceCareer(world, control);
  assert.equal(loaded.systems.pending[player.id], undefined);
  assert.equal(profile(loaded, player).club, seller.id);
  assert.deepEqual([loaded.cash, clubBudget(loaded, buyer), clubBudget(loaded, seller)],
    [control.cash, clubBudget(control, buyer), clubBudget(control, seller)]);
  assert(loaded.logs.some(message => message.includes('sağlık kontrolünü geçemedi')));
  career.week = 31;
  const [returning] = offers(world, career, player, buyer);
  assert(returning.fee < original.fee);
});

test('all database prices start at their source value, including low-price players', () => {
  for (const dataset of ['Players24', 'Players25', 'Players2']) {
    const career = newCareer(dataset, 20);
    for (const player of world[dataset]) {
      assert.equal(marketValue(career, player), player.value, `${dataset}: ${player.name}`);
    }
  }
});

test('older players depreciate gradually, even at constant form and ability, and retired players have no market price', () => {
  const career = newCareer('Players2', 20);
  const veteran = world.Players2.find(item => item.name === 'Lionel Messi');
  const young = world.Players2.find(item => item.age === 18);
  const youngPrice = marketValue(career, young);
  const veteranPrice = marketValue(career, veteran);
  career.year++;
  const followingPrice = marketValue(career, veteran);
  assert(followingPrice < veteranPrice && followingPrice > veteranPrice * 0.8);
  assert.equal(marketValue(career, young), youngPrice);
  career.players[veteran.id] = { ...profile(career, veteran), retired: true };
  assert.equal(marketValue(career, veteran), 0);
});

test('expired contracts and listings lower the fee while free transfers carry no fee or commission', () => {
  const career = newCareer('Players2', 20);
  const player = world.Players2.find(item => item.name === 'Lionel Messi');
  const buyer = world.clubs.find(item => item.name === 'Arsenal');
  career.systems.clubRecords[buyer.id] = { cash: 150000000 };
  const state = career.players[player.id] = { ...profile(career, player), contract: career.year + 2 };
  const long = offers(world, career, player, buyer)[0].fee;
  state.contract = career.year;
  const short = offers(world, career, player, buyer)[0].fee;
  state.listed = true;
  const listed = offers(world, career, player, buyer)[0].fee;
  assert(long > short && short > listed);
  state.club = 0;
  const free = offers(world, career, player, buyer)[0];
  assert.equal(free.fee, 0);
  assert.equal(free.commission, 0);
  assert(free.salary > 0);
});

test('an unsigned counteroffer is refreshed after a sizeable valuation change across reload', () => {
  const career = newCareer('Players2', 20);
  const player = world.Players2.find(item => item.name === 'Lionel Messi');
  const buyer = world.clubs.find(item => item.name === 'Arsenal');
  career.systems.clubRecords[buyer.id] = { cash: 150000000, relation: 10 };
  const state = career.players[player.id] = { ...profile(career, player), signed: true, trust: 125 };
  assert.equal(counterOffer(world, career, player, buyer.id, 'fee'), '');
  const counter = negotiatedOffer(world, career, player, buyer.id);
  assert(counter.countered);
  state.form = 69;
  assert.equal(negotiatedOffer(world, career, player, buyer.id).fee, counter.fee);
  state.form = 40;
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  const refreshed = negotiatedOffer(world, loaded, player, buyer.id);
  assert(!refreshed.countered);
  assert(refreshed.fee < counter.fee);
});
