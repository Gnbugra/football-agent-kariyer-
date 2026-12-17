import { ageAt, annualSalary, awaitingRegistration, clubOperatingIncome, careerPlayers, chance, clubFor, effectiveTraits, playerNation,
  playerPotential, profile, record, renewalFitsClub, rosterIndex, turn, weeklyPlayerWages, weeklyStaffCost, weeklyWageShare } from './engine.mjs';
import { refillSeasonRosters } from './roster-seeding.mjs';
import { coachTraits } from './player-character.mjs';

function clearAgreements(career, id) {
  delete career.systems.pending[id];
  delete career.systems.negotiations[id];
  if (career.systems.loanMarket) delete career.systems.loanMarket[id];
}

export function releaseExpiredPlayer(career, player, state) {
  const contract = state.contract ?? player.sez_bit;
  if (!state.club || state.loan || state.retired || !contract || contract >= career.year) return false;
  releaseClubPlayer(career, player, state);
  if (state.signed) record(career, `${player.name} sözleşme bitiminde serbest kaldı.`);
  return true;
}

export function releaseClubPlayer(career, player, state) {
  Object.assign(state, { lastClub: state.club, club: 0, salary: 0, listed: true, freeSince: turn(career) });
  delete state.registrationPending;
  delete state.matchBonus;
  delete state.goalBonus;
  delete state.cupBonus;
  clearAgreements(career, player.id);
  career.players[player.id] = state;
  delete state.listingSource;
  delete state.clubListedAt;
  delete state.listedForWageRelief;
  delete state.relistAfter;
  delete state.transferListRequest;
}

export function closePlayerSeason(world, career) {
  const rosters = rosterIndex(world, career);
  const wages = weeklyPlayerWages(career, rosters);
  for (const player of careerPlayers(world, career)) {
    const state = profile(career, player);
    if (state.retired) continue;
    const age = ageAt(career, player);
    const traits = effectiveTraits(career, player);
    const roll = chance(career.systems.seed + player.id * 61 + career.year * 137);
    const wasClient = state.signed;
    const retirementAge = traits.includes(43) ? 37 : 34;
    const compulsoryAge = traits.includes(43) ? 48 : 46;
    const longTermFree = !wasClient && !state.club && state.freeSince != null && turn(career) - state.freeSince >= 104;
    if (age >= compulsoryAge || (longTermFree && age >= retirementAge - 4)
        || (!state.retirementPostponed && age >= retirementAge
        && roll < Math.min(0.85, (age - retirementAge + 1) * 0.075))) {
      Object.assign(state, { retired: true, signed: false, lastClub: state.club, club: 0, salary: 0, listed: false });
      delete state.loan;
      delete state.registrationPending;
      clearAgreements(career, player.id);
      if (wasClient) record(career, `${player.name} futbolu bıraktı.`);
    } else {
      const declineAge = traits.includes(43) ? 36 : 32;
      if (age >= declineAge) state.ability = Math.max(15, state.ability - 1 - Number(age >= declineAge + 5));
      const club = state.club && clubFor(world, state.club);
      if (club) {
        const staff = coachTraits(career, club);
        const affinityChange = Number(staff.includes(59)) * 2 - Number(traits.includes(47) && club.ulke !== playerNation(career, player)) * 3;
        if (affinityChange) state.clubAffinity = Math.max(-12, Math.min(12, (state.clubAffinity ?? 0) + affinityChange));
        if (!wasClient && state.trained === 0 && state.development?.year !== career.year - 1
            && age < 26 && state.ability < playerPotential(career, player) && roll < 0.50) {
          state.ability++;
        }
      }
      const contract = state.contract ?? player.sez_bit;
      if (club && !state.loan && contract && contract < career.year) {
        const depth = rosters.get(club.id)?.filter(teammate => !awaitingRegistration(career, teammate) && teammate.poz === player.poz
          && profile(career, teammate).ability > state.ability).length ?? 0;
        const regular = depth < ([1, 4, 4, 2][player.poz] ?? 2);
        const renewal = traits.includes(27) ? 0.40 : traits.includes(26) ? 0.88 : 0.72;
        const clubState = career.systems.clubRecords[club.id];
        const current = annualSalary(career, player);
        const steady = clubOperatingIncome(career, club) + career.systems.sponsors.reduce((total, deal) =>
          deal.type === 'club' && deal.target === club.id && deal.end - turn(career) >= 13 ? total + deal.weekly : total, 0);
        const salary = clubState?.recovery?.active ? Math.floor(current * 0.9) : current;
        const reducedPayroll = (wages.get(club.id) ?? 0) - weeklyWageShare(current) + weeklyWageShare(salary);
        const sustainable = !clubState?.recovery?.active || (steady * 0.95 >= reducedPayroll + weeklyStaffCost(clubState) + (clubState.contractSettlementWeekly ?? 0)
          || (regular && salary <= steady * 52 * 0.08 && reducedPayroll < wages.get(club.id)));
        if (sustainable && !wasClient && state.ability >= club.rep * 7 + 22 && renewalFitsClub(world, career, player, club)
            && roll < (regular ? renewal : renewal / 2)) {
          state.contract = career.year + (age < 29 ? 2 : 1);
          state.salary = salary;
          wages.set(club.id, reducedPayroll);
          state.renewedAt = turn(career);
        } else {
          wages.set(club.id, (wages.get(club.id) ?? 0) - weeklyWageShare(current));
          releaseExpiredPlayer(career, player, state);
        }
      }
    }
    if (career.players[player.id] || state.retired || state.club !== player.club || state.ability !== player.ca
        || state.contract != null || state.clubAffinity) {
      delete state.retirementPostponed;
      career.players[player.id] = state;
    }
  }
  refillSeasonRosters(world, career);
}
