import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceCareer, injuryRisk } from '../public/agency.mjs';
import { clubLineup } from '../public/competitions.mjs';
import { completeTransfer, newCareer, offers, playerPotential, profile, restoreCareer, rosterIndex } from '../public/engine.mjs';
import { developPlayer } from '../public/player-character.mjs';

const league = { id: 1, name: 'Test', tip: 1, seviye: 1, ulke: 'TST', rep: 3 };
const makePlayer = (id, club, poz, ca) => ({
  id, club, poz, ca, age: 24, pa: ca, nat: 1, name: String(id), phy: 75, maas: 10000, value: 10000, sez_bit: 2030, karakter: '[14]',
});
function fixture() {
  const clubs = Array.from({ length: 14 }, (_, index) => ({ id: index + 1, name: String(index + 1), lig: 1, rep: 4, ulke: 1, butce: 10000000 }));
  const players = clubs.flatMap(club => [0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3]
    .map((poz, index) => makePlayer(club.id * 100 + index, club.id, poz, club.id === 3 && poz === 3 ? 76 : 55)));
  return { clubs, ligs: [league], nats: [], Players2: players, fifa_clubs: [], pla_names: [], sponsor: [] };
}

test('over half a season a young signing gets more football and develops in an open squad', () => {
  const world = fixture();
  const player = { ...makePlayer(9, 0, 3, 67), age: 18, pa: 96 };
  world.Players2.push(player);
  const start = newCareer('Players2', 20);
  start.systems.activeLeagues = [1];
  for (const item of world.Players2) start.players[item.id] = { ...profile(start, item), lastTransfer: 9999 };
  start.players[player.id] = { ...profile(start, player), signed: true, trust: 125 };
  delete start.players[player.id].lastTransfer;
  const roles = [2, 3].map(id => offers(world, start, player, world.clubs[id - 1])[0]?.squadRole);
  assert.equal(roles[0], 'İlk 11 adayı');
  assert.equal(roles[1], 'Rotasyon adayı');
  const outcomes = [2, 3].map(id => {
    const career = structuredClone(start);
    const [offer] = offers(world, career, player, world.clubs[id - 1]);
    assert.equal(completeTransfer(world, career, player, offer), '');
    for (let week = 0; week < 26; week++) advanceCareer(world, career);
    const state = profile(career, player);
    return { matches: career.systems.competitions.stats[player.id]?.appearances ?? 0, ability: state.ability, form: state.form, recent: state.recentForm };
  });
  assert(outcomes[0].matches > outcomes[1].matches);
  assert(outcomes[0].ability > outcomes[1].ability);
  assert(outcomes[0].ability - player.ca <= 3);
  for (const outcome of outcomes) {
    assert(outcome.recent.length > 0 && outcome.recent.length <= 6);
    assert.equal(outcome.form, Math.round(outcome.recent.reduce((sum, rating) => sum + rating, 0) * 10 / outcome.recent.length));
  }
  console.log('Half-season outcomes', outcomes);
});

test('high training loads respect age, season and potential limits after reload', () => {
  for (const [age, limit] of [[18, 5], [23, 4], [27, 2], [31, 1]]) {
    let career = newCareer('Players2', 20);
    const player = { ...makePlayer(9, 1, 3, 55), age, pa: 95 };
    career.players[player.id] = profile(career, player);
    for (let week = 1; week <= 52; week++) {
      career.week = week;
      if (week === 26) career = restoreCareer(JSON.parse(JSON.stringify(career)));
      developPlayer(career, player, career.players[player.id], 20);
    }
    assert(profile(career, player).ability <= player.ca + limit);
    const state = profile(career, player);
    state.ability = playerPotential(career, player);
    career.year++;
    career.week = 1;
    assert.equal(developPlayer(career, player, state, 20), false);
  }
});

test('returning from injury changes readiness and risk after saving and loading', () => {
  const world = fixture();
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [1];
  const player = world.Players2.find(player => player.club === 1 && player.poz === 3);
  career.players[player.id] = { ...profile(career, player), signed: true, trust: 125, injuredUntil: 5 };
  const rosters = rosterIndex(world, career);
  assert(!clubLineup(career, world.clubs[0], rosters.get(1)).available.includes(player));
  for (let i = 0; i < 4; i++) advanceCareer(world, career);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert.equal(loaded.week, 5);
  assert(profile(loaded, player).stamina <= 75);
  const returnRisk = injuryRisk(loaded, player);
  assert(clubLineup(loaded, world.clubs[0], rosterIndex(world, loaded).get(1)).available.includes(player));
  loaded.week = 7;
  assert(injuryRisk(loaded, player) < returnRisk);
});

test('NPC recruitment fills an empty goalkeeper position before adding another forward', () => {
  const world = fixture();
  world.Players2 = world.Players2.filter(player => player.club !== 2 || player.poz !== 0);
  const keeper = makePlayer(9, 0, 0, 66);
  const forward = makePlayer(10, 0, 3, 75);
  world.Players2.push(keeper, forward);
  const career = newCareer('Players2', 20);
  career.week = 2;
  career.systems.activeLeagues = [1];
  for (const player of [keeper, forward]) career.players[player.id] = { ...profile(career, player), freeSince: 1 };
  advanceCareer(world, career);
  const moves = [...career.systems.transfers].reverse();
  assert(moves.some(move => move.pid === keeper.id && move.to === 2));
  assert.equal(moves[0].pid, keeper.id);
});
