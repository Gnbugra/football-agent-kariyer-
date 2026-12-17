import { clubBudget, clubFor, divisionFor, rounded } from './engine.mjs';

export function competitionPayment(career, club, kind, event, amount, reference) {
  if (!club || amount <= 0) return 0;
  const state = career.systems.clubRecords[club.id] ??= {};
  const payments = state.competitionIncome ??= [];
  const key = `${career.year}:${kind}:${reference}`;
  if (payments.some(row => row.key === key)) return 0;
  state.cash = clubBudget(career, club) + amount;
  payments.unshift({ key, kind, event, amount, year: career.year, week: career.week });
  if (payments.length > 40) payments.length = 40;
  return amount;
}

const tierValue = level => level === 1 ? 1 : level === 2 ? 0.53 : 0.32;

export function payContinentalRound(world, career, definition, stage, matches, groups) {
  if (!((definition.tip === 2 && definition.seviye < 4) || definition.tip === 4)) return;
  const multiplier = definition.tip === 4 ? 1.4 : tierValue(definition.seviye);
  if (stage === 'Eleme' && groups) {
    for (const id of groups.flat()) {
      competitionPayment(career, clubFor(world, id), 'cup', `${definition.name} · Grup katılımı`,
        rounded(320000 * multiplier), `${definition.id}:group`);
    }
  }
  for (const match of matches) {
    if (stage.startsWith('Grup')) {
      if (match.unplayed && !match.winnerId) continue;
      const points = !match.unplayed && match.aGoals === match.bGoals ? 1 : 3;
      const beneficiaries = points === 1 ? [match.home, match.away] : [match.winnerId];
      for (const id of beneficiaries) competitionPayment(career, clubFor(world, id), 'cup', `${definition.name} · ${stage}`,
        rounded(points * 40000 * multiplier), `${definition.id}:group-${career.week}`);
      continue;
    }
    if (!match.winnerId || stage === 'Eleme') continue;
    const prize = ({ 'Son 16': 230000, 'Çeyrek final': 420000, 'Yarı final': 680000, Final: 1250000 })[stage] ?? 0;
    competitionPayment(career, clubFor(world, match.winnerId), 'cup', `${definition.name} · ${stage}`,
      rounded(prize * multiplier), `${definition.id}:${stage}`);
    if (stage === 'Final' && !match.unplayed) {
      const runner = match.winnerId === match.home ? match.away : match.home;
      competitionPayment(career, clubFor(world, runner), 'cup', `${definition.name} · Finalist`,
        rounded(prize * multiplier * 0.48), `${definition.id}:runner-up`);
    }
  }
}

export function continentalRankings(career, region) {
  const totals = new Map();
  for (const season of career.systems.competitions?.associationHistory ?? []) {
    if (season.year >= career.year || season.year < career.year - 5) continue;
    for (const row of season.rows) {
      if (row.region !== region) continue;
      totals.set(row.country, (totals.get(row.country) ?? 0) + row.coefficient);
    }
  }
  return [...totals].map(([country, points]) => ({ country, points: Math.round(points * 100) / 100 }))
    .sort((a, b) => b.points - a.points || a.country.localeCompare(b.country));
}

export function continentalSlots(career, league, rankings = continentalRankings(career, league.kita)) {
  const stored = [league.cham ?? 0, league.uefa ?? 0, league.conf ?? 0];
  if (league.customFormat) return stored;
  const rank = rankings.findIndex(row => row.country === league.ulke);
  if (rankings.length >= 3 && rank >= 0) {
    if (rank < 3) return [4, 2, 1];
    if (rank < 6) return [3, 2, 1];
    if (rank < 12) return [2, 1, 1];
    return [1, 1, 1];
  }
  if (stored.some(Boolean)) return stored;
  return league.rep >= 6 ? [4, 2, 1] : league.rep >= 4 ? [2, 2, 1] : [1, 1, 1];
}

export function closeContinentalSeason(world, career, competitions) {
  const history = competitions.associationHistory ??= [];
  if (history.some(row => row.year === career.year)) return;
  const nations = new Map(world.nats.map(nation => [nation.id, nation.kisa]));
  const leagues = new Map(world.ligs.map(league => [league.id, league.ulke]));
  const associations = new Map();
  const clubs = new Map();
  for (const definition of world.ligs) {
    if (definition.tip !== 2 || definition.seviye >= 4) continue;
    const cup = competitions.cups[`cup-${definition.id}`];
    if (!cup) continue;
    for (const round of cup.rounds) {
      for (const match of round.matches) {
        if (match.unplayed) continue;
        for (const [id, goals, conceded] of [[match.home, match.aGoals, match.bGoals], [match.away, match.bGoals, match.aGoals]]) {
          const club = clubFor(world, id);
          const country = club && (leagues.get(divisionFor(career, club)) || nations.get(club.ulke));
          if (!country) continue;
          const key = `${definition.kita}:${country}`;
          if (!associations.has(key)) associations.set(key, { country, region: definition.kita, clubs: new Set(), points: 0 });
          const entry = associations.get(key);
          const coefficient = (goals > conceded ? 2 : goals === conceded ? 1 : 0)
            * (round.stage === 'Eleme' ? 0.5 : 1) + Number(round.stage === 'Final' && match.winnerId === id) * 2;
          entry.clubs.add(id);
          entry.points += coefficient;
          const result = clubs.get(id) ?? { key, score: 0 };
          result.score += coefficient;
          clubs.set(id, result);
        }
      }
    }
  }
  const rows = [...associations.values()].map(({ clubs, points, ...row }) =>
    ({ ...row, clubs: clubs.size, coefficient: Math.round(points / clubs.size * 100) / 100 }));
  history.unshift({ year: career.year, rows });
  if (history.length > 5) history.length = 5;
  const regions = new Set(rows.map(row => row.region));
  for (const region of regions) {
    const ranking = rows.filter(row => row.region === region)
      .sort((a, b) => b.coefficient - a.coefficient || a.country.localeCompare(b.country));
    const positions = new Map(ranking.map((row, index) => [`${region}:${row.country}`, index + 1]));
    for (const [id, result] of clubs) {
      const rank = positions.get(result.key);
      if (!rank) continue;
      competitionPayment(career, clubFor(world, id), 'ranking', `Kıta sıralama geliri · ${rank}. ülke`,
        rounded(45000 + result.score * 18000 + Math.max(0, 9 - rank) * 26000), 'continental-ranking');
    }
  }
}
