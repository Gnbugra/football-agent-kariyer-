function clubSeason(career, club, openingCash) {
  const current = career.systems.clubSeasonCurrent ??= {};
  const report = current[club] ??= { payroll: 0, payrollWeeks: 0, sales: 0, saleIncome: 0,
    incomingLoans: 0, outgoingLoans: 0, loanFeesPaid: 0, loanFeesReceived: 0, loans: {}, graduates: [] };
  if (Number.isFinite(openingCash)) report.openingCash ??= openingCash;
  return report;
}

export function noteClubOpeningCash(career, club, cash) {
  clubSeason(career, club, cash);
}

export function recordClubPayroll(career, club, cash, payroll) {
  const report = clubSeason(career, club, cash);
  report.payroll += payroll;
  report.payrollWeeks++;
  report.weeklyPayroll = payroll;
}

export function recordClubSale(career, club, cash, fee) {
  const report = clubSeason(career, club, cash);
  report.sales++;
  report.saleIncome += fee;
}

export function recordClubSettlement(career, club, cash, pid, compensation, weeklySaving) {
  const report = clubSeason(career, club, cash);
  (report.settlements ??= []).push({ pid, compensation, weeklySaving });
}

function clubLoanRows(career, pid, from, to, start) {
  const key = [pid, from, to, start ?? 0].join('/');
  return [from, to].map(club => clubSeason(career, club).loans[key] ??= { pid, from, to, minutes: 0 });
}

export function recordClubLoan(career, deal, parentCash, borrowerCash, start) {
  const parent = clubSeason(career, deal.from, parentCash);
  const borrower = clubSeason(career, deal.to, borrowerCash);
  parent.outgoingLoans++;
  borrower.incomingLoans++;
  parent.loanFeesReceived += deal.fee;
  borrower.loanFeesPaid += deal.fee;
  clubLoanRows(career, deal.pid, deal.from, deal.to, start);
  const news = career.systems.clubLoanNews ??= [];
  news.unshift({ ...deal, year: career.year, week: career.week });
  if (news.length > 60) news.length = 60;
}

export function recordClubLoanMinutes(career, pid, minutes) {
  const state = career.players[pid];
  if (!state?.loan || minutes <= 0) return;
  for (const loan of clubLoanRows(career, pid, state.loan.club, state.club, state.loan.start)) loan.minutes += minutes;
}

export function recordAcademyGraduate(career, club, pid, cash) {
  clubSeason(career, club, cash).graduates.push(pid);
}

export function recordExistingClubLoans(career) {
  // A loan spanning two seasons still belongs in both reports, even with zero minutes.
  for (const [pid, state] of Object.entries(career.players)) {
    if (state.loan) clubLoanRows(career, Number(pid), state.loan.club, state.club, state.loan.start);
  }
}

export function archiveClubSeasons(career) {
  recordExistingClubLoans(career);
  const clubs = career.systems.clubSeasonCurrent ?? {};
  for (const [id, report] of Object.entries(clubs)) report.closingCash = career.systems.clubRecords[id]?.cash;
  const history = career.systems.clubSeasonHistory ??= [];
  history.unshift({ year: career.year, clubs });
  if (history.length > 5) history.length = 5;
  career.systems.clubSeasonCurrent = {};
}

export function payClubSettlements(state) {
  let total = 0;
  let nextWeekly = 0;
  const plans = state.contractSettlements ?? [];
  for (const plan of plans) {
    const payment = plan.weeks === 1 ? plan.remaining : plan.weekly;
    plan.remaining -= payment;
    plan.weeks--;
    total += payment;
    if (plan.weeks > 0) nextWeekly += plan.weeks === 1 ? plan.remaining : plan.weekly;
  }
  if (plans.length) {
    state.contractSettlements = plans.filter(plan => plan.weeks > 0);
    state.contractSettlementWeekly = nextWeekly;
  }
  return total;
}
