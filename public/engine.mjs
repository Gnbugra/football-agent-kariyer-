import { noteClubOpeningCash, recordClubSale } from './club-season.mjs';
import { defaultAgencyName, rivalAgencies } from './agency-catalog.mjs';
import { careerRules, matchRules } from './career-rules.mjs';
import { leagueFormat, marketPosition, nationalFormations, primarySchedule, selectLineup, splitSchedule } from './formats.mjs';
import { changeClubMorale } from './dressing-room.mjs';
import { normalizeFederationOffice } from './federation-office.mjs';

export const datasets = {
  Players2: 2026,
  Players25: 2025,
  Players24: 2024,
};

export const limits = {
  talk: careerRules.talkThreshold,
  transfer: careerRules.transferThreshold,
  ownership: careerRules.chairmanThreshold,
};
export const contactCost = 1800;
export const scoutCost = level => (level + 1) * 12000;
export const rounded = number => Math.round(number / 100) * 100;
const baseMarketValue = player => {
  const value = Number(player.value);
  return Number.isFinite(value) && value > 0 ? value : 10000;
};

function ageValueFactor(age) {
  const years = (start, end) => Math.max(0, Math.min(end, age) - start);
  return 0.96 ** years(28, 32) * 0.92 ** years(32, 36) * 0.88 ** years(36, Infinity);
}

export function marketValue(career, player) {
  const state = career.players[player.id];
  if (state?.retired) return 0;
  const base = baseMarketValue(player);
  const initialAbility = Number(player.ca) || 0;
  const ability = Number(state?.ability ?? initialAbility);
  const form = Number(state?.form ?? 70);
  const development = Number.isFinite(ability) ? Math.max(-40, Math.min(40, ability - initialAbility)) : 0;
  const currentForm = Number.isFinite(form) ? Math.max(35, Math.min(100, form)) : 70;
  const formFactor = 1 + (currentForm - 70) * 0.005;
  const weeksOut = Math.max(0, Number(state?.injuredUntil) - turn(career) || 0);
  const lastingLoss = Math.max(0, Math.min(4, Number(state?.lastingInjuryLoss) || 0));
  const medicalDiscount = Math.min(0.20, weeksOut * 0.02) + lastingLoss * 0.02;
  const currentAge = ageAt(career, player);
  const startingAge = Number(player.age ?? (datasets[career.dataset] - player.born));
  const aging = Number.isFinite(currentAge) && Number.isFinite(startingAge)
    ? ageValueFactor(Math.min(60, currentAge)) / ageValueFactor(Math.min(60, currentAge, startingAge)) : 1;
  return Math.max(Math.min(10000, Math.max(1, Math.round(base * 0.2))),
    Math.round(base * 1.07 ** development * formFactor * aging * (1 - medicalDiscount)));
}

const estimatedSalary = player => rounded(Math.max(1000,
  baseMarketValue(player) * 0.095 + (Math.max(0, (Number(player.ca) || 0) - 48) ** 2) * 750));

export function annualSalary(career, player) {
  const state = profile(career, player);
  if (!state.club || state.retired) return 0;
  return Math.max(0, Number(state.salary) || Number(player.maas) || estimatedSalary(player));
}

export const clubRoles = {
  assistants: ['Yardımcı antrenör', 16000, 380], physios: ['Fizyoterapist', 13000, 320],
  analysts: ['Analist', 12000, 300],
  coordinator: ['Transfer koordinatörü', 18000, 420],
};

export function weeklyWageShare(salary, percent = 100) {
  const share = Number(percent);
  return Math.round(Math.round(salary / 52) * (Number.isFinite(share) ? Math.min(100, Math.max(0, share)) : 100) / 100);
}

export function weeklyPlayerWages(career, rosters) {
  const wages = new Map();
  for (const [clubId, roster] of rosters) {
    for (const player of roster) {
      const salary = annualSalary(career, player);
      const total = weeklyWageShare(salary);
      const loan = profile(career, player).loan;
      const borrowed = weeklyWageShare(salary, loan?.wageShare);
      wages.set(clubId, (wages.get(clubId) ?? 0) + borrowed);
      if (loan) wages.set(loan.club, (wages.get(loan.club) ?? 0) + total - borrowed);
    }
  }
  return wages;
}

export function weeklyStaffCost(state) {
  return Object.entries(clubRoles).reduce((total, [role, [, , pay]]) => total + (state[role] ?? 0) * pay, 0)
    + (state.coach ?? 0) * 600;
}

export function clubOperatingIncome(career, club) {
  const state = career.systems.clubRecords[club.id] ?? {};
  const gate = state.weeklyProjectedGate ?? Math.round((state.lastGate ?? 0) * 0.4);
  return (state.weeklyMedia ?? 0) + (state.weeklyMembers ?? 0) + (state.weeklyCommercial ?? 0) + gate;
}

export function clubCashForecast(career, club, wages, upfront = 0, weeklyIncrease = 0) {
  const state = career.systems.clubRecords[club.id] ?? {};
  const sponsorReserve = career.systems.sponsors.reduce((total, deal) => deal.type === 'club' && deal.target === club.id
    ? total + deal.weekly * Math.max(0, Math.min(13, deal.end - turn(career))) : total, 0);
  const weeklyGap = (wages.get(club.id) ?? 0) + weeklyStaffCost(state) + (state.contractSettlementWeekly ?? 0) + (state.premium ?? 0) + weeklyIncrease
    - clubOperatingIncome(career, club);
  return clubBudget(career, club) - upfront - Math.max(0, 13 * weeklyGap - sponsorReserve);
}

export function canFundClubCommitment(career, club, wages, upfront, weeklyIncrease) {
  return clubCashForecast(career, club, wages, upfront, weeklyIncrease) >= 0;
}

export function prefersReliefLoan(career, club, player, wages) {
  const state = career.systems.clubRecords[club.id];
  if (state?.recovery?.active) return ageAt(career, player) <= 23;
  if (ageAt(career, player) > 23 || clubCashForecast(career, club, wages) >= 0) return false;
  return clubCashForecast(career, club, wages, -rounded(marketValue(career, player) * 0.035),
    -weeklyWageShare(annualSalary(career, player), 50)) >= 0;
}
const clubIndexes = new WeakMap();

export function clubFor(world, id) {
  if (!clubIndexes.has(world)) {
    clubIndexes.set(world, new Map(world.clubs.map(club => [club.id, club])));
  }
  return clubIndexes.get(world).get(id);
}

export const ageAt = (career, player) => player.born == null
  ? Number(player.age) + career.year - datasets[career.dataset] : career.year - player.born;

export const turn = career => (career.year - datasets[career.dataset]) * 52 + career.week;
export const transferWindow = week => week <= 8 || (week >= 26 && week <= 30);
export const shareWindow = week => careerRules.canBuyShares(week, transferWindow(week));

export function presidentClubId(career) {
  const eligible = id => careerRules.isChairman(career.holdings[id] ?? 0)
    && !career.systems.clubRecords[id]?.chairResigned;
  const saved = career.systems.chairClub;
  if (Object.hasOwn(career.systems, 'chairClub')) return saved && eligible(saved) ? saved : null;
  return Number(Object.keys(career.holdings).filter(eligible)
    .sort((a, b) => career.holdings[b] - career.holdings[a] || Number(a) - Number(b))[0]) || null;
}

export function setClubPresidency(career, club, action) {
  const current = presidentClubId(career);
  const state = career.systems.clubRecords[club.id] ??= {};
  if (action === 'resign') {
    if (current !== club.id) return 'Bu kulübün başkanı değilsin.';
    if (state.chairSince != null && turn(career) - state.chairSince < 4) return 'İstifa için göreve başladıktan sonra dört hafta geçmeli.';
    state.chairResigned = true;
    career.systems.chairClub = null;
    record(career, `${club.name} başkanlığından istifa ettin.`);
    return '';
  }
  if (current === club.id) return 'Zaten bu kulübün başkanısın.';
  if (current) return 'Önce mevcut kulüp başkanlığından istifa et.';
  if (!careerRules.isChairman(career.holdings[club.id] ?? 0)) return 'Başkanlık için en az %51 hisse gerekli.';
  state.chairResigned = false;
  state.chairSince = turn(career);
  career.systems.chairClub = club.id;
  record(career, `${club.name} başkanı oldun.`);
  return '';
}

export const chance = seed => matchRules.chance(seed);

export function careerSystems(seed) {
  return {
    seed, companies: [], staff: {}, sponsors: [], inbox: [], events: [],
    agencyName: defaultAgencyName, agencyFunds: {},
    federations: {}, influence: 0, elections: [], pending: {}, negotiations: {},
    transfers: [], clubRecords: {}, youth: [], scouting: {}, divisions: {},
    seasons: [], results: {}, accounts: [], activeLeagues: [1, 13, 55, 112],
  };
}

export function restoreCareer(saved) {
  const seed = saved.systems?.seed ?? (datasets[saved.dataset] * 1000 + saved.year);
  saved.systems = { ...careerSystems(seed), ...saved.systems };
  normalizeFederationOffice(saved);
  return saved;
}

export function newCareer(dataset = 'Players2', seed = Math.floor(Math.random() * 1000000000), difficulty = 'normal') {
  return {
    version: 1, dataset, year: datasets[dataset], week: 1, cash: 60000,
    respect: 10, scout: 1, players: {}, holdings: {}, facilities: {},
    systems: { ...careerSystems(seed), difficulty: difficulty === 'hard' ? 'hard' : 'normal' },
    logs: ['Ajansın açıldı. Oyuncu ağını kurmaya başlayabilirsin.'],
  };
}

export const careerPlayers = (world, career) => [...world[career.dataset], ...career.systems.youth];
export const playerFor = (world, career, id) => world[career.dataset].find(player => player.id === id)
  ?? career.systems.youth.find(player => player.id === id);

export function record(career, entry) {
  career.logs.unshift(`${career.year} · H${career.week} — ${entry}`);
  career.logs.length = Math.min(career.logs.length, 100);
}

const traitCache = new WeakMap();

export function playerTraits(player) {
  if (!traitCache.has(player)) {
    let traits = [];
    try {
      const parsed = JSON.parse(player.karakter ?? '[]');
      if (Array.isArray(parsed)) traits = parsed.filter(Number.isInteger);
    } catch (error) {
      // Older records may omit or misformat their character flags.
    }
    traitCache.set(player, traits);
  }
  return traitCache.get(player);
}

export function effectiveTraits(career, player) {
  const state = career.players[player.id];
  const removed = new Set(state?.traitsRemoved ?? []);
  return [...new Set([...playerTraits(player), ...(state?.traitsAdded ?? [])])]
    .filter(trait => !removed.has(trait));
}

export function playerPotential(career, player) {
  const ability = Number(player.ca) || 0;
  const ceiling = Math.max(ability, Number(player.pa) || ability);
  return ability + Math.floor((ceiling - ability) * (0.65 + chance(career.systems.seed + player.id) * 0.35));
}

export function profile(career, player) {
  return career.players[player.id] ?? {
    trust: 44 + (Math.abs(player.id) % 18), signed: false,
    club: player.club, ability: player.ca, trained: 0, lastContact: 0, lastContactYear: 0,
  };
}

export function playerNation(career, player) {
  return profile(career, player).nation ?? player.nat;
}

export { rivalAgencies };

export function playerAgency(career, player) {
  const state = profile(career, player);
  if (state.signed || state.retired || state.rival === -1) return -1;
  if (rivalAgencies[state.rival]) return state.rival;
  const seed = career.systems.seed + player.id * 2.71;
  const quality = Math.max(0, Math.min(1, ((Number(player.ca) || 0) - 53) / 30));
  if (chance(seed) >= 0.47 + quality * 0.35) return -1;
  const tier = chance(seed + 47);
  const position = chance(seed + 13.41);
  if (tier < 0.35 + quality * 0.48) return Math.floor(position * 25);
  if (tier < 0.78 + quality * 0.30) return 25 + Math.floor(position * 26);
  return 51 + Math.floor(position * (rivalAgencies.length - 51));
}

export function rivalFunds(career, agency) {
  const initial = Math.round(500000 + (1 - agency / rivalAgencies.length) ** 2.4 * 85000000);
  return career.systems.agencyFunds?.[agency] ?? initial;
}

export function creditRival(career, agency, amount) {
  if (!rivalAgencies[agency] || !amount) return;
  const funds = career.systems.agencyFunds ??= {};
  funds[agency] = rivalFunds(career, agency) + amount;
}

export function signingTerms(career, player) {
  const club = profile(career, player).club > 0;
  const agency = playerAgency(career, player) >= 0;
  return {
    minimum: careerRules.signingThreshold(ageAt(career, player), club, agency),
    compensation: agency ? Math.max(500, rounded(marketValue(career, player) * 0.0025)) : 0,
  };
}

export function affinity(career, player) {
  return profile(career, player).trust + Math.floor(career.respect / 3) + (career.systems.personalAssets?.education ?? 0);
}

export function talkToPlayer(career, player) {
  const state = profile(career, player);
  if (state.retired) return 'Oyuncu futbola veda etti.';
  if (!careerRules.canTalk(affinity(career, player))) return 'Konuşmak için Sana Bakışı 60’ı geçmeli.';
  if (!state.introduced) {
    state.introduced = true;
    career.players[player.id] = state;
    record(career, `${player.name} ile ilk görüşmeyi yaptın.`);
  }
  return '';
}

export function contact(career, player) {
  const state = profile(career, player);
  if (state.lastContact === career.week && state.lastContactYear === career.year) {
    return 'Bu oyuncuyla bu hafta zaten iletişim kurdun.';
  }
  if (career.cash < contactCost) return 'İlişki yatırımı için yeterli bütçe yok.';
  career.cash -= contactCost;
  state.trust += 12 + career.scout;
  state.lastContact = career.week;
  state.lastContactYear = career.year;
  career.players[player.id] = state;
  record(career, `${player.name} ile ilişki güçlendi.`);
  return '';
}

export function sign(career, player) {
  const state = profile(career, player);
  if (state.signed) return 'Oyuncu zaten portföyünde.';
  if (state.retired) return 'Oyuncu futbola veda etti.';
  const terms = signingTerms(career, player);
  if (affinity(career, player) < terms.minimum) return `Temsil için Sana Bakışı en az ${terms.minimum} olmalı.`;
  if (career.cash < terms.compensation) return 'Mevcut ajansa ödenecek tazminat için yeterli bütçe yok.';
  career.cash -= terms.compensation;
  creditRival(career, playerAgency(career, player), terms.compensation);
  state.signed = true;
  state.rival = -1;
  state.agencyChangedAt = turn(career);
  delete state.representationWarning;
  career.players[player.id] = state;
  career.respect += 2;
  record(career, `${player.name} ajansınla temsil sözleşmesi imzaladı.`);
  return '';
}

export function rosterIndex(world, career) {
  const rosters = new Map();
  for (const player of careerPlayers(world, career)) {
    const state = career.players[player.id];
    const club = state?.club ?? player.club;
    if (!club || state?.retired) continue;
    if (!rosters.has(club)) rosters.set(club, []);
    rosters.get(club).push(player);
  }
  return rosters;
}

export const divisionFor = (career, club) => career.systems.divisions[club.id] ?? club.lig;
export function leagueReputation(career, league) {
  const investment = Object.values(career.systems.federations).find(state => state.leagueCountry === league.ulke);
  return Math.min(10, (Number(league.rep) || 0) + (investment?.reputation ?? 0));
}
export const clubBudget = (career, club) => career.systems.clubRecords[club.id]?.cash
  ?? Math.max(Number(club.butce) || 0, 250000 * (Number(club.rep) || 1) ** 3);

export function renewalFitsClub(world, career, player, club) {
  const league = world.ligs.find(item => item.id === divisionFor(career, club));
  const reputation = league ? leagueReputation(career, league) : 0;
  const maximum = 44 + (Number(club.rep) || 1) * 7 + reputation * 2;
  return profile(career, player).ability <= maximum;
}

export const awaitingRegistration = (career, player) => career.players[player.id]?.registrationPending != null;

export function availableForMatch(career, player) {
  const state = profile(career, player);
  const week = turn(career);
  return !state.retired && (state.injuredUntil ?? 0) <= week && (state.suspendedUntil ?? 0) <= week;
}

export function registerWaitingPlayers(world, career, clubId) {
  const waiting = Object.entries(career.players)
    .filter(([, state]) => state.registrationPending != null && state.club && !state.retired
      && (clubId == null || state.club === clubId))
    .sort(([idA, a], [idB, b]) => a.registrationPending - b.registrationPending || Number(idA) - Number(idB));
  if (!waiting.length) return;
  const rosters = rosterIndex(world, career);
  for (const [id, state] of waiting) {
    const club = clubFor(world, state.club);
    const player = playerFor(world, career, Number(id));
    if (!club || !player || !eligibleTransfer(world, career, player, club, rosters.get(club.id))) continue;
    delete state.registrationPending;
    if (state.signed) record(career, `${player.name}, ${club.name} kadrosuna kaydedildi.`);
  }
}

export function canReleaseFromSquad(career, player, roster) {
  return awaitingRegistration(career, player)
    || roster.filter(teammate => teammate.id !== player.id && !awaitingRegistration(career, teammate)).length >= 11;
}

export function eligibleTransfer(world, career, player, club, roster, nationality = playerNation(career, player)) {
  const league = world.ligs.find(item => item.id === divisionFor(career, club));
  const rivals = (roster ?? rosterIndex(world, career).get(club.id) ?? [])
    .filter(teammate => teammate.id !== player.id && !awaitingRegistration(career, teammate));
  const foreignLimit = Number(league?.ysinir) || 0;
  const foreignPlayer = nationality !== club.ulke;
  const foreignCount = foreignLimit > 0 && foreignPlayer && rivals.length < 35
    ? rivals.filter(item => playerNation(career, item) !== club.ulke).length : 0;
  return careerRules.hasSquadSpace(rivals.length, 35, foreignPlayer, foreignCount, foreignLimit);
}

const starterSlots = [1, 4, 4, 2];

export function rotationReserve(career, club, position) {
  const formation = career.systems.clubRecords[club.id]?.formation;
  return (nationalFormations[formation]?.[position] ?? starterSlots[position] ?? 2) + 1;
}

function retainedPlayer(career, player) {
  return !awaitingRegistration(career, player) && !career.systems.pending[player.id]
    && !career.systems.loanMarket?.[player.id]?.agreement;
}

export function canReleaseRotationPlayer(career, club, player, roster) {
  const cover = roster.filter(teammate => teammate.id !== player.id && retainedPlayer(career, teammate));
  const positionCover = cover.filter(teammate => teammate.poz === player.poz);
  const role = marketPosition(player);
  return cover.length >= 18
    && positionCover.length >= rotationReserve(career, club, player.poz)
    && (role === player.poz || positionCover.some(teammate => marketPosition(teammate) === role))
    && (!availableForMatch(career, player) || (positionCover.some(teammate => availableForMatch(career, teammate))
      && cover.filter(teammate => availableForMatch(career, teammate)).length >= 14));
}

export const transferStrategies = { normal: 'Normal', young: 'Genç', cheap: 'Ucuz', expensive: 'Pahalı' };
const recruitmentRating = (career, player) => profile(career, player).ability * 0.86
  + playerPotential(career, player) * 0.14;

export function clubTransferPlan(career, club, roster) {
  const retained = roster.filter(player => retainedPlayer(career, player));
  const ratings = Object.fromEntries(retained.map(player => [player.id, recruitmentRating(career, player)]));
  const ranked = retained.sort((a, b) => ratings[b.id] - ratings[a.id] || a.id - b.id);
  const { formation, players } = selectLineup(ranked, ratings, career.systems.clubRecords[club.id]?.formation, club.id);
  const starters = new Set(players.map(player => player.id));
  const positions = [0, 1, 2, 3, 'lb', 'rb'].map(role => {
    const depth = ranked.filter(player => player.poz === role || marketPosition(player) === role);
    const target = typeof role === 'number' ? nationalFormations[formation][role] + 1 : 2;
    return { role, count: depth.length, target, rotation: depth.filter(player => !starters.has(player.id)).slice(0, 1) };
  });
  const youth = ranked.filter(player => ageAt(career, player) <= 23
    && playerPotential(career, player) - profile(career, player).ability >= 8 && !starters.has(player.id)
    && (profile(career, player).withoutMinutes ?? 0) >= 4
    && !profile(career, player).loan);
  return { formation, positions, starters, youth };
}

export function recruitmentFit(career, player, club, roster) {
  const role = marketPosition(player);
  const peers = roster.filter(item => item.poz === player.poz && retainedPlayer(career, item)
    && (role === player.poz || marketPosition(item) === role))
    .map(item => recruitmentRating(career, item)).sort((a, b) => b - a);
  const formation = career.systems.clubRecords[club.id]?.formation;
  const places = role !== player.poz ? 1 : nationalFormations[formation]?.[player.poz] ?? starterSlots[player.poz] ?? 2;
  const starter = peers[places - 1];
  const rating = recruitmentRating(career, player);
  const baseline = Math.max(Number(club.rep) * 7 + 24, starter ?? 0);
  const squadRole = starter == null || rating >= starter ? 'İlk 11 adayı'
    : rating >= starter - 6 ? 'Rotasyon adayı' : 'Süre bulması zor';
  return { gap: rating - baseline, vacancy: starter == null, squadRole, role };
}

export function transferReason(career, player, destination, roster) {
  const { role, vacancy, squadRole } = recruitmentFit(career, player, destination, roster);
  const state = profile(career, player);
  return { role, vacancy, squadRole, withoutMinutes: state.withoutMinutes || 0,
    ...(state.listedForWageRelief ? { wageRelief: true } : {}) };
}

function transferBlocked(career, state) {
  return state.loan || state.retired
    || (!state.listed && state.lastTransfer != null && turn(career) - state.lastTransfer < 8);
}

export const transferMedicalHold = (career, player) => (profile(career, player).injuredUntil ?? 0) - turn(career) >= 4;

function affordableTransfer(career, club, offer, wages) {
  if ([offer.fee, offer.commission, offer.salary, offer.bonus].some(amount => !Number.isFinite(amount) || amount < 0)) return false;
  const budget = clubBudget(career, club);
  return offer.fee + offer.commission + offer.salary + offer.bonus <= budget
    && offer.salary <= budget * 0.34
    && canFundClubCommitment(career, club, wages(), offer.fee + offer.commission,
      Math.round(offer.salary / 52) + offer.bonus);
}

export function offers(world, career, player, onlyClub, rosters = rosterIndex(world, career), currentWages) {
  const state = profile(career, player);
  if (transferBlocked(career, state) || transferMedicalHold(career, player) || career.systems.loanMarket?.[player.id]?.agreement) return [];
  const old = clubFor(world, state.club);
  if (old && !canReleaseFromSquad(career, player, rosters.get(old.id) ?? [])) return [];
  const value = marketValue(career, player);
  const referenceSalary = estimatedSalary(player);
  const currentSalary = annualSalary(career, player);
  const salaryDemand = effectiveTraits(career, player).includes(46) ? 1.15 : 1;
  const wageRelief = state.listedForWageRelief && old && career.systems.clubRecords[old.id]?.recovery?.active;
  const minimumSalary = rounded(old ? Math.max(referenceSalary * 0.65,
    currentSalary * (state.listed ? 0.72 : 0.85)) * salaryDemand : referenceSalary * 0.65 * salaryDemand);
  const targetSalary = rounded(old ? Math.max(minimumSalary, Math.min(currentSalary * 1.07,
    Math.max(minimumSalary, referenceSalary * 1.55))) : referenceSalary);
  const age = ageAt(career, player);
  let wageBill = currentWages;
  const wages = () => wageBill ??= weeklyPlayerWages(career, rosters);
  return (onlyClub ? [onlyClub] : world.clubs)
    .filter(club => club.id !== state.club && club.id > 0 && club.lig && club.rep > 0)
    .filter(club => eligibleTransfer(world, career, player, club, rosters.get(club.id) ?? []))
    .flatMap(club => {
      const quality = Number(club.rep);
      const budget = clubBudget(career, club);
      if (minimumSalary > budget * 0.34) return [];
      if (!renewalFitsClub(world, career, player, club)) return [];
      const { gap, vacancy, squadRole } = recruitmentFit(career, player, club, rosters.get(club.id) ?? []);
      if (gap < (state.listed ? -3 : age <= 22 ? -8 : -5)) return [];
      const analytics = career.systems.clubRecords[club.id]?.analytics ?? (Number(club.analytics) || 0);
      const yearsLeft = (state.contract ?? player.sez_bit ?? career.year + 2) - career.year;
      const price = wageRelief ? 0.52 : state.listed ? 0.68 : yearsLeft <= 0 ? 0.75 : 0.90;
      const demand = Math.max(0, Math.min(0.16, gap * 0.008));
      const fee = old ? rounded(value * (price + demand)) : 0;
      const commission = rounded(fee * 0.07);
      const league = world.ligs.find(league => league.id === divisionFor(career, club));
      const wageBoost = league ? Math.max(0, leagueReputation(career, league) - league.rep) * 0.035 : 0;
      const salary = rounded(Math.min(targetSalary * salaryDemand * (1 + wageBoost), budget * 0.34, (budget - fee - commission) / 1.02));
      if (salary < minimumSalary) return [];
      const youthFit = age <= 21 ? (squadRole === 'İlk 11 adayı' ? 8 : squadRole === 'Süre bulması zor' ? -10 : 0) : 0;
      const fit = Math.min(18, gap) * 1.6 + (vacancy ? 7 : 0) + youthFit + analytics * 0.8
        - (old ? Math.abs(quality - old.rep - 0.5) * 9 : 0)
        + (club.ulke === old?.ulke ? 7 : 0) + (club.ulke === playerNation(career, player) ? 5 : 0)
        + chance(career.systems.seed + club.id * 31 + player.id * 7 + career.week) * 6;
      const offer = { club, from: state.club, fee, salary, fit, vacancy, squadRole,
        bonus: Math.max(100, rounded(salary * 0.02)), commission };
      return affordableTransfer(career, club, offer, wages) ? [offer] : [];
    })
    .sort((a, b) => b.fit - a.fit || a.club.id - b.club.id)
    .slice(0, 5);
}

export function transferPriority(career, player, offer) {
  const strategy = career.systems.clubRecords[offer.club.id]?.strategy;
  const costShare = (offer.fee + offer.salary) / Math.max(1, clubBudget(career, offer.club));
  if (strategy === 'young') return offer.fit + (25 - ageAt(career, player)) * 2;
  if (strategy === 'cheap') return offer.fit - costShare * 24;
  if (strategy === 'expensive') return offer.fit + costShare * 16 + (profile(career, player).ability - 60) * 0.65;
  return offer.fit;
}

export function negotiatedOffer(world, career, player, clubId, freshOffer) {
  const state = profile(career, player);
  if (transferBlocked(career, state) || transferMedicalHold(career, player) || career.systems.loanMarket?.[player.id]?.agreement) return undefined;
  const buyer = clubFor(world, clubId);
  if (!buyer || buyer.id === state.club) return undefined;
  if (state.club && clubFor(world, state.club)
      && !canReleaseFromSquad(career, player, rosterIndex(world, career).get(state.club) ?? [])) return undefined;
  if (!renewalFitsClub(world, career, player, buyer)) return undefined;
  const saved = career.systems.negotiations[player.id]?.[clubId];
  const currentValue = saved?.marketValueAtQuote && marketValue(career, player);
  if (saved && (state.club || saved.fee === 0) && (saved.from == null || saved.from === state.club)
      && (!currentValue || Math.abs(currentValue / saved.marketValueAtQuote - 1) < 0.10)
      && affordableTransfer(career, buyer, saved, () => weeklyPlayerWages(career, rosterIndex(world, career)))
      && eligibleTransfer(world, career, player, buyer)) return saved;
  if (freshOffer) return freshOffer;
  if (careerRules.canRecommend(career.systems.clubRecords[clubId]?.relation ?? 0)) {
    return offers(world, career, player, buyer)[0];
  }
  return offers(world, career, player).find(item => item.club.id === clubId);
}

export function counterOffer(world, career, player, clubId, raise) {
  if (career.systems.pending[player.id]) return 'Önce bekleyen transferi iptal etmelisin.';
  if (!profile(career, player).signed || !careerRules.canDiscussTransfer(affinity(career, player))) return 'Oyuncu transfer görüşmesine hazır değil.';
  const offer = negotiatedOffer(world, career, player, clubId);
  if (!offer || offer.countered) return 'Bu teklif için bir kez karşı teklif verebilirsin.';
  if (!['fee', 'salary'].includes(raise) || (raise === 'fee' && !offer.fee)) return 'Geçersiz karşı teklif.';
  const fee = rounded(offer.fee * (raise === 'fee' ? 1.12 : 1));
  const salary = rounded(offer.salary * (raise === 'salary' ? 1.15 : 1));
  const counter = { ...offer, fee, salary, commission: rounded(fee * 0.07), countered: true,
    marketValueAtQuote: marketValue(career, player) };
  if (!affordableTransfer(career, offer.club, counter, () => weeklyPlayerWages(career, rosterIndex(world, career)))) {
    return 'Kulüp bütçesi karşı teklifi karşılamıyor.';
  }
  const negotiations = career.systems.negotiations[player.id] ??= {};
  negotiations[clubId] = counter;
  record(career, `${offer.club.name}, ${player.name} için karşı teklifi kabul etti.`);
  return '';
}

export function transfer(world, career, player, clubId) {
  const state = profile(career, player);
  if (!state.signed || state.retired) return 'Önce temsil sözleşmesi imzalamalısın.';
  if (state.loan || career.systems.loanMarket?.[player.id]?.agreement) return 'Oyuncunun mevcut kiralama anlaşması bitmeli.';
  if (!careerRules.canDiscussTransfer(affinity(career, player))) return 'Transfer görüşmesi için Sana Bakışı 100’ü geçmeli.';
  if (career.systems.pending[player.id]) return 'Bu oyuncunun bekleyen bir transferi var.';
  if (transferBlocked(career, state)) return 'Oyuncu yakın zamanda transfer oldu.';
  const offer = negotiatedOffer(world, career, player, clubId);
  if (!offer) return 'Bu kulübün geçerli bir teklifi yok.';
  if (!transferWindow(career.week)) {
    career.systems.pending[player.id] = offer;
    record(career, `${player.name} için ${offer.club.name} transferi gelecek kayıt dönemine alındı.`);
    return '';
  }
  return completeTransfer(world, career, player, offer);
}

export function completeTransfer(world, career, player, offer, agency = true, { roster, wages, background = false, automatic = false } = {}) {
  const state = profile(career, player);
  if (transferMedicalHold(career, player)) return 'Transfer iptal edildi. Oyuncu sakatlığı nedeniyle sağlık kontrolünü geçemedi.';
  const buyer = clubFor(world, offer.club.id);
  if (!buyer || buyer.id === state.club || transferBlocked(career, state) || (!state.club && offer.fee !== 0)
      || (offer.from != null && offer.from !== state.club)) return 'Transfer artık geçerli değil.';
  if (!renewalFitsClub(world, career, player, buyer)) return 'Kulübün itibarı oyuncunun seviyesine göre düşük kaldığı için oyuncu transferi kabul etmiyor.';
  const old = clubFor(world, state.club);
  const rosters = old || !roster || !wages ? rosterIndex(world, career) : null;
  const sellerSquad = old && (rosters.get(old.id) ?? []);
  const firstWeek = career.week <= 8 ? 1 : 26;
  const window = turn(career) - career.week + firstWeek;
  const recorded = old && career.systems.clubRecords[old.id]?.outgoingTransfers;
  const departures = old && (recorded?.window === window ? recorded.count
    : career.systems.transfers.filter(deal => deal.from === old.id
      && deal.year === career.year && deal.week >= firstWeek).length);
  if (!affordableTransfer(career, buyer, offer, () => wages ?? weeklyPlayerWages(career, rosters))
      || !eligibleTransfer(world, career, player, buyer, roster ?? rosters?.get(buyer.id) ?? [])) {
    return 'Kulübün bütçesi, maaş rezervi veya kadro kotası yetersiz.';
  }
  if (old && !canReleaseFromSquad(career, player, sellerSquad)) {
    return 'Gönderen kulüpte en az 11 kayıtlı oyuncu kalmalı.';
  }
  if (old && automatic) {
    if (presidentClubId(career) === old.id || departures >= 3 || !canReleaseRotationPlayer(career, old, player, sellerSquad)) {
      return 'Gönderen kulüp kadro rotasyonunu korumak için bu transferi kabul etmiyor.';
    }
  }
  const oldLeague = old && world.ligs.find(league => league.id === divisionFor(career, old));
  const newLeague = world.ligs.find(league => league.id === divisionFor(career, buyer));
  const promoted = (newLeague?.rep ?? 0) > (oldLeague?.rep ?? 0)
    || (newLeague?.ulke === oldLeague?.ulke && newLeague?.seviye < oldLeague?.seviye);
  const reason = automatic && !background ? transferReason(career, player, buyer, roster ?? rosters?.get(buyer.id) ?? []) : undefined;
  const buyerCash = clubBudget(career, buyer);
  const sellerCash = old && clubBudget(career, old);
  if (!background) noteClubOpeningCash(career, buyer.id, buyerCash);
  const rival = agency ? -1 : playerAgency(career, player);
  (career.systems.clubRecords[buyer.id] ??= {}).cash = buyerCash - offer.fee - (agency || rival >= 0 ? offer.commission : 0);
  if (old) {
    const club = career.systems.clubRecords[old.id] ??= {};
    recordClubSale(career, old.id, sellerCash, offer.fee);
    club.cash = sellerCash + offer.fee;
    if (transferWindow(career.week)) club.outgoingTransfers = { window, count: departures + 1 };
    if (club.captain === player.id || !state.listed && state.ability >= old.rep * 7 + 34) {
      changeClubMorale(career, old.id, -4);
    }
    if (club.captain === player.id) delete club.captain;
  }
  Object.assign(state, { club: buyer.id, lastTransfer: turn(career), salary: offer.salary,
    contract: career.year + 3, matchBonus: offer.bonus, goalBonus: rounded(offer.bonus * 1.5),
    cupBonus: rounded(offer.bonus * 5), withoutMinutes: 0, listed: false });
  delete state.freeSince;
  delete state.registrationPending;
  delete state.listingSource;
  delete state.clubListedAt;
  delete state.listedForWageRelief;
  delete state.relistAfter;
  delete state.transferListRequest;
  career.players[player.id] = state;
  delete career.systems.negotiations[player.id];
  if (old) registerWaitingPlayers(world, career, old.id);
  if (career.systems.loanMarket) delete career.systems.loanMarket[player.id];
  if (agency) {
    career.cash += offer.commission;
    career.respect += promoted ? 5 : 1;
    state.earnings = (state.earnings ?? 0) + offer.commission;
  } else {
    creditRival(career, rival, offer.commission);
  }
  if (!background) {
    career.systems.transfers.unshift({ pid: player.id, from: old?.id, to: buyer.id, fee: offer.fee, year: career.year, week: career.week, reason });
    career.systems.transfers.length = Math.min(120, career.systems.transfers.length);
    record(career, `${player.name}, ${buyer.name} kulübüne transfer oldu.`);
  }
  return '';
}

export function buyShares(career, club, base = shareCost(club)) {
  const shares = career.holdings[club.id] ?? 0;
  if (!shareWindow(career.week)) return 'Hisse alımı 2.–19. haftalarda, transfer dönemi dışında yapılabilir.';
  if (shares >= 10000) return 'Kulübün tüm hisselerine sahipsin.';
  const quantity = Math.min(1000, 10000 - shares);
  const chairman = !careerRules.isChairman(shares) && careerRules.isChairman(shares + quantity);
  const current = presidentClubId(career);
  if (chairman && current && current !== club.id) return 'İkinci kulüpte başkanlık için önce mevcut görevinden istifa et.';
  const cost = careerRules.sharePurchasePrice(base, quantity);
  if (career.cash < cost) return 'Hisse alımı için yeterli bütçe yok.';
  career.cash -= cost;
  career.holdings[club.id] = shares + quantity;
  if (chairman) {
    const state = career.systems.clubRecords[club.id] ??= {};
    state.chairResigned = false;
    state.chairSince = turn(career);
    career.systems.chairClub = club.id;
  }
  record(career, chairman ? `${club.name} başkanı oldun.` : `${club.name} hissesi satın aldın.`);
  return '';
}

export const shareCost = club => Math.max(2500, Number(club.rep) ** 3 * 4200 || 0);

export function upgrade(career, club) {
  if (presidentClubId(career) !== club.id) return 'Bu karar için kulüp başkanı olmalısın.';
  const level = career.facilities[club.id] ?? 0;
  const cost = 20000 * (level + 1);
  if (career.cash < cost) return 'Tesis yatırımı için yeterli bütçe yok.';
  career.cash -= cost;
  career.facilities[club.id] = level + 1;
  record(career, `${club.name} tesislerini geliştirdin.`);
  return '';
}

export function nextWeek(world, career) {
  const squad = careerPlayers(world, career).filter(player => career.players[player.id]?.signed);
  const income = squad.reduce((total, player) => {
    return total + Math.round(annualSalary(career, player) * 0.025 / 52);
  }, 0);
  career.cash += income - 300 - career.scout * 100;
  career.week += 1;
  if (career.week > 52) {
    career.week = 1;
    career.year += 1;
  }
  return income;
}

export function matchGoals(home, away, year, week) {
  const values = [home.id, away.id, Number(home.rep) || 0, Number(away.rep) || 0, year, week];
  return [
    matchRules.projectedLeagueGoals(...values, true),
    matchRules.projectedLeagueGoals(...values, false),
  ];
}

// Club identity and the source league codes match the domestic league records.
const verifiedClubDivisions = [
  [39, 'USA', [3429, 3431, 3432, 3444, 6196, 6219, 6220]],
  [68, 'DEN', [3852]],
  [95, 'AUS', [4347]],
];

export function repairClubDivisions(world, career) {
  if (career.week !== 1) return;
  for (const [leagueId, country, clubs] of verifiedClubDivisions) {
    if (Object.keys(career.systems.results[leagueId] ?? {}).length
        || !world.ligs.some(league => league.id === leagueId && league.ulke === country)) continue;
    for (const id of clubs) {
      const club = clubFor(world, id);
      if (club?.lig === 0 && career.systems.divisions[id] == null) career.systems.divisions[id] = leagueId;
    }
  }
}

export function scheduleLeagueMode(career, id) {
  const pending = career.systems.leagueModesNext ??= {};
  const active = career.systems.activeLeagues.includes(id);
  if (Object.hasOwn(pending, id)) delete pending[id];
  else pending[id] = !active;
}

export function applyLeagueModes(career) {
  const active = new Set(career.systems.activeLeagues);
  for (const [id, detailed] of Object.entries(career.systems.leagueModesNext ?? {})) {
    if (detailed) active.add(Number(id));
    else active.delete(Number(id));
  }
  career.systems.activeLeagues = [...active];
  delete career.systems.leagueModesNext;
}

const standingOrder = (a, b) => b.points - a.points
  || (b.scored - b.conceded) - (a.scored - a.conceded)
  || b.scored - a.scored || a.club.name.localeCompare(b.club.name, 'tr');

export function leagueSeason(world, leagueId, year, currentWeek, career, includeFuture = false, onMissing) {
  const teams = world.clubs.filter(club => club.id > 0 && (career ? divisionFor(career, club) : club.lig) === leagueId);
  const format = leagueFormat(world.ligs.find(league => league.id === leagueId));
  const standings = new Map(teams.map(club => [club.id, {
    club, played: 0, wins: 0, draws: 0, losses: 0, scored: 0, conceded: 0, points: 0,
  }]));
  const rounds = primarySchedule(teams, format);
  const round = Math.max(0, currentWeek - 1);
  const fixtures = [];
  const phases = {};
  let matches = [];
  let completed = 0;
  let groups = null;
  const savedRounds = career?.systems.results[leagueId];
  const resultsOnly = Boolean(savedRounds || career?.systems.activeLeagues.includes(leagueId));
  let missing = false;
  const cycle = format.phases ? Math.ceil(rounds.length / 2) : 0;
  function play(schedule, offset) {
    for (let index = 0; index < schedule.length && index + offset < 52; index++) {
      const week = index + offset + 1;
      const pairs = schedule[index];
      if (week > round) {
        if (includeFuture && week === round + 1) {
          fixtures.push(...pairs.map(([home, away]) => ({ home, away, week })));
        }
        break;
      }
      const current = [];
      for (const [home, away] of pairs) {
        const saved = savedRounds?.[week]?.[home.id];
        if (resultsOnly && !saved && !onMissing) {
          missing = true;
          continue;
        }
        const [homeGoals, awayGoals, unplayed, winnerId] = saved ?? matchGoals(home, away, year, week);
        if (!saved) onMissing?.(week, home.id, [homeGoals, awayGoals], away.id);
        current.push({ home, away, homeGoals, awayGoals, week, ...(unplayed ? { unplayed, winnerId } : {}) });
        if (unplayed === 'abandoned') continue;
        for (const [club, scored, conceded] of [[home, homeGoals, awayGoals], [away, awayGoals, homeGoals]]) {
          const row = standings.get(club.id);
          row.played++;
          row.scored += scored;
          row.conceded += conceded;
          if (unplayed === 'walkover') {
            if (club.id === winnerId) {
              row.wins++;
              row.points += 3;
            } else {
              row.losses++;
            }
          } else if (scored > conceded) {
            row.wins++;
            row.points += 3;
          } else if (scored === conceded) {
            row.draws++;
            row.points++;
          } else {
            row.losses++;
          }
        }
      }
      matches = current;
      completed = week;
      if (cycle && week === cycle) phases[format.phases[0]] = [...standings.values()].sort(standingOrder).map(row => ({ ...row }));
    }
  }
  play(rounds, 0);
  let finalWeek = rounds.length;
  if (format.split && rounds.length && round >= rounds.length) {
    const second = splitSchedule([...standings.values()].sort(standingOrder), format);
    groups = second.groups;
    if (format.halve) for (const row of standings.values()) row.points = Math.ceil(row.points / 2);
    play(second.rounds, rounds.length);
    finalWeek += second.rounds.length;
  }
  if (cycle && completed > cycle) {
    const first = new Map(phases[format.phases[0]].map(row => [row.club.id, row]));
    const tail = [...standings.values()].map(row => {
      const prior = first.get(row.club.id);
      return { club: row.club, ...Object.fromEntries(['points', 'played', 'wins', 'draws', 'losses', 'scored', 'conceded']
        .map(key => [key, row[key] - prior[key]])) };
    });
    phases[format.phases[1]] = tail.sort(standingOrder);
  }
  const ordered = groups ? groups.flatMap(group => [...group].sort(standingOrder))
    : [...standings.values()].sort(standingOrder);
  const complete = resultsOnly && finalWeek > 0 && round >= finalWeek && !missing;
  return { standings: ordered, matches, fixtures, round: completed, format, groups, phases, complete };
}
