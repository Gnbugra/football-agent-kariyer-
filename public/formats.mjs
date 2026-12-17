const automaticFormations = {
  '4-3-3': [1, 4, 3, 3], '4-4-2': [1, 4, 4, 2], '4-5-1': [1, 4, 5, 1],
  '3-4-3': [1, 3, 4, 3], '3-5-2': [1, 3, 5, 2],
  '5-3-2': [1, 5, 3, 2], '5-4-1': [1, 5, 4, 1],
};

export const nationalFormations = { ...automaticFormations, '4-2-3-1': [1, 4, 5, 1] };
export function marketPosition(player) {
  if (player.poz === 1 && player.poz_l_r === 1) return 'lb';
  if (player.poz === 1 && player.poz_l_r === 3) return 'rb';
  return player.poz;
}

export const marketPositionLabels = {
  0: 'Kaleci', 1: 'Savunma', 2: 'Orta saha', 3: 'Forvet', lb: 'Sol bek', rb: 'Sağ bek',
};

function defensiveStarters(ranked, count) {
  const flanks = ['lb', 'rb'].map(side => ranked.find(player => marketPosition(player) === side)).filter(Boolean);
  return [...flanks, ...ranked.filter(player => !flanks.includes(player))].slice(0, count);
}

const automaticShapes = Object.entries(automaticFormations);

// The APK's starting database leaves every formation unset. Compare the
// shapes present in its binaries against the available players at each position.
export function selectLineup(ranked, ratings, savedFormation, teamId) {
  const positions = [[], [], [], []];
  for (const player of ranked) positions[player.poz]?.push(player);
  const starters = roles => roles.flatMap((count, position) => position === 1 && count >= 4
    ? defensiveStarters(positions[position], count) : positions[position].slice(0, count));
  let formation = savedFormation;
  let players;
  if (Object.hasOwn(nationalFormations, formation)) {
    players = starters(nationalFormations[formation]);
  } else {
    // Keep an empty squad's provisional shape stable across weeks and reloads.
    const offset = (Math.imul(teamId, 2654435761) >>> 0) % automaticShapes.length;
    const shapes = ranked.length ? automaticShapes : [automaticShapes[offset]];
    let bestRating = -Infinity;
    for (const [shape, roles] of shapes) {
      const candidates = starters(roles);
      const rating = candidates.reduce((sum, player) => sum + ratings[player.id], 0);
      if (!players || candidates.length > players.length || candidates.length === players.length && rating > bestRating) {
        formation = shape;
        players = candidates;
        bestRating = rating;
      }
    }
  }
  const selected = new Set(players.map(player => player.id));
  players.push(...ranked.filter(player => !selected.has(player.id)).slice(0, 11 - players.length));
  return { formation, players };
}

const topLeagueFormats = {
  BEL: { name: 'Normal sezon ve şampiyonluk grupları', split: [6, 6], splitRounds: 2, halve: true },
  AUT: { name: 'Normal sezon ve iki play-off grubu', split: [6], splitRounds: 2, halve: true },
  SCO: { name: 'Üç devre ve iki final grubu', cycles: 3, split: [6], splitRounds: 1 },
  MEX: { name: 'Apertura ve Clausura', phases: ['Apertura', 'Clausura'], leaguePlayoff: 8, closed: true },
  ARG: { name: 'Apertura ve Clausura', phases: ['Apertura', 'Clausura'], leaguePlayoff: 8 },
  USA: { name: 'Doğu ve Batı konferansları', conference: true, leaguePlayoff: 8, closed: true },
};
const directMovement = {
  ENG: { 1: [2, 1], 2: [2, 1], 3: [3, 1] }, ESP: { 1: [2, 1], 2: [2, 2] },
  GER: { 1: [2, 0, true], 2: [2, 0, true] }, FRA: { 1: [2, 0, true], 2: [2, 0, true] },
  ITA: { 1: [2, 1], 2: [2, 1] }, TUR: { 1: [2, 1], 2: [2, 1] },
  POR: { 1: [2, 0, true], 2: [2, 0, true] }, NED: { 1: [2, 0, true] },
  SCO: { 1: [1, 0, true], 2: [1, 0, true] }, AUT: { 1: [1, 0] },
  BEL: { 1: [2, 0, true] }, BRA: { 1: [4, 0], 2: [4, 0] }, ARG: { 1: [2, 0] },
};
const eastClubs = new Set([
  'Miami', 'Columbus', 'Orlando', 'New York', 'Nashville',
  'Cincinnati', 'New England', 'Chicago', 'Philadelphia',
  'Atlanta', 'Toronto', 'Montreal', 'Charlotte', 'DC United',
]);

export function leagueFormat(league) {
  const special = league?.seviye === 1 ? topLeagueFormats[league.ulke] : null;
  const [direct, playoff, crossPlayoff = false] = directMovement[league?.ulke]?.[league?.seviye] ?? [2, 0];
  const value = { name: 'Çift devreli lig', cycles: 2, direct, playoff, crossPlayoff, ...special };
  if (league?.customFormat && !value.closed) {
    value.direct = league.customFormat.direct;
    value.playoff = league.customFormat.playoff;
    value.crossPlayoff = false;
  }
  return value;
}

export function roundRobin(teams, cycles) {
  if (teams.length < 2) return [];
  const rotation = teams.length % 2 ? [...teams, null] : [...teams];
  const half = rotation.length - 1;
  return Array.from({ length: half * cycles }, (_, index) => {
    const pairs = [];
    for (let seat = 0; seat < rotation.length / 2; seat++) {
      const first = rotation[seat];
      const second = rotation[rotation.length - 1 - seat];
      if (!first || !second) continue;
      const swap = (seat + index % half + Math.floor(index / half)) % 2 === 1;
      pairs.push(swap ? [second, first] : [first, second]);
    }
    rotation.splice(1, 0, rotation.pop());
    return pairs;
  });
}

export function primarySchedule(teams, format) {
  if (!format.conference) return roundRobin(teams, format.cycles);
  const a = teams.filter(team => eastClubs.has(team.name.trim()));
  const b = teams.filter(team => !eastClubs.has(team.name.trim()));
  if (a.length < 2 || b.length < 2) return roundRobin(teams, format.cycles);
  const conferences = [roundRobin(a, 2), roundRobin(b, 2)];
  const rounds = Array.from({ length: Math.max(...conferences.map(year => year.length)) }, (_, index) =>
    conferences.flatMap(year => year[index] ?? []));
  const size = Math.max(a.length, b.length);
  for (let shift = 0; shift < size; shift++) {
    rounds.push(a.flatMap((team, index) => {
      const opponent = b[(index + shift) % size];
      if (!opponent) return [];
      return (shift + index) % 2 ? [[opponent, team]] : [[team, opponent]];
    }));
  }
  return rounds;
}

export function splitSchedule(ordered, format) {
  const groups = [];
  let start = 0;
  for (const size of format.split) {
    groups.push(ordered.slice(start, start + size));
    start += size;
  }
  groups.push(ordered.slice(start));
  const schedules = groups.map(group => roundRobin(group.map(row => row.club), format.splitRounds));
  const rounds = Array.from({ length: Math.max(...schedules.map(group => group.length)) }, (_, index) =>
    schedules.flatMap(group => group[index] ?? []));
  return { groups, rounds };
}
