import { ageAt, chance, effectiveTraits, playerPotential, profile, turn } from './engine.mjs';

export function injuryRisk(career, player) {
  const fitness = playerAttributes(career, player).phy;
  const ageFactor = Math.max(0, ageAt(career, player) - 30) * 0.0014;
  const traits = effectiveTraits(career, player);
  const normal = Math.min(0.075, Math.max(0.012, 0.032 + (65 - fitness) * 0.00055 + ageFactor));
  const state = profile(career, player);
  const fatigue = Math.max(0, 80 - (state.stamina ?? 100)) * 0.00055;
  return (normal + fatigue + injuryReturnWeeks(career, state) * 0.006)
    * (traits.includes(14) ? 0.5 : traits.includes(11) ? 1.15 : 1);
}

export function matchInjuryRisk(career, player, medical, staffTraits) {
  return Math.max(0.003, injuryRisk(career, player) - medical * 0.001 - Number(staffTraits.includes(57)) * 0.006);
}

export function developPlayer(career, player, state, experience) {
  if ((state.injuredUntil ?? 0) > turn(career)) return false;
  const age = ageAt(career, player);
  const [pace, seasonLimit] = age < 21 ? [1, 5] : age < 25 ? [0.85, 4] : age < 30 ? [0.65, 2] : [0.4, 1];
  const headroom = playerPotential(career, player) - state.ability;
  const rehabilitation = injuryReturnWeeks(career, state) ? 0.5 : 1;
  const progress = (state.trained ?? 0) + experience * pace * rehabilitation * (headroom <= 3 ? 0.7 : 1);
  const pointsPerGain = 10;
  state.trained = Math.min(pointsPerGain, progress);
  if (state.trained < pointsPerGain || headroom < 1) return false;
  const previous = state.development;
  const gains = previous?.year === career.year ? previous.gains : 0;
  const now = turn(career);
  if (gains >= seasonLimit || now - (previous?.lastAttempt ?? previous?.lastGain ?? -8) < 8) return false;
  state.trained = Math.min(pointsPerGain, progress - pointsPerGain);
  const traits = effectiveTraits(career, player);
  const seasonPotential = chance(career.systems.seed + player.id * 11.83 + career.year * 181);
  const probability = Math.max(0.25, Math.min(0.85, 0.48 + seasonPotential * 0.25
    + Math.min(headroom, 20) * 0.005 + Number(traits.includes(32)) * 0.08
    - Number(traits.includes(15) || traits.includes(21)) * 0.12));
  const improved = chance(career.systems.seed + player.id * 29.31 + now * 53.71) < probability;
  if (improved) state.ability++;
  state.development = { year: career.year, gains: gains + Number(improved), lastAttempt: now };
  return improved;
}

export function applyInjury(career, player, state, weeks) {
  const now = turn(career);
  if ((state.injuredUntil ?? 0) > now || state.injuryEpisode?.start === now) return;
  state.injuredUntil = now + weeks;
  delete career.systems.negotiations[player.id];
  state.injuryEpisode = { start: now, duration: weeks, penalty: Math.min(8, weeks + 1), recovery: weeks >= 6 ? 4 : 2 };
  if (weeks >= 8 && chance(career.systems.seed + player.id * 17.71 + now * 73.11) < 0.30) {
    state.lastingInjuryLoss = Math.min(4, (state.lastingInjuryLoss ?? 0) + 1);
  }
}

export function shortenInjury(career, state, weeks) {
  const now = turn(career);
  if (!(state.injuredUntil > now)) return 0;
  const episode = state.injuryEpisode ??= { start: now, penalty: 3, recovery: 2 };
  const duration = episode.duration ??= Math.max(1, state.injuredUntil - episode.start);
  const used = episode.treatmentWeeks ?? 0;
  const reduction = Math.max(0, Math.min(weeks, Math.floor(duration / 2) - used, state.injuredUntil - now - 1));
  state.injuredUntil -= reduction;
  episode.treatmentWeeks = used + reduction;
  return reduction;
}

export function injuryReturnWeeks(career, state) {
  const until = state.injuredUntil;
  const now = turn(career);
  return until > 0 && now >= until ? Math.max(0, until + 2 - now) : 0;
}

const attributes = ['att', 'def', 'tec', 'men', 'phy', 'spe'];
const roleWeights = [
  [2, 35, 13, 25, 20, 5],
  [5, 35, 10, 15, 20, 15],
  [15, 10, 30, 25, 10, 10],
  [35, 5, 20, 10, 10, 20],
];

export function playerAttributes(career, player) {
  const state = career.players[player.id];
  const ability = Number(player.ca) || 0;
  const change = (Number(state?.ability ?? ability) || ability) - ability;
  const weights = roleWeights[player.poz] ?? roleWeights[2];
  const episode = state?.injuryEpisode;
  const elapsed = turn(career) - (state?.injuredUntil ?? 0);
  const recovery = episode?.recovery ?? 2;
  const penalty = (state?.injuredUntil > 0) ? (episode?.penalty ?? 3)
    * (elapsed < 0 ? 1 : Math.max(0, recovery - elapsed) / (recovery + 1)) : 0;
  return Object.fromEntries(attributes.map((key, index) => {
    const base = Number(player[key]);
    const value = Number.isFinite(base) && base > 0 ? base : ability;
    const physical = key === 'phy' || key === 'spe';
    const injuryLoss = physical ? penalty + (state?.lastingInjuryLoss ?? 0) : penalty * 0.25;
    return [key, Math.max(1, Math.min(99, Math.round(value + change * (0.6 + weights[index] / 30) - injuryLoss)))];
  }));
}

export function positionModifier(career, player, ratings = playerAttributes(career, player)) {
  const weights = roleWeights[player.poz] ?? roleWeights[2];
  const positional = attributes.reduce((sum, key, index) => sum + ratings[key] * weights[index] / 100, 0);
  const ability = Number(career.players[player.id]?.ability ?? player.ca) || 0;
  return Math.max(-4, Math.min(4, (positional - ability) * 0.35));
}

const coachingTraits = [22, 23, 24, 25, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60];

export function yellowCardThreshold(traits) {
  if (traits.includes(44)) return 0.96;
  return traits.includes(12) || traits.includes(13) ? 0.86 : 0.91;
}

export function generatedCoachTraits(career, id) {
  const first = Math.floor(chance(career.systems.seed + id * 71) * coachingTraits.length);
  return [coachingTraits[first], coachingTraits[(first + 5) % coachingTraits.length]];
}

export function coachTraits(career, club) {
  const id = career.systems.clubRecords[club.id]?.manager ?? club.id;
  return career.systems.managers?.[id]?.traits ?? generatedCoachTraits(career, id);
}

export function injuryDuration(traits, coach, medical, weeks) {
  return Math.max(1, weeks * (traits.includes(11) ? 2 : 1)
    - Number(traits.includes(43)) - Number(coach.includes(57)) - Math.floor(medical / 4));
}

export function trainingRate(career, player, traits, coach, mentor) {
  const age = ageAt(career, player);
  const young = age < 21;
  const normal = age > 27 && !traits.includes(33) ? Math.max(0.35, 1 - (age - 27) * 0.075) : 1;
  const gains = Number(age <= 23 && traits.includes(32)) * 0.55 + Number(young && mentor) * 0.22
    + Number(young && coach.includes(50)) * 0.30 + Number(age < 24 && coach.includes(60)) * 0.25;
  return Math.max(0.2, normal + gains - Number(traits.includes(15) || traits.includes(21)) * 0.25);
}
