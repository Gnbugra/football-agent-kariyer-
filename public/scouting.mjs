import { ageAt, affinity, chance, playerAgency, playerNation, playerPotential, profile, record, rounded, signingTerms, turn } from './engine.mjs';

const nameGroups = new WeakMap();
export const scoutRegions = { 1: 'Avrupa', 2: 'Kuzey Amerika', 3: 'Asya', 4: 'Afrika', 5: 'Okyanusya', 6: 'Güney Amerika' };

function namesFor(world, region) {
  if (!nameGroups.has(world)) {
    const nations = new Map(world.nats.map(nation => [nation.id, nation.kita]));
    const groups = new Map();
    for (const person of world.pla_names ?? []) {
      const key = nations.get(person.nat);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(person.name);
    }
    nameGroups.set(world, groups);
  }
  return nameGroups.get(world).get(region) ?? [];
}

function scoutIdentity(world, career, id, index) {
  const seed = career.systems.seed + id * 71;
  const region = 1 + Math.floor(chance(seed + 11) * 6);
  const names = namesFor(world, region);
  const name = names[Math.floor(chance(seed + 19) * names.length)] ?? `Gözlemci ${index + 1}`;
  return { id, name, region };
}

export function employedScouts(world, career) {
  if (!career.systems.scouts) {
    career.systems.scouts = Array.from({ length: career.systems.staff.scout ?? 0 }, (_, index) => ({
      ...scoutIdentity(world, career, index + 1, index), quality: 48, weekly: 280,
    }));
  }
  return career.systems.scouts;
}

export function scoutCandidates(world, career) {
  const team = employedScouts(world, career);
  const period = Math.floor((turn(career) - 1) / 4);
  const hired = new Set([...(career.systems.scoutHires?.period === period ? career.systems.scoutHires.ids : []),
    ...team.map(scout => scout.id)]);
  return Array.from({ length: 5 }, (_, index) => {
    const id = 100000 + period * 10 + index;
    const quality = Math.min(93, 34 + Math.min(25, career.scout * 3) + Math.floor(chance(career.systems.seed + id * 17) * 36));
    return { ...scoutIdentity(world, career, id, index), quality, weekly: 100 + quality * 6, fee: rounded(1400 + quality ** 2 * 1.15) };
  }).filter(scout => !hired.has(scout.id)).sort((a, b) => b.quality - a.quality || a.id - b.id);
}

export function scoutAction(world, career, id, action) {
  const team = employedScouts(world, career);
  if (action === 'hire') {
    if (team.length >= career.scout) return 'Önce gözlemci ağının seviyesini artır.';
    const candidate = scoutCandidates(world, career).find(scout => scout.id === id);
    if (!candidate) return 'Bu gözlemci artık işe alınamıyor.';
    if (career.cash < candidate.fee) return 'Gözlemciyi işe almak için bütçe yetersiz.';
    const { fee, ...scout } = candidate;
    career.cash -= fee;
    team.push(scout);
    const period = Math.floor((turn(career) - 1) / 4);
    if (career.systems.scoutHires?.period !== period) career.systems.scoutHires = { period, ids: [] };
    career.systems.scoutHires.ids.push(id);
    record(career, `${scout.name} gözlemci olarak işe alındı.`);
  } else {
    const index = team.findIndex(scout => scout.id === id);
    if (index < 0) return 'Bu gözlemci ajansında çalışmıyor.';
    if (team[index].task) return 'Gözlemciyi çıkarmadan önce görevinin tamamlanmasını bekle.';
    const [scout] = team.splice(index, 1);
    record(career, `${scout.name} ajanstaki görevinden ayrıldı.`);
  }
  career.systems.staff.scout = team.length;
  return '';
}

export function scoutAssignmentTerms(world, scout, nationId) {
  const nation = world.nats.find(item => item.id === nationId && item.id > 0);
  if (!nation) return null;
  const specialist = nation.kita === scout.region;
  return { nation, weeks: specialist ? 2 : 3, fee: specialist ? 1400 : 2400,
    limit: 3 + Math.floor(scout.quality / 22) + Number(specialist),
    uncertainty: Math.max(2, 12 - Math.floor(scout.quality / 10) - Number(specialist) * 2) };
}

export function assignScout(world, career, id, nation) {
  const scout = employedScouts(world, career).find(item => item.id === id);
  if (!scout) return 'Bir gözlemci seç.';
  if (scout.task) return 'Bu gözlemcinin devam eden bir görevi var.';
  const terms = scoutAssignmentTerms(world, scout, nation);
  if (!terms) return 'Geçerli bir ülke seç.';
  if (career.cash < terms.fee) return 'Gözlem görevi için yeterli bütçe yok.';
  career.cash -= terms.fee;
  scout.task = { nation, due: turn(career) + terms.weeks, limit: terms.limit, uncertainty: terms.uncertainty };
  record(career, `${scout.name} ${terms.nation.name} için gözlem görevine başladı.`);
  return '';
}

export function completeScouting(world, career, players) {
  const now = turn(career);
  for (const scout of employedScouts(world, career)) {
    const task = scout.task;
    if (!task || task.due > now) continue;
    const seed = career.systems.seed + scout.id * 83 + task.due * 31;
    const results = players.filter(player => playerNation(career, player) === task.nation
      && ageAt(career, player) < 24 && !profile(career, player).retired).map(player => {
      const error = chance(seed + player.id * 17) * 2 - 1;
      const estimate = Math.max(1, Math.min(99, Math.round(playerPotential(career, player) + error * task.uncertainty)));
      return { id: player.id, estimate, low: Math.max(1, estimate - task.uncertainty), high: Math.min(99, estimate + task.uncertainty) };
    }).sort((a, b) => b.estimate - a.estimate || a.id - b.id).slice(0, task.limit);
    const reports = career.systems.scoutReports ??= [];
    reports.unshift({ scout: scout.name, nation: task.nation, year: career.year, week: career.week, results });
    reports.length = Math.min(reports.length, 20);
    delete scout.task;
    const nation = world.nats.find(item => item.id === task.nation);
    record(career, `${scout.name} · ${nation?.name ?? 'Ülke'} gözlem raporu hazır.`);
  }
}

export function discoverPlayers(world, career, players) {
  const now = turn(career);
  if (now % 4 !== 2 || career.systems.lastDiscoveryTurn === now) return 0;
  const nations = new Map(world.nats.map(nation => [nation.id, nation]));
  const recent = career.systems.recentDiscoveries ??= {};
  const prospects = [];
  for (const player of players) {
    const state = profile(career, player);
    const age = ageAt(career, player);
    if (state.signed || state.retired || age < 16 || age > 23 || now - (recent[player.id] ?? -52) < 52) continue;
    const ability = state.ability ?? player.ca;
    if (ability < 43) continue;
    const agency = playerAgency(career, player);
    const terms = signingTerms(career, player);
    if (terms.compensation > career.cash) continue;
    const potential = playerPotential(career, player);
    const nation = nations.get(playerNation(career, player));
    const relationGap = Math.max(0, terms.minimum - affinity(career, player));
    const score = ability * 0.55 + potential * 0.45 + Math.max(0, potential - ability) * 0.2
      + (23 - age) * 1.4 - relationGap * 0.26 + (agency < 0 ? 9 : 0)
      + ((state.form ?? 70) - 70) * 0.12;
    prospects.push({ player, nation, agency, potential, score });
  }
  const scouts = employedScouts(world, career).filter(scout => !scout.task)
    .sort((a, b) => b.quality - a.quality || a.id - b.id).slice(0, 2);
  const sources = [{ name: 'Ajans ağı', quality: Math.min(64, 34 + career.scout * 4) }, ...scouts];
  const discoveries = career.systems.playerDiscoveries ??= [];
  let count = 0;
  career.systems.lastDiscoveryTurn = now;
  for (const scout of sources) {
    const isNetwork = scout.id == null;
    const uncertainty = Math.max(3, 11 - Math.floor(scout.quality / 10));
    let best;
    let bestScore = -Infinity;
    for (const candidate of prospects) {
      if (recent[candidate.player.id] === now) continue;
      if (!isNetwork && candidate.nation?.kita !== scout.region) continue;
      if (isNetwork && candidate.agency >= 0) continue;
      const observed = chance(career.systems.seed + now * 817 + candidate.player.id * 17 + (scout.id ?? 0) * 79);
      const local = isNetwork ? candidate.nation?.kisa === 'TUR' ? 7 : candidate.nation?.kita === 1 ? 3 : 0 : 0;
      const trusted = candidate.score + local;
      const ranked = trusted + (observed - 0.5) * (31 - scout.quality / 4);
      if (ranked > bestScore) {
        best = candidate;
        bestScore = ranked;
      }
    }
    if (!best) continue;
    const { player } = best;
    const error = chance(career.systems.seed + now * 307 + player.id * 23 + (scout.id ?? 0)) * 2 - 1;
    const estimate = Math.max(1, Math.min(99, Math.round(best.potential + error * uncertainty)));
    recent[player.id] = now;
    discoveries.unshift({ id: player.id, source: scout.name, year: career.year, week: career.week,
      low: Math.max(1, estimate - uncertainty), high: Math.min(99, estimate + uncertainty) });
    count++;
    record(career, `${scout.name}, ${player.name} için oyuncu önerisi gönderdi.`);
  }
  discoveries.length = Math.min(discoveries.length, 20);
  return count;
}
