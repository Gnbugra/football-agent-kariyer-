import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clubLineup } from '../public/competitions.mjs';
import { newCareer, profile, restoreCareer } from '../public/engine.mjs';
import { applyInjury, developPlayer, playerAttributes, positionModifier, shortenInjury } from '../public/player-character.mjs';
import { nationalLineup } from '../public/tournaments.mjs';

const player = { id: 1, ca: 70, pa: 85, poz: 3, att: 70, def: 70, tec: 70, men: 70, phy: 70, spe: 70 };

test('equal training can produce different development and a save cannot reroll an attempt', () => {
  const career = newCareer('Players2', 20);
  const results = new Set();
  for (let id = 1; id <= 32; id++) {
    const athlete = { ...player, id, age: 18 };
    const state = career.players[id] = profile(career, athlete);
    const improved = developPlayer(career, athlete, state, 10);
    results.add(improved);
    const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
    assert.equal(developPlayer(loaded, athlete, loaded.players[id], 10), false);
    assert.equal(loaded.players[id].ability, state.ability);
  }
  assert.deepEqual(results, new Set([true, false]));
});

test('injury lowers physical attributes once and recovery restores the temporary loss', () => {
  const career = newCareer('Players2', 23);
  const state = career.players[player.id] = profile(career, player);
  applyInjury(career, player, state, 8);
  assert.equal(state.lastingInjuryLoss, 1);
  const snapshot = structuredClone(state);
  applyInjury(career, player, state, 12);
  assert.deepEqual(state, snapshot);
  const injured = playerAttributes(career, player);
  assert(injured.phy < injured.tec);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert.deepEqual(playerAttributes(loaded, player), injured);
  loaded.week = 9;
  assert(playerAttributes(loaded, player).spe > injured.spe);
  loaded.week = 13;
  assert.equal(playerAttributes(loaded, player).spe, player.spe - 1);
  assert.equal(playerAttributes(loaded, player).tec, player.tec);
});

test('successive injuries keep their own recovery and treatment limits across a reload', () => {
  let career = newCareer('Players2', 23);
  career.players[player.id] = { ...profile(career, player), trained: 9 };
  let state = career.players[player.id];
  applyInjury(career, player, state, 8);
  assert.equal(developPlayer(career, player, state, 20), false);
  assert.equal(state.trained, 9);
  assert.equal(shortenInjury(career, state, 3), 3);
  career = restoreCareer(JSON.parse(JSON.stringify(career)));
  state = career.players[player.id];
  assert.equal(shortenInjury(career, state, 3), 1);
  assert.equal(shortenInjury(career, state, 3), 0);
  career.week = 10;
  assert.equal(playerAttributes(career, player).spe, player.spe - 1);
  applyInjury(career, player, state, 8);
  const second = structuredClone(state);
  applyInjury(career, player, state, 8);
  assert.deepEqual(state, second);
  assert((state.lastingInjuryLoss ?? 0) <= 2);
  assert.equal(shortenInjury(career, state, 8), 4);
  career.week = 18;
  assert.equal(playerAttributes(career, player).spe, player.spe - state.lastingInjuryLoss);
});

test('equal general ability produces different lineup scores by position', () => {
  const career = newCareer('Players2', 20);
  const striker = { ...player, att: 90, def: 50 };
  const defender = { ...striker, poz: 1 };
  assert(positionModifier(career, striker) > positionModifier(career, defender));
  assert(positionModifier(career, striker) <= 4);
  const club = { id: 3, rep: 4 };
  assert(clubLineup(career, club, [striker]).ratings[player.id] > clubLineup(career, club, [player]).ratings[player.id]);
  assert(nationalLineup([striker], career, 11).ratings[player.id] > nationalLineup([player], career, 11).ratings[player.id]);
});

test('existing career development changes individual abilities without changing the source record', () => {
  const career = newCareer('Players2', 20);
  assert.equal(playerAttributes(career, { id: 2, ca: 67, poz: 2 }).tec, 67);
  career.players[player.id] = { ability: 76 };
  const attributes = playerAttributes(career, player);
  assert(attributes.att > attributes.def);
  assert(attributes.spe > player.spe);
  assert.equal(player.att, 70);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert.deepEqual(playerAttributes(loaded, player), attributes);
  loaded.players[player.id].ability = 64;
  assert(playerAttributes(loaded, player).att < player.att);
});
