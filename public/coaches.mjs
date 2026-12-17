import { canFundClubCommitment, careerPlayers, chance, clubBudget, record, rosterIndex, rounded, turn, weeklyPlayerWages } from './engine.mjs';
import { clubState, isChair } from './clubs.mjs';
import { generatedCoachTraits } from './player-character.mjs';

const namesByWorld = new WeakMap();

function countryNames(world, nation) {
  if (!namesByWorld.has(world)) {
    const index = new Map();
    for (const entry of world.pla_names ?? []) {
      if (!index.has(entry.nat)) index.set(entry.nat, []);
      index.get(entry.nat).push(entry);
    }
    namesByWorld.set(world, index);
  }
  return namesByWorld.get(world).get(nation) ?? world.pla_names ?? [];
}

export function managerFor(world, career, club) {
  const managers = career.systems.managers ??= {};
  const stints = career.systems.clubRecords[club.id];
  const id = stints?.manager ?? club.id;
  if (managers[id]) return managers[id];
  const seed = career.systems.seed + club.id * 679 + id;
  const local = countryNames(world, club.ulke);
  const base = local?.[Math.floor(chance(seed) * local.length)];
  const manager = { id, name: base?.name ?? `${club.name} teknik direktörü`, club: club.id,
    ability: 42 + (Number(club.rep) || 0) * 5 + Math.floor(chance(seed + 13) * 10),
    born: career.year - 41 - Math.floor(chance(seed + 17) * 21), since: career.year, games: 0, wins: 0, draws: 0,
    losses: 0, titles: [], traits: generatedCoachTraits(career, id), jobs: [{ club: club.id, start: career.year }] };
  managers[id] = manager;
  return manager;
}

export function managerCandidates(world, career, club) {
  const available = Object.values(career.systems.managers ?? {}).filter(manager => !manager.club
    && (manager.dismissedFrom !== club.id || turn(career) - (manager.dismissedAt ?? 0) >= 8));
  const seed = career.systems.seed + club.id * 657 + career.year;
  const names = countryNames(world, club.ulke);
  const retired = careerPlayers(world, career).filter(player => career.players[player.id]?.retired
    && !career.players[player.id]?.deceased && player.nat === club.ulke).slice(0, 3);
  const generated = Array.from({ length: 3 }, (_, index) => {
    const roll = chance(seed + index * 1.33);
    const prior = retired[index];
    const id = -club.id * 10000000 - career.year * 100 - index;
    return {
      id, name: prior?.name ?? names?.[Math.floor(roll * names.length)]?.name ?? 'Serbest teknik direktör',
      ability: 45 + (Number(club.rep) || 0) * 5 + Math.floor(roll * 14),
      born: career.year - 38 - Math.floor(chance(seed + index + 18) * 16),
      club: null, games: 0, wins: 0, draws: 0, losses: 0, titles: [],
      traits: generatedCoachTraits(career, prior?.id ?? id), jobs: [],
    };
  });
  const existing = career.systems.managers ?? {};
  return [...available.slice(0, 5), ...generated.filter(candidate => !existing[candidate.id])];
}

export function appointManager(world, career, club, managerId, budget) {
  if (!isChair(career, club)) return 'Teknik direktör atamak için kulüp başkanı olmalısın.';
  const candidate = managerCandidates(world, career, club).find(manager => manager.id === managerId);
  if (!candidate) return 'Bu teknik direktör artık uygun değil.';
  const fee = rounded(candidate.ability * 450);
  const cash = clubBudget(career, club);
  const coachLevel = Math.max(0, Math.floor((candidate.ability - 50) / 5));
  const weeklyIncrease = (coachLevel - (clubState(career, club).coach ?? 0)) * 600;
  if (Math.min(budget, cash) < fee
      || !canFundClubCommitment(career, club, weeklyPlayerWages(career, rosterIndex(world, career)), fee, weeklyIncrease)) {
    return 'Kulüp bütçesi ve maaş rezervi teknik direktörü karşılamıyor.';
  }
  const outgoing = managerFor(world, career, club);
  outgoing.club = null;
  outgoing.jobs.at(-1).end = career.year;
  outgoing.jobs.at(-1).endWeek = career.week;
  const state = career.systems.clubRecords[club.id] ??= {};
  state.cash = cash - fee;
  state.manager = candidate.id;
  state.coach = coachLevel;
  state.support = Math.min(100, (state.support ?? 65) + 10);
  candidate.jobs.push({ club: club.id, start: career.year, week: career.week });
  candidate.club = club.id;
  candidate.since = career.year;
  candidate.recent = [];
  candidate.caretaker = false;
  career.systems.managers[candidate.id] = candidate;
  record(career, `${club.name}, ${candidate.name} ile anlaştı.`);
  return '';
}

export function managerResult(world, career, club, scored, conceded) {
  const coach = managerFor(world, career, club);
  coach.games++;
  coach.wins += Number(scored > conceded);
  coach.draws += Number(scored === conceded);
  coach.losses += Number(scored < conceded);
  coach.recent = [...(coach.recent ?? []), Math.sign(scored - conceded)].slice(-6);
  const state = career.systems.clubRecords[club.id] ??= {};
  const support = state.support ?? 65;
  if (support < 28 && coach.recent.length >= 5 && coach.recent.filter(result => result < 0).length >= 4
      && (!coach.caretaker || !isChair(career, club))) {
    dismissManager(world, career, club, coach, state);
  } else if (isChair(career, club) && support < 40 && turn(career) % 4 === 0) {
    record(career, `${club.name} taraftarları ${coach.name} için değişiklik istiyor.`);
  }
}

function dismissManager(world, career, club, outgoing, state) {
  const now = turn(career);
  const oldJob = outgoing.jobs.at(-1);
  if (oldJob) Object.assign(oldJob, { end: career.year, endWeek: career.week, reason: 'Taraftar ve yönetim baskısı' });
  outgoing.club = null;
  outgoing.dismissedFrom = club.id;
  outgoing.dismissedAt = now;
  const replacement = !isChair(career, club) ? managerCandidates(world, career, club)
    .sort((a, b) => b.ability - a.ability)[0] : null;
  const id = replacement?.id ?? -(10000000000000 + club.id * 100000 + now);
  state.manager = id;
  const coach = replacement ?? managerFor(world, career, club);
  coach.club = club.id;
  coach.since = career.year;
  coach.caretaker = !replacement;
  coach.recent = [];
  if (replacement) coach.jobs.push({ club: club.id, start: career.year, week: career.week });
  else coach.jobs.at(-1).week = career.week;
  career.systems.managers[id] = coach;
  state.coach = Math.max(0, Math.floor((coach.ability - 50) / 5));
  state.support = Math.max(40, state.support ?? 40);
  state.lastDismissal = { id: outgoing.id, year: career.year, week: career.week };
  if (isChair(career, club)) record(career, `${outgoing.name}, taraftar baskısı sonrası ${club.name} görevinden alındı. ${coach.name} geçici olarak göreve başladı.`);
}
