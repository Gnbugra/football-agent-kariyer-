import { recordAcademyGraduate } from './club-season.mjs';
import { ageAt, awaitingRegistration, careerPlayers, chance, completeTransfer, datasets, divisionFor, offers,
  eligibleTransfer, playerNation, presidentClubId, profile, record, rosterIndex, transferWindow, weeklyPlayerWages, weeklyWageShare } from './engine.mjs';

const slots = [2, 6, 6, 4];
const countries = new WeakMap();

function signFreeAgents(world, career, clubs, rosterMap = rosterIndex(world, career)) {
  const players = careerPlayers(world, career);
  const free = slots.map(() => []);
  const managedClub = presidentClubId(career);
  const wages = weeklyPlayerWages(career, rosterMap);
  for (const player of players) {
    const state = profile(career, player);
    if (!state.club && !state.retired && !state.signed && !state.loan && !career.systems.pending[player.id]) {
      free[player.poz]?.push({ player, ability: state.ability, nation: playerNation(career, player) });
    }
  }
  let signed = 0;
  for (const club of clubs) {
    if (club.id === managedClub || !club.lig || club.rep <= 0) continue;
    const roster = rosterMap.get(club.id) ?? [];
    const registered = roster.filter(player => !awaitingRegistration(career, player));
    const counts = slots.map((_, pos) => registered.filter(player => player.poz === pos).length);
    if (registered.length >= 18 && counts[0] >= 2) continue;
    const target = 31 + club.rep * 7;
    for (const [pos, slotsForPosition] of slots.entries()) {
      const need = Math.min(slotsForPosition - counts[pos], 25 - registered.length);
      if (need <= 0) continue;
      const priority = entry => Math.abs(entry.ability - target) - (entry.nation === club.ulke ? 5 : 0);
      const candidates = free[pos].filter(entry => !profile(career, entry.player).club && entry.ability >= target - 12)
        .sort((a, b) => priority(a) - priority(b) || a.player.id - b.player.id);
      let remaining = need;
      let evaluated = 0;
      for (const { player } of candidates) {
        if (!eligibleTransfer(world, career, player, club, roster)) continue;
        if (++evaluated > Math.max(24, need * 4)) break;
        const [offer] = offers(world, career, player, club, rosterMap, wages);
        if (!offer || completeTransfer(world, career, player, offer, false, { roster, wages, background: true })) continue;
        wages.set(club.id, (wages.get(club.id) ?? 0) + weeklyWageShare(offer.salary));
        roster.push(player);
        registered.push(player);
        rosterMap.set(club.id, roster);
        signed++;
        if (--remaining === 0) break;
      }
    }
  }
  if (signed) record(career, `Kulüpler kadrolarını tamamlamak için ${signed} serbest futbolcuyla sözleşme imzaladı.`);
}

export function repairThinRosters(world, career, clubs, rosters) {
  if (!transferWindow(career.week) || !clubs.length) return;
  rosters ??= rosterIndex(world, career);
  const thin = clubs.filter(club => (rosters.get(club.id) ?? [])
    .filter(player => !awaitingRegistration(career, player)).length < 11);
  if (thin.length) signFreeAgents(world, career, thin, rosters);
}

function fillRosters(world, career, clubs, mode = 'initial') {
  if (!clubs.length || !world.pla_names?.length) return;
  const annual = mode !== 'initial';
  const youth = mode === 'cup-youth';
  const academy = youth || mode === 'annual';
  const rosters = new Map(clubs.map(club => [club.id, [0, 0, 0, 0]]));
  const sizes = new Map();
  const ids = new Set();
  for (const player of careerPlayers(world, career)) {
    ids.add(player.id);
    const state = profile(career, player);
    const counts = rosters.get(state.club);
    if (!counts || state.retired || awaitingRegistration(career, player)) continue;
    sizes.set(state.club, (sizes.get(state.club) ?? 0) + 1);
    if (counts[player.poz] !== undefined && (!youth || ageAt(career, player) <= 20)) counts[player.poz]++;
  }
  if (!countries.has(world)) {
    const names = new Map();
    for (const person of world.pla_names) {
      if (!names.has(person.nat)) names.set(person.nat, []);
      names.get(person.nat).push(person);
    }
    countries.set(world, names);
  }
  const names = countries.get(world);
  const nations = new Map(world.nats.map(nation => [nation.id, nation.name]));
  const year = datasets[career.dataset];
  for (const club of clubs) {
    const counts = rosters.get(club.id);
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (mode === 'annual' ? total >= 18 && counts[0] >= 2 : total >= 11 && counts[0]) continue;
    const pool = names.get(club.ulke) ?? world.pla_names;
    let size = sizes.get(club.id) ?? 0;
    const namespace = { initial: 200000000, annual: 300000000, 'cup-youth': 400000000, cup: 500000000 }[mode];
    const yearOffset = annual ? (career.year - year) * 1000000 : 0;
    for (const [poz, count] of slots.entries()) {
      for (let index = 0; index < count && counts[poz] < count && size < (youth ? 35 : 25); index++) {
        const id = namespace + yearOffset + club.id * 100 + poz * 10 + index;
        if (ids.has(id)) continue;
        const seed = id + career.systems.seed;
        const ca = Math.min(87, (academy ? 25 : 30) + club.rep * 7 + Math.floor(chance(seed + 1) * 13));
        const age = academy ? 17 + Math.floor(chance(seed + 3) * 4) : 18 + Math.floor(chance(seed + 3) * 15);
        const name = pool[Math.floor(chance(seed) * pool.length)].name;
        career.systems.youth.push({
          id, name, nat: club.ulke, club: club.id, poz, poz_l_r: poz === 1 ? [1, 3, 0][index % 3] : 0, age, born: (annual ? career.year : year) - age, ca,
          pa: Math.min(95, ca + Math.max(2, 30 - age)), value: Math.round(10000 * 1.15 ** (ca - 36)),
          sez_bit: career.year + 2, nclub: club.name, nnat: nations.get(club.ulke),
          att: ca, def: ca, tec: ca, men: ca, phy: ca, spe: ca,
        });
        if (mode === 'annual') recordAcademyGraduate(career, club.id, id);
        counts[poz]++;
        size++;
      }
    }
  }
}

export function seedCupRosters(world, career, clubs, youth = false) {
  fillRosters(world, career, clubs, youth ? 'cup-youth' : 'cup');
}

export function seedLeagueRosters(world, career, leagues = career.systems.activeLeagues) {
  const active = new Set(leagues);
  const seeded = career.systems.seededClubs ??= {};
  const activeClubs = world.clubs.filter(club => club.id > 0 && active.has(divisionFor(career, club)));
  repairThinRosters(world, career, activeClubs);
  const clubs = activeClubs.filter(club => !seeded[club.id]);
  fillRosters(world, career, clubs);
  for (const club of clubs) seeded[club.id] = true;
}

export function refillSeasonRosters(world, career) {
  const established = new Set(careerPlayers(world, career).map(player => player.club));
  const active = new Set(career.systems.activeLeagues);
  const clubs = world.clubs.filter(club => club.id > 0 && (established.has(club.id) || active.has(divisionFor(career, club))));
  signFreeAgents(world, career, clubs);
  fillRosters(world, career, clubs, 'annual');
}
