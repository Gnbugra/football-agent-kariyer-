import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer } from '../public/agency.mjs';
import { awaitingRegistration, careerPlayers, newCareer, profile, restoreCareer, rosterIndex } from '../public/engine.mjs';

test('ten seasons keep career records and finances consistent', { skip: process.env.FOOTBALL_AGENT_SOAK !== '1' }, () => {
  const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));
  let career = newCareer('Players2', 20);
  const started = career.year;
  while (career.year < started + 10) {
    const year = career.year;
    const youth = career.systems.youth.length;
    advanceCareer(world, career);
    assert(Number.isFinite(career.cash));
    assert(Object.values(career.systems.clubRecords).every(club => club.cash == null || Number.isFinite(club.cash)));
    if (year === career.year) continue;
    const players = careerPlayers(world, career);
    assert.equal(new Set(players.map(player => player.id)).size, players.length);
    const rosters = [...rosterIndex(world, career).values()];
    const registered = rosters.map(roster => roster.filter(player => !awaitingRegistration(career, player)).length);
    const free = players.filter(player => {
      const state = profile(career, player);
      return !state.retired && !state.club;
    }).length;
    const records = career.systems.competitions.leagueHistory;
    assert.equal(records[0].year, year);
    assert.equal(new Set(records.map(record => record.year)).size, records.length);
    console.log(JSON.stringify({ year: career.year, free, newPlayers: career.systems.youth.length - youth,
      underEleven: registered.filter(size => size < 11).length, over35: registered.filter(size => size > 35).length,
      inDebt: Object.values(career.systems.clubRecords).filter(club => club.cash < 0).length,
      activePlayers: players.filter(player => !profile(career, player).retired).length }));
    career = restoreCareer(JSON.parse(JSON.stringify(career)));
  }
});
