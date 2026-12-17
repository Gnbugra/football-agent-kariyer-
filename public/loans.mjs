import { recordClubLoan, recordExistingClubLoans } from './club-season.mjs';
import { careerRules } from './career-rules.mjs';
import { releaseExpiredPlayer } from './player-lifecycle.mjs';
import {
  ageAt, affinity, annualSalary, availableForMatch, awaitingRegistration, canFundClubCommitment, canReleaseFromSquad,
  canReleaseRotationPlayer, clubBudget, clubCashForecast, clubFor, clubTransferPlan, eligibleTransfer, marketValue, playerFor, prefersReliefLoan, presidentClubId,
  profile, record, recruitmentFit, registerWaitingPlayers, rosterIndex, rounded, transferReason, transferWindow, turn, weeklyPlayerWages, weeklyWageShare,
} from './engine.mjs';

export const listedForLoan = (career, player) => Boolean(career.systems.loanMarket?.[player.id]);

export function loanListing(career, player) {
  const state = profile(career, player);
  if (!state.signed || state.retired || !state.club || state.loan) return 'Kiralık liste için temsil ettiğin ve sözleşmeli bir oyuncu gerekli.';
  if (!careerRules.canTalk(affinity(career, player))) return 'Önce oyuncunun Sana Bakışı 60’ı geçmeli.';
  const market = career.systems.loanMarket ??= {};
  if (market[player.id]?.agreement) return 'Kayıt bekleyen kiralamayı önce iptal et.';
  if (market[player.id]?.automatic) {
    market[player.id].automatic = false;
    record(career, `${player.name} için kiralık görüşmelerinin yönetimini üstlendin.`);
  } else if (market[player.id]) {
    delete market[player.id];
    record(career, `${player.name} kiralık listesinden çıkarıldı.`);
  } else {
    market[player.id] = { since: turn(career), offers: {} };
    record(career, `${player.name} için kulübü kiralık tekliflere açıldı.`);
  }
  return '';
}

export function loanOffers(world, career, player, { automatic = false, rosters } = {}) {
  const listing = career.systems.loanMarket?.[player.id];
  if (!listing || listing.agreement) return [];
  const state = profile(career, player);
  if (!state.club || state.loan || state.retired || career.systems.pending[player.id]) return [];
  const old = clubFor(world, state.club);
  rosters ??= rosterIndex(world, career);
  if (old && !canReleaseFromSquad(career, player, rosters.get(old.id) ?? [])) return [];
  const managed = automatic ? presidentClubId(career) : null;
  const salary = annualSalary(career, player);
  const market = marketValue(career, player);
  const wages = weeklyPlayerWages(career, rosters);
  const contract = state.contract ?? player.sez_bit;
  const preferredWeeks = ageAt(career, player) < 23 ? 26 : 20;
  const weeks = automatic && contract > 0
    ? Math.min(preferredWeeks, (contract - career.year + 1) * 52 - career.week + 1) : preferredWeeks;
  if (weeks < 8) return [];
  return world.clubs.filter(club => club.id > 0 && club.id !== old?.id && club.id !== managed && club.lig && club.rep > 0)
    .flatMap(club => {
      const existing = listing.offers?.[club.id];
      const roster = rosters.get(club.id) ?? [];
      if (!eligibleTransfer(world, career, player, club, roster)) return [];
      const { gap, vacancy, squadRole } = recruitmentFit(career, player, club, roster);
      if (gap < -3 || (automatic && (!clubTransferPlan(career, club, [...roster, player]).starters.has(player.id)
          || roster.filter(teammate => profile(career, teammate).loan).length >= 2))) return [];
      const budget = clubBudget(career, club);
      const fee = rounded(Math.min(budget * 0.06, market * 0.035));
      const wageShare = Math.max(10, Math.min(70, Math.floor(budget * 0.2 * 100 / Math.max(1000, salary))));
      const fit = 75 - Math.abs(gap - 3) + (vacancy ? 12 : 0) + (squadRole === 'İlk 11 adayı' ? 8 : 0)
        + ((player.id + club.id * 3 + career.week) % 11)
        + (automatic && club.ulke === old?.ulke ? 8 : 0);
      const terms = { club, fee, wageShare, weeks, fit, ...existing };
      return canAffordLoan(career, club, wages, salary, terms, !automatic) ? [terms] : [];
    }).sort((a, b) => b.fit - a.fit || a.club.id - b.club.id).slice(0, 5);
}

function canAffordLoan(career, club, wages, salary, offer, agency = true) {
  const upfront = offer.fee + (agency ? Math.round(offer.fee * 0.07) : 0);
  const weekly = weeklyWageShare(salary, offer.wageShare);
  return upfront + weekly * offer.weeks <= clubBudget(career, club) * 0.3
    && canFundClubCommitment(career, club, wages, upfront, weekly);
}

export function counterLoan(world, career, player, clubId, kind) {
  if (!['fee', 'wage', 'duration'].includes(kind)) return 'Geçersiz kiralık karşı teklif.';
  const offer = loanOffers(world, career, player).find(item => item.club.id === clubId);
  if (!offer || offer.countered) return 'Bu teklif için bir kez karşı teklif verebilirsin.';
  const wages = annualSalary(career, player);
  const result = {
    fee: rounded(offer.fee * (kind === 'fee' ? 1.15 : 1)),
    wageShare: Math.min(95, offer.wageShare + (kind === 'wage' ? 10 : 0)),
    weeks: kind === 'duration' ? 13 : offer.weeks,
  };
  if (!canAffordLoan(career, offer.club, weeklyPlayerWages(career, rosterIndex(world, career)), wages, result)) {
    return 'Kulüp bu kiralama koşullarını karşılayamıyor.';
  }
  const listing = career.systems.loanMarket[player.id];
  listing.offers[clubId] = { ...result, countered: true };
  record(career, `${offer.club.name}, ${player.name} için kiralık karşı teklifi kabul etti.`);
  return '';
}

function completeLoan(world, career, player, offer, automatic = false) {
  const state = profile(career, player);
  const parent = clubFor(world, state.club);
  const borrower = clubFor(world, offer.club);
  if (!parent || !borrower || borrower.id === parent.id || Boolean(state.signed) === automatic || state.loan || state.retired
      || career.systems.pending[player.id]
      || (offer.from != null && offer.from !== parent.id)) return 'Kiralama artık uygulanamıyor.';
  const cash = clubBudget(career, borrower);
  const rosters = rosterIndex(world, career);
  if (!canReleaseFromSquad(career, player, rosters.get(parent.id) ?? [])) return 'Gönderen kulüpte en az 11 kayıtlı oyuncu kalmalı.';
  if (automatic && (!availableForMatch(career, player) || !canReleaseRotationPlayer(career, parent, player, rosters.get(parent.id) ?? []))) {
    return 'Gönderen kulüp kadro rotasyonunu korumak için oyuncuyu kiralamıyor.';
  }
  if (!Number.isFinite(offer.fee) || offer.fee < 0 || !Number.isFinite(offer.wageShare)
      || offer.wageShare < 0 || offer.wageShare > 100 || !Number.isInteger(offer.weeks) || offer.weeks <= 0
      || !canAffordLoan(career, borrower, weeklyPlayerWages(career, rosters), annualSalary(career, player), offer, !automatic)
      || !eligibleTransfer(world, career, player, borrower, rosters.get(borrower.id) ?? [])) {
    return 'Kulübün bütçesi, kadro kotası veya kiralama koşulları geçersiz.';
  }
  const borrowerRoster = rosters.get(borrower.id) ?? [];
  const reason = transferReason(career, player, borrower, borrowerRoster);
  if (automatic && !clubTransferPlan(career, borrower, [...borrowerRoster, player]).starters.has(player.id)) {
    return 'Kiralayan kulüpte oyuncu için ilk 11 yolu bulunamadı.';
  }
  const parentCash = clubBudget(career, parent);
  const commission = automatic ? 0 : Math.round(offer.fee * 0.07);
  (career.systems.clubRecords[borrower.id] ??= {}).cash = cash - offer.fee - commission;
  (career.systems.clubRecords[parent.id] ??= {}).cash = parentCash + offer.fee;
  const start = turn(career);
  recordClubLoan(career, { pid: player.id, from: parent.id, to: borrower.id, fee: offer.fee,
    weeks: offer.weeks, reason: automatic ? { ...reason, squadRole: 'İlk 11 adayı' } : undefined }, parentCash, cash, start);
  state.loan = { club: parent.id, start, untilTurn: start + offer.weeks, wageShare: offer.wageShare };
  if (automatic) state.loan.automatic = true;
  state.club = borrower.id;
  delete state.registrationPending;
  state.withoutMinutes = 0;
  state.listed = false;
  delete state.listingSource;
  delete state.clubListedAt;
  delete state.listedForWageRelief;
  delete state.relistAfter;
  delete state.transferListRequest;
  career.players[player.id] = state;
  delete career.systems.negotiations[player.id];
  registerWaitingPlayers(world, career, parent.id);
  if (!automatic) {
    career.cash += commission;
    state.earnings = (state.earnings ?? 0) + commission;
  }
  delete career.systems.loanMarket[player.id];
  record(career, `${player.name} ${borrower.name} kulübüne ${offer.weeks} haftalığına kiralandı.`);
  return '';
}

export function acceptLoan(world, career, player, clubId) {
  if (!profile(career, player).signed || career.systems.pending[player.id]) return 'Oyuncu temsil edilmeli ve bekleyen bonservis anlaşması olmamalı.';
  const offer = loanOffers(world, career, player).find(item => item.club.id === clubId);
  if (!offer) return 'Geçerli kiralık teklif yok.';
  const terms = { club: offer.club.id, from: profile(career, player).club, fee: offer.fee,
    wageShare: offer.wageShare, weeks: offer.weeks };
  if (transferWindow(career.week)) return completeLoan(world, career, player, terms);
  career.systems.loanMarket[player.id].agreement = terms;
  record(career, `${player.name} için kiralık anlaşması sonraki kayıt dönemini bekliyor.`);
  return '';
}

function eligibleClubLoan(career, player, parent, wages) {
  const state = profile(career, player);
  return state.club && !state.signed && !state.loan && (!state.listed || (parent && (state.listedForWageRelief
    && career.systems.clubRecords[parent.id]?.recovery?.active || prefersReliefLoan(career, parent, player, wages))))
    && !career.systems.pending[player.id]
    && !awaitingRegistration(career, player) && availableForMatch(career, player)
    && (state.loanReturnAt == null || turn(career) - state.loanReturnAt >= 4);
}

function clubLoanListings(world, career, rosters, managed, wages) {
  const market = career.systems.loanMarket ??= {};
  for (const [id, listing] of Object.entries(market)) {
    if (listing.automatic && !listing.agreement
        && (turn(career) - listing.since >= 12 || career.players[id]?.loan)) delete market[id];
  }
  const active = new Set(career.systems.activeLeagues);
  const shortlist = [...rosters].flatMap(([clubId, players]) => {
    const club = clubFor(world, clubId);
    const recovery = career.systems.clubRecords[clubId]?.recovery?.active;
    if (!club || clubId === managed || (!recovery && !active.has(career.systems.divisions[clubId] ?? club.lig))) return [];
    const plan = clubTransferPlan(career, club, players);
    const needsMinutes = new Set(plan.youth.map(player => player.id));
    return players.filter(player => (!plan.starters.has(player.id) || recovery && profile(career, player).listedForWageRelief)
      && (ageAt(career, player) <= 23 || recovery && profile(career, player).listedForWageRelief)
      && profile(career, player).ability >= 52
      && eligibleClubLoan(career, player, club, wages) && !market[player.id]
      && canReleaseRotationPlayer(career, club, player, players))
      .map(player => ({ player, development: needsMinutes.has(player.id) }));
  });
  const seed = turn(career) * 13 + career.systems.seed;
  const sample = (pool, count) => Array.from({ length: Math.min(count, pool.length) },
    (_, index) => pool[(seed + index) % pool.length]);
  const development = sample(shortlist.filter(candidate => candidate.development), 4);
  const selected = [...development, ...sample(shortlist.filter(candidate => !development.includes(candidate)), 7 - development.length)];
  for (const { player } of selected) market[player.id] = { since: turn(career), offers: {}, automatic: true };
}

function completeClubLoans(world, career) {
  const now = turn(career);
  if (career.week % 2 !== 0 || career.systems.clubLoanMarketTurn === now) return;
  career.systems.clubLoanMarketTurn = now;
  const managed = presidentClubId(career);
  const rosters = rosterIndex(world, career);
  let wages = weeklyPlayerWages(career, rosters);
  clubLoanListings(world, career, rosters, managed, wages);
  const outgoing = new Map();
  for (const state of Object.values(career.players)) {
    if (state.loan) outgoing.set(state.loan.club, (outgoing.get(state.loan.club) ?? 0) + 1);
  }
  const candidates = Object.entries(career.systems.loanMarket)
    .filter(([, listing]) => listing.automatic && !listing.agreement)
    .sort((a, b) => a[1].since - b[1].since || Number(a[0]) - Number(b[0]));
  let completed = 0;
  for (const [id] of candidates) {
    const player = playerFor(world, career, Number(id));
    if (!player) continue;
    const parent = clubFor(world, profile(career, player).club);
    if (!parent || !eligibleClubLoan(career, player, parent, wages) || parent.id === managed || (outgoing.get(parent.id) ?? 0) >= 2
        || !canReleaseRotationPlayer(career, parent, player, rosters.get(parent.id) ?? [])) continue;
    const offer = loanOffers(world, career, player, { automatic: true, rosters }).find(terms =>
      !profile(career, player).listed || (career.systems.clubRecords[parent.id]?.recovery?.active
        && terms.wageShare >= 35) || clubCashForecast(career, parent, wages, -terms.fee,
        -weeklyWageShare(annualSalary(career, player), terms.wageShare)) >= 0);
    if (!offer || completeLoan(world, career, player, { ...offer, club: offer.club.id, from: parent.id }, true)) continue;
    outgoing.set(parent.id, (outgoing.get(parent.id) ?? 0) + 1);
    rosters.set(parent.id, rosters.get(parent.id).filter(teammate => teammate.id !== player.id));
    rosters.set(offer.club.id, [...(rosters.get(offer.club.id) ?? []), player]);
    wages = weeklyPlayerWages(career, rosters);
    if (++completed === 3) break;
  }
}

export function returnExpiredLoans(world, career, affiliatesOnly = false) {
  if (career.week === 1) recordExistingClubLoans(career);
  for (const [id, state] of Object.entries(career.players)) {
    const loan = state.loan;
    if (!loan) continue;
    const affiliateDue = loan.until != null && loan.until <= career.year;
    const generalDue = !affiliatesOnly && loan.untilTurn != null && loan.untilTurn <= turn(career);
    if (!affiliateDue && !generalDue) continue;
    const player = playerFor(world, career, Number(id));
    state.club = loan.club;
    delete state.loan;
    state.registrationPending = state.loanReturnAt = turn(career);
    record(career, `${player?.name ?? 'Oyuncu'} kiralıktan ana kulübüne döndü.`);
    if (player && !affiliatesOnly) releaseExpiredPlayer(career, player, state);
  }
}

export function processLoans(world, career) {
  returnExpiredLoans(world, career);
  if (!transferWindow(career.week)) {
    registerWaitingPlayers(world, career);
    return;
  }
  for (const [id, listing] of Object.entries(career.systems.loanMarket ?? {})) {
    if (!listing.agreement) continue;
    const player = playerFor(world, career, Number(id));
    if (!player) {
      delete career.systems.loanMarket[id];
      continue;
    }
    const failure = completeLoan(world, career, player, listing.agreement);
    if (failure) {
      delete listing.agreement;
      record(career, `${player.name} · ${failure}`);
    }
  }
  registerWaitingPlayers(world, career);
  completeClubLoans(world, career);
}
