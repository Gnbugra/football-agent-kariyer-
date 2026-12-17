import {
  ageAt, annualSalary, canReleaseRotationPlayer, clubBudget, clubFor, clubOperatingIncome, effectiveTraits,
  presidentClubId, profile, record, registerWaitingPlayers, transferWindow, turn, weeklyWageShare,
} from './engine.mjs';
import { releaseClubPlayer } from './player-lifecycle.mjs';
import { recordClubSettlement } from './club-season.mjs';

export function trackClubRecovery(career, club, state, sponsorIncome) {
  const income = clubOperatingIncome(career, club) + sponsorIncome;
  const payroll = state.weeklyPayroll + (state.contractSettlementWeekly ?? 0);
  const cash = clubBudget(career, club);
  const deficit = payroll - income;
  let plan = state.recovery;
  const stressed = deficit > Math.max(100, income * 0.10) && cash < deficit * 26;
  if (!plan && !stressed) return;
  plan = state.recovery ??= { streak: 0, stable: 0, active: false };
  plan.weeklyIncome = income;
  plan.weeklyGap = deficit;
  plan.streak = stressed ? plan.streak + 1 : 0;
  plan.stable = deficit <= 0 ? plan.stable + 1 : 0;
  if (plan.streak >= 4) plan.active = true;
  if (plan.stable >= 8) plan.active = false;
}

export function settleExceptionalContracts(world, career, rosters) {
  if (!transferWindow(career.week) || ![8, 30].includes(career.week)) return;
  for (const [id, roster] of rosters) {
    const club = clubFor(world, id);
    const state = career.systems.clubRecords[id];
    const plan = state?.recovery;
    if (!club || !plan?.active || plan.streak < 4 || plan.lastSettlement?.year === career.year && plan.lastSettlement.week === career.week || id === presidentClubId(career)) continue;
    if (plan.weeklyGap < Math.max(5000, plan.weeklyIncome * 0.3)) continue;
    const player = [...roster].sort((a, b) => annualSalary(career, b) - annualSalary(career, a))
      .find(player => {
        const profileState = profile(career, player);
        const wage = weeklyWageShare(annualSalary(career, player));
        const expiry = profileState.contract ?? player.sez_bit ?? career.year;
        return profileState.listingSource === 'club' && turn(career) - (profileState.clubListedAt ?? turn(career)) >= 2
          && !profileState.signed && !profileState.loan && !profileState.retired
          && !career.systems.pending[player.id] && !career.systems.loanMarket?.[player.id]?.agreement
          && ageAt(career, player) >= 23 && (expiry - career.year + 1) * 52 - career.week >= 18
          && wage >= Math.max(10000, plan.weeklyIncome * 0.15, plan.weeklyGap * 0.18)
          && canReleaseRotationPlayer(career, club, player, roster);
      });
    if (!player) continue;

    const playerState = profile(career, player);
    const wage = weeklyWageShare(annualSalary(career, player));
    // The guaranteed buyout is paid over the original remaining term, with three weeks upfront.
    const until = (profile(career, player).contract ?? player.sez_bit ?? career.year) - career.year;
    const remaining = (until + 1) * 52 - career.week;
    const upfront = wage * 3;
    const compensation = Math.round(remaining * wage * (effectiveTraits(career, player).includes(46) ? 0.75 : 0.60));
    const weekly = Math.floor((compensation - upfront) / remaining);
    const cash = clubBudget(career, club);
    const before = cash - plan.weeklyGap * 13;
    const after = cash - upfront - Math.max(0, plan.weeklyGap - wage + weekly) * 13;
    if (after <= before) continue;
    state.cash = cash - upfront;
    (state.contractSettlements ??= []).push({ remaining: compensation - upfront, weekly, weeks: remaining });
    state.contractSettlementWeekly = (state.contractSettlementWeekly ?? 0) + weekly;
    if (state.captain === player.id) delete state.captain;
    releaseClubPlayer(career, player, playerState);
    recordClubSettlement(career, club.id, cash, player.id, compensation, wage - weekly);
    plan.lastSettlement = { pid: player.id, compensation, weeklySaving: wage - weekly, year: career.year, week: career.week };
    plan.weeklyGap -= wage - weekly;
    rosters.set(id, roster.filter(teammate => teammate.id !== player.id));
    registerWaitingPlayers(world, career, id);
    record(career, `${club.name}, maaş yükünü azaltmak için ${player.name} ile tazminatlı ayrılık anlaşması yaptı.`);
  }
}
