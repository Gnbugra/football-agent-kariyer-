import { chance, effectiveTraits, profile } from './engine.mjs';
import { playerAttributes, yellowCardThreshold } from './player-character.mjs';
import { nationalFormations } from './formats.mjs';

export const minimumMatchPlayers = 7;

export function matchPositions(players, formation) {
  const remaining = [...players];
  const positions = {};
  const vacancies = [];
  for (const [pos, slots] of (nationalFormations[formation] ?? nationalFormations['4-4-2']).entries()) {
    for (let i = 0; i < slots; i++) {
      let index = remaining.findIndex(player => player.poz === pos);
      if (index < 0 && pos === 0 && remaining.length) index = 0;
      if (index < 0) vacancies.push(pos);
      else positions[remaining.splice(index, 1)[0].id] = pos;
    }
  }
  for (const pos of vacancies) {
    const player = remaining.shift();
    if (player) positions[player.id] = pos;
  }
  return positions;
}

export function finishingWeights(career, player, traits = effectiveTraits(career, player), position = player.poz) {
  const { att, tec, spe, men } = playerAttributes(career, player);
  const ability = profile(career, player).ability ?? player.ca ?? 60;
  const skill = mean => Math.max(0.75, Math.min(1.25, 1 + (mean - ability) / 75));
  const penalty = traits.includes(19) ? 0.56 : 1;
  return {
    goal: skill(att * 0.6 + tec * 0.2 + spe * 0.2) * penalty
      * (penalty === 1 && (traits.includes(16) || traits.includes(17) || traits.includes(38) && [1, 3].includes(position)) ? 2 : 1),
    assist: skill(tec * 0.6 + men * 0.4) * penalty
      * (penalty === 1 && (traits.includes(17) || traits.includes(18)) ? 2 : 1),
  };
}

export function weightedPlayer(players, seed, weight) {
  let sample = chance(seed) * players.reduce((total, player) => total + weight(player), 0);
  for (const player of players) {
    sample -= weight(player);
    if (sample < 0) return player;
  }
  return players.at(-1);
}

export function matchCardRisk(traits, coachTraits = []) {
  return (coachTraits.includes(51) ? 0.017 : 0.024) * (1 - yellowCardThreshold(traits)) / (1 - yellowCardThreshold([]));
}

export function unplayedMatch(home, away, homeLineup, awayLineup) {
  const homeReady = (homeLineup?.players.length ?? 0) >= minimumMatchPlayers;
  const awayReady = (awayLineup?.players.length ?? 0) >= minimumMatchPlayers;
  if (homeReady && awayReady) return null;
  const winner = homeReady ? home : awayReady ? away : null;
  return {
    a: home?.name ?? '', b: away?.name ?? '', home: home?.id ?? null, away: away?.id ?? null,
    aGoals: 0, bGoals: 0, winner: winner?.name, winnerId: winner?.id ?? null,
    unplayed: !home || !away ? 'bye' : winner ? 'walkover' : 'abandoned',
  };
}

export function matchPoints(match, id) {
  if (match.unplayed) return match.winnerId === id ? 3 : 0;
  const home = match.home === id;
  const scored = home ? match.aGoals : match.bGoals;
  const conceded = home ? match.bGoals : match.aGoals;
  return scored > conceded ? 3 : scored === conceded ? 1 : 0;
}

export function cupScore(match) {
  if (match.unplayed === 'walkover') return 'Hükmen';
  if (match.unplayed === 'bye') return 'Bay';
  if (match.unplayed) return 'Oynanmadı';
  return `${match.aGoals}–${match.bGoals}`;
}

export function leagueScore(match) {
  return cupScore({ unplayed: match.unplayed, aGoals: match.homeGoals, bGoals: match.awayGoals });
}

export function penaltyShootout(career, home, away, seed) {
  const shooters = team => team.filter(player => player.poz !== 0)
    .sort((a, b) => profile(career, b).ability - profile(career, a).ability || a.id - b.id);
  const keeper = team => team.find(player => player.poz === 0);
  const kickChance = (player, opponent) => {
    const skill = player ? profile(career, player).ability : 48;
    const traits = player ? effectiveTraits(career, player) : [];
    const goalkeeping = opponent ? (profile(career, opponent).ability - 60) * 0.003
      + (effectiveTraits(career, opponent).includes(39) ? 0.06 : 0) : -0.07;
    return Math.max(0.4, Math.min(0.94, 0.74 + (skill - 60) * 0.004
      + (traits.includes(37) ? 0.08 : 0) - goalkeeping));
  };
  const teams = [shooters(home), shooters(away)];
  const keepers = [keeper(away), keeper(home)];
  const result = [0, 0];
  for (let kick = 0; kick < 15; kick++) {
    for (const [side, team] of teams.entries()) {
      const player = team[kick % team.length];
      result[side] += Number(chance(seed + kick * 13 + side * 511) < kickChance(player, keepers[side]));
    }
    if (kick >= 4 && result[0] !== result[1]) return result;
  }
  const weights = teams.map((team, side) => kickChance(team[0], keepers[side]));
  result[chance(seed + 4019) < weights[0] / (weights[0] + weights[1]) ? 0 : 1]++;
  return result;
}
