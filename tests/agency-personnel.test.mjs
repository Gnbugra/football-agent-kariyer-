import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer } from '../public/agency.mjs';
import { officeCandidates, officePersonnel, rivalPersonnel, staffAction, staffRoles } from '../public/agency-personnel.mjs';
import { agencyBoard, agencyRanking } from '../public/agency-ranking.mjs';
import { newCareer, restoreCareer } from '../public/engine.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('all rival agencies have searchable presidents and staff from the APK name pool', () => {
  const career = newCareer('Players2', 20);
  const rows = agencyRanking(world, career);
  const rivals = rows.filter(row => row.id >= 0);
  assert.equal(rivals.length, 70);
  const people = rivals.flatMap(row => [row.president, ...row.employees]);
  assert.equal(people.length, 280);
  assert.equal(new Set(people.map(person => person.name)).size, 280);
  assert.equal(new Set(people.map(person => person.id)).size, 280);
  const sources = new Map(world.pla_names.map(person => [person.id, person.name.trim()]));
  for (const person of people) assert.equal(person.name, sources.get(person.sourceId));
  const { president } = rivals.find(row => row.id === 0);
  const result = agencyBoard(rows, president.name);
  assert(result.includes('NextStep Sports Network'));
  assert(!result.includes('Just Sports'));
  assert.deepEqual(rivalPersonnel(world, restoreCareer(JSON.parse(JSON.stringify(career)))), rivalPersonnel(world, career));
});

test('named hires keep existing finance and sponsor behaviour through old and new saves', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [];
  career.systems.staff.accountant = 2;
  const previous = career.cash;
  const migrated = officePersonnel(world, career);
  assert.equal(migrated.filter(person => person.role === 'accountant').length, 2);
  assert.equal(career.cash, previous);

  const firstPool = officeCandidates(world, career);
  const candidate = firstPool.find(person => person.role === 'negotiator');
  assert.equal(firstPool.length, 9);
  assert.equal(staffAction(world, career, candidate.role, true, candidate.id), '');
  assert.equal(career.cash, previous - staffRoles.negotiator[1]);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert.deepEqual(officePersonnel(world, loaded).find(person => person.id === candidate.id), candidate);
  assert.equal(staffAction(world, loaded, candidate.role, true, candidate.id), 'Bu aday artık uygun değil.');

  advanceCareer(world, loaded);
  assert.equal(loaded.systems.accounts[0].staffExpense, 2 * staffRoles.accountant[2] + staffRoles.negotiator[2]);
  loaded.systems.autoPlayerSponsors = true;
  assert.equal(staffAction(world, loaded, candidate.role, false, candidate.id), '');
  assert.equal(loaded.systems.staff.negotiator, 0);
  assert.equal(loaded.systems.autoPlayerSponsors, false);
  assert(!officeCandidates(world, loaded).some(person => person.id === candidate.id));
  loaded.week = 5;
  assert(officeCandidates(world, loaded).every(person => !firstPool.some(prior => prior.id === person.id)));
});
