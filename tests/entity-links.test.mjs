import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clubLink, entityText, playerLink } from '../public/entity-links.mjs';
import { newCareer } from '../public/engine.mjs';
import { paperView } from '../public/extra-views.mjs';
import { awardsView, cupsView } from '../public/management.mjs';

const world = {
  clubs: [{ id: 11, name: 'Sahil FK' }, { id: 12, name: 'Sahil' }],
  Players2: [{ id: 21, name: 'Deniz Kaya' }, { id: 22, name: 'Emre Demir' }, { id: 23, name: 'Emre Demir' }],
  ligs: [{ id: 9, tip: 3 }],
  nats: [{ id: 11, name: 'Türkiye' }],
};

test('structured links retain identity and legacy prose only links unique names', () => {
  const career = newCareer();
  const prose = entityText(world, career, 'Deniz Kaya → Sahil FK · Emre Demir · Sahilde <b>');
  assert(prose.includes(playerLink(world.Players2[0])));
  assert(prose.includes(clubLink(world.clubs[0])));
  assert(!prose.includes('data-id="12"'));
  assert(!prose.includes('data-id="22"') && !prose.includes('data-id="23"'));
  assert(prose.includes('&lt;b&gt;'));
  assert(playerLink({ id: 22, name: 'Emre Demir' }).includes('data-id="22"'));
});

test('cups, awards and stored newspaper names link to the correct kind and ID', () => {
  const career = newCareer();
  career.systems.competitions = {
    cups: { 'cup-9': { rounds: [{ week: 7, matches: [{ home: 11, a: 'Türkiye', players: [[[21, 70, 0, 0, 0, 0]], []] }] }] } },
    champions: [],
    pastStats: [{ year: 2026, awards: { player: world.Players2[1], eleven: [] } }],
  };
  const cups = cupsView(career, career.year, world);
  assert.match(cups, /data-action="nation" data-id="11">Türkiye/);
  assert.match(cups, /data-action="player" data-id="21">Deniz Kaya/);
  assert.match(awardsView(career), /data-action="player" data-id="22">Emre Demir/);
  career.systems.extras = { papers: [{ year: 2026, week: 6, headlines: ['Sahil FK 1–0 Sahil'], champions: [],
    movements: [], transfers: [{ name: 'Emre Demir', playerId: 23, club: 'Sahil', clubId: 12, fee: 100 }] }] };
  const paper = paperView(world, career);
  assert.match(paper, /data-action="club" data-id="11">Sahil FK/);
  assert.match(paper, /data-action="player" data-id="23">Emre Demir/);
});
