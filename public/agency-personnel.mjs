import { rivalAgencies } from './agency-catalog.mjs';
import { chance, datasets, record, turn } from './engine.mjs';

export const staffRoles = {
  accountant: ['Muhasebeci', 5500, 190],
  negotiator: ['Sözleşme uzmanı', 9000, 340],
  assistant: ['Oyuncu temsilcisi', 5400, 210],
};

const roles = Object.keys(staffRoles);
const nameIndexes = new WeakMap();
const rivalTeams = new WeakMap();

function nameIndex(world) {
  if (!nameIndexes.has(world)) {
    const nations = new Map(world.nats.map(nation => [nation.id, nation.kisa]));
    const byCountry = new Map();
    const all = [];
    for (const [index, entry] of (world.pla_names ?? []).entries()) {
      const name = entry.name?.trim();
      const country = nations.get(entry.nat);
      if (!name || !country) continue;
      const person = { name, country, sourceId: entry.id ?? index + 1 };
      if (!byCountry.has(country)) byCountry.set(country, []);
      byCountry.get(country).push(person);
      all.push(person);
    }
    nameIndexes.set(world, { byCountry, all });
  }
  return nameIndexes.get(world);
}

function personFor(world, career, id, role, country, used, since) {
  const { byCountry, all } = nameIndex(world);
  const seed = career.systems.seed + id * 37.071;
  const local = byCountry.get(country);
  let identity;
  for (const pool of local ? [local, all] : [all]) {
    const start = Math.floor(chance(seed + 19) * pool.length);
    for (let offset = 0; offset < pool.length; offset++) {
      const person = pool[(start + offset) % pool.length];
      if (used.has(person.name)) continue;
      identity = person;
      break;
    }
    if (identity) break;
  }
  const name = identity?.name ?? `Personel ${id}`;
  used.add(name);
  return {
    id, ...identity, name, role, country: identity?.country ?? country, since,
    born: since - 27 - Math.floor(chance(seed + 31) * 28) - (role === 'president' ? 8 : 0),
    quality: 42 + Math.floor(chance(seed + 43) * 47),
  };
}

export function rivalPersonnel(world, career) {
  const cached = rivalTeams.get(world);
  const key = `${career.dataset}:${career.systems.seed}:${career.year}`;
  if (cached?.key === key) return cached.teams;
  const used = new Set();
  const since = datasets[career.dataset];
  const teams = rivalAgencies.map(agency => ['president', ...roles].map((role, index) => {
    const id = agency.id * 10 + 1 + index;
    const person = personFor(world, career, id, role, agency.country, used, since);
    return { id, role, country: agency.country, person, generation: 0 };
  }));
  const positions = teams.flat();
  const retirement = entry => entry.person.born + (entry.role === 'president' ? 70 : 67);
  while (true) {
    const vacancy = positions.filter(entry => retirement(entry) <= career.year)
      .sort((a, b) => retirement(a) - retirement(b) || a.id - b.id)[0];
    if (!vacancy) break;
    const year = retirement(vacancy);
    const id = 100000000 + ++vacancy.generation * 1000 + vacancy.id;
    vacancy.person = personFor(world, career, id, vacancy.role, vacancy.country, used, year);
  }
  const current = teams.map(([president, ...employees]) =>
    ({ president: president.person, employees: employees.map(entry => entry.person) }));
  rivalTeams.set(world, { key, teams: current });
  return current;
}

export function officePersonnel(world, career) {
  if (career.systems.officePersonnel) return career.systems.officePersonnel;
  const used = new Set(rivalPersonnel(world, career).flatMap(team => [team.president.name, ...team.employees.map(person => person.name)]));
  const staff = roles.flatMap((role, slot) => Array.from({ length: career.systems.staff[role] ?? 0 }, (_, index) =>
    personFor(world, career, 100000 + index * roles.length + slot, role, 'TUR', used, datasets[career.dataset])));
  career.systems.officePersonnel = staff;
  return staff;
}

export function officeCandidates(world, career) {
  const staff = officePersonnel(world, career);
  const period = Math.floor((turn(career) - 1) / 4);
  const previous = career.systems.officeHires;
  const booked = new Set(previous?.period === period ? previous.ids : []);
  const employed = new Set(staff.map(person => person.id));
  const staffNames = new Set(staff.map(person => person.name));
  const used = new Set(rivalPersonnel(world, career).flatMap(team => [team.president.name, ...team.employees.map(person => person.name)]));
  return roles.flatMap((role, slot) => Array.from({ length: 3 }, (_, index) =>
    personFor(world, career, 2000000 + period * 10 + slot * 3 + index, role, 'TUR', used, career.year)))
    .filter(person => !employed.has(person.id) && !booked.has(person.id) && !staffNames.has(person.name));
}

export function staffAction(world, career, role, hire, id) {
  if (!Object.hasOwn(staffRoles, role)) return 'Geçersiz görev.';
  const [label, entryCost] = staffRoles[role];
  const team = officePersonnel(world, career);
  if (hire) {
    const candidate = officeCandidates(world, career).find(person => person.id === id && person.role === role);
    if (!candidate) return 'Bu aday artık uygun değil.';
    if (career.cash < entryCost) return 'Personel için yeterli bütçe yok.';
    career.cash -= entryCost;
    team.push(candidate);
    const period = Math.floor((turn(career) - 1) / 4);
    if (career.systems.officeHires?.period !== period) career.systems.officeHires = { period, ids: [] };
    career.systems.officeHires.ids.push(id);
    record(career, `${candidate.name} · ${label} olarak işe alındı.`);
  } else {
    const index = team.findIndex(person => person.id === id && person.role === role);
    if (index < 0) return 'Bu personel ajansında çalışmıyor.';
    const [person] = team.splice(index, 1);
    record(career, `${person.name} · ${label} görevinden ayrıldı.`);
  }
  career.systems.staff[role] = team.filter(person => person.role === role).length;
  if (role === 'negotiator' && !career.systems.staff[role]) career.systems.autoPlayerSponsors = false;
  return '';
}
