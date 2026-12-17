import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer } from '../public/agency.mjs';
import { ageAt, clubFor, newCareer, playerPotential, profile, restoreCareer } from '../public/engine.mjs';

test('five seasons produce a spread of development across a 510-player sample', { skip: process.env.FOOTBALL_AGENT_GROWTH_SOAK !== '1' }, () => {
  const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));
  let career = newCareer('Players2', 20);
  const started = career.year;
  const active = new Set(career.systems.activeLeagues);
  const groupOf = age => age < 22 ? 'under22' : age < 28 ? '22to27' : '28plus';
  const sample = world.Players2.filter(player => active.has(clubFor(world, player.club)?.lig));
  const players = ['under22', '22to27', '28plus'].flatMap(group =>
    sample.filter(player => groupOf(player.age) === group).slice(0, 170));
  assert.equal(players.length, 510);
  while (career.year < started + 5) {
    const year = career.year;
    advanceCareer(world, career);
    if (career.year === year) continue;
    for (const player of players) {
      const state = profile(career, player);
      assert(state.ability <= playerPotential(career, player));
      if (state.development?.year !== year) continue;
      const age = ageAt(career, player) - 1;
      const cap = age < 21 ? 5 : age < 25 ? 4 : age < 30 ? 2 : 1;
      assert(state.development.gains <= cap);
    }
    career = restoreCareer(JSON.parse(JSON.stringify(career)));
  }
  const distribution = {};
  for (const player of players) {
    const group = groupOf(player.age);
    const row = distribution[group] ??= { improved: 0, same: 0, declined: 0, retired: 0 };
    const state = profile(career, player);
    row[state.retired ? 'retired' : state.ability > player.ca ? 'improved' : state.ability < player.ca ? 'declined' : 'same']++;
  }
  assert(distribution.under22.improved > 0 && distribution.under22.same > 0);
  assert(distribution.under22.improved > distribution['28plus'].improved);
  console.log(JSON.stringify(distribution));
});
