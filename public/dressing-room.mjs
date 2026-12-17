import { effectiveTraits, playerNation, profile, turn } from './engine.mjs';
import { coachTraits } from './player-character.mjs';

export function changeClubMorale(career, clubId, change) {
  const state = career.systems.clubRecords[clubId] ??= {};
  state.morale = Math.max(34, Math.min(66, (state.morale ?? 50) + change));
}

export function dressingRoom(career, club, roster) {
  const state = career.systems.clubRecords[club.id] ?? {};
  const captain = roster.find(player => player.id === (state.captain ?? club.kaptan));
  const captainMood = captain ? roomMood(career, captain) : 0;
  const morale = Math.max(0, Math.min(100, (state.morale ?? 50) + captainMood));
  const newcomers = roster.filter(player => {
    const joined = profile(career, player).lastTransfer;
    return joined != null && turn(career) - joined < 8;
  }).length;
  const languages = new Set(roster.map(player => playerNation(career, player))).size;
  const personalities = roster.reduce((sum, player) => {
    const traits = effectiveTraits(career, player);
    return sum + Number(traits.includes(34)) - Number(traits.includes(35)) + 3 * Number(traits.includes(41));
  }, 0);
  const unhappy = roster.reduce((sum, player) => sum + Number(roomMood(career, player) < -3), 0);
  const cohesion = Math.max(35, Math.min(75, 58 - Math.max(0, languages - 1) - newcomers * 2 - unhappy + personalities
    - 4 * Number(coachTraits(career, club).includes(58))));
  return { morale, cohesion, captain };
}

export function roomMood(career, player) {
  const state = profile(career, player);
  return (state.listed ? -4 : 0) - Math.min(5, (state.withoutMinutes ?? 0) / 2)
    + ((state.renewedAt ?? -20) + 10 > turn(career) ? 5 : 0) + (state.clubAffinity ?? 0) * 0.4;
}
