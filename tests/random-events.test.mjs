import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer, decideEvent, eventEffects, startProgram } from '../public/agency.mjs';
import { chance, newCareer, profile, restoreCareer } from '../public/engine.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('a weekly event prompts once and respects the limit of five outstanding decisions', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [];
  for (let week = 1; week <= 3; week++) advanceCareer(world, career);
  assert.equal(career.systems.eventPrompt, 3);
  assert.equal(career.systems.events.length, 1);
  career.systems.events = [3, 6, 9, 12, 15].map(id => ({ id, kind: 13 }));
  career.week = 18;
  advanceCareer(world, career);
  assert.equal(career.systems.events.length, 5);
  assert(!career.systems.events.some(event => event.id === 18));
});

test('tax options preserve their quote, apply both outcomes once, and block an unaffordable fine', () => {
  const seed = Array.from({ length: 100 }, (_, id) => id).find(id => chance(id + 842) < 0.08);
  const career = newCareer('Players2', seed);
  career.systems.activeLeagues = [];
  career.cash = 21200000;
  career.week = 3;
  advanceCareer(world, career);
  const event = career.systems.events[0];
  assert.equal(event.kind, 0);
  assert.equal(event.taxFine, 1000000);
  const loaded = () => restoreCareer(structuredClone(career));
  for (const [accept, cash, respect] of [[true, 1300000, -1], [false, -1000000, 1]]) {
    const copy = loaded();
    assert.deepEqual(eventEffects(copy, event, accept), { cash, respect, trust: 0 });
    assert.equal(decideEvent(world, copy, event.id, accept), '');
    assert.equal(copy.cash, career.cash + cash);
    assert.equal(copy.respect, career.respect + respect);
    assert.equal(copy.systems.eventPrompt, undefined);
    assert(decideEvent(world, copy, event.id, accept));
    assert.equal(copy.cash, career.cash + cash);
  }
  const broke = loaded();
  broke.cash = 1;
  assert(decideEvent(world, broke, event.id, false));
  assert.equal(broke.systems.events[0].decided, undefined);
  assert.equal(broke.cash, 1);
});

test('a struggling client gets a stable salary-based quote and each choice applies only its advertised outcome', () => {
  const seed = Array.from({ length: 100 }, (_, id) => id).find(id => chance(id + 974) < 0.25 && chance(id + 842) >= 0.08);
  const player = world.Players2.find(item => item.id === 70700);
  const career = newCareer('Players2', seed);
  career.systems.activeLeagues = [];
  career.cash = 100000;
  career.week = 3;
  career.players[player.id] = { ...profile(career, player), signed: true, trust: 140, ability: 47, form: 45, salary: 1515000 };
  advanceCareer(world, career);
  const event = career.systems.events[0];
  assert.equal(event.kind, 6);
  assert.equal(event.player, player.id);
  assert.equal(event.psychologistFee, 46300);
  const accept = restoreCareer(structuredClone(career));
  const baseline = career.players[player.id];
  accept.players[player.id].salary *= 2;
  assert.equal(eventEffects(accept, event, true).cash, -46300);
  assert.equal(decideEvent(world, accept, event.id, true), '');
  assert.equal(accept.cash, career.cash - 46300);
  assert.equal(accept.players[player.id].trust, baseline.trust + 10);
  assert.equal(accept.players[player.id].ability, baseline.ability);
  assert(accept.players[player.id].programs.psychologist > 4);
  assert(decideEvent(world, accept, event.id, true));

  const reject = restoreCareer(structuredClone(career));
  assert.equal(decideEvent(world, reject, event.id, false), '');
  assert.equal(reject.players[player.id].ability, baseline.ability - 1);
  assert.equal(reject.cash, career.cash);
  reject.week = 6;
  advanceCareer(world, reject);
  assert.notEqual(reject.systems.events[0].player, player.id);

  const manual = restoreCareer(structuredClone(career));
  assert.equal(startProgram(manual, player, 'psychologist'), '');
  assert.equal(manual.systems.events[0].decided, 'Destek sağlandı');
  assert(decideEvent(world, manual, event.id, true));

  const released = restoreCareer(structuredClone(career));
  released.players[player.id].signed = false;
  assert(decideEvent(world, released, event.id, true));
  assert.equal(released.cash, career.cash);
  advanceCareer(world, released);
  assert.equal(released.systems.events[0].decided, 'Temsil sona erdi');
});

test('reputation losses are proportional, optional, and applied once after reloading', () => {
  const player = world.Players2.find(item => item.id === 70700);
  for (const [kind, penalty] of [[14, 3], [15, 4], [21, 1], [22, 1]]) {
    for (const [accept, respect] of [[true, 10], [true, 1], [false, 10]]) {
      const career = newCareer('Players2', 20);
      career.respect = respect;
      career.players[player.id] = { ...profile(career, player), signed: true };
      const event = { id: 3, kind, player: kind === 15 ? undefined : player.id };
      career.systems.events.push(event);
      const loaded = restoreCareer(structuredClone(career));
      const change = accept ? -Math.min(respect, penalty) : 0;
      assert.equal(eventEffects(loaded, event, accept).respect, change);
      assert.equal(decideEvent(world, loaded, event.id, accept), '');
      assert.equal(loaded.respect, respect + change);
      assert(decideEvent(world, loaded, event.id, accept));
      assert.equal(loaded.respect, respect + change);
    }
  }
});

test('risky offers do not repeat while unanswered or for twelve weeks after appearing', () => {
  const makeCareer = (id, previous) => {
    const seed = Array.from({ length: 100 }, (_, seed) => seed).find(seed => chance(id + seed) > 2 / 3);
    const career = newCareer('Players2', seed);
    career.systems.activeLeagues = [];
    career.week = id;
    if (previous) career.systems.events.push(previous);
    advanceCareer(world, career);
    assert.equal(career.systems.events[0].id, id);
    assert.equal(career.respect, 10);
    return career.systems.events[0].kind;
  };
  assert.equal(makeCareer(3), 15);
  assert.notEqual(makeCareer(6, { id: 3, kind: 15, decided: 'Reddedildi' }), 15);
  assert.notEqual(makeCareer(18, { id: 3, kind: 15 }), 15);
  assert.equal(makeCareer(15, { id: 3, kind: 15, decided: 'Reddedildi' }), 15);
});
