import { settleExceptionalContracts, trackClubRecovery } from './club-recovery.mjs';
import { archiveClubSeasons, noteClubOpeningCash, recordExistingClubLoans } from './club-season.mjs';
import { settleExtras } from './career-extras.mjs';
import { careerRules } from './career-rules.mjs';
import {
  ageAt, affinity, annualSalary, applyLeagueModes, availableForMatch, awaitingRegistration, canFundClubCommitment, canReleaseFromSquad, canReleaseRotationPlayer, careerPlayers, chance, clubBudget, clubCashForecast, clubFor, clubTransferPlan, creditRival, completeTransfer, divisionFor, limits,
  eligibleTransfer, leagueSeason, nextWeek, offers, playerAgency, playerFor, effectiveTraits, playerNation, playerPotential, profile, record,
  prefersReliefLoan, recruitmentFit, registerWaitingPlayers, renewalFitsClub, repairClubDivisions, rosterIndex, rounded, transferPriority, transferWindow, turn,
  weeklyPlayerWages, weeklyWageShare,
} from './engine.mjs';
import { clubState, facilityLevel, formations, isChair, medicalSupport, seasonClubMaintenance, weeklyClubPayroll } from './clubs.mjs';
import { clubLineup, competitionState, finishSeason, simulateCups, simulateLeagues } from './competitions.mjs';
import { processLoans, returnExpiredLoans } from './loans.mjs';
import { seedLeagueRosters } from './roster-seeding.mjs';
import { closePlayerSeason } from './player-lifecycle.mjs';
import { applyInjury, coachTraits, developPlayer, injuryDuration, injuryReturnWeeks, matchInjuryRisk, shortenInjury, trainingRate } from './player-character.mjs';
import { federationPresidentId, normalizeFederationOffice } from './federation-office.mjs';
import { recruitForRivalAgencies, reviewRepresentation } from './representation.mjs';
import { completeScouting, discoverPlayers, employedScouts } from './scouting.mjs';
import { companyOwnership, companyStakeValue } from './company-finance.mjs';
import { staffRoles } from './agency-personnel.mjs';

export const playerPrograms = {
  coach: ['Özel antrenör', 4200], psychologist: ['Psikolog', 2600],
  language: ['Dil eğitimi', 2100], treatment: ['Özel tedavi', 3600],
  finishing: ['Oyuncu Merkezi · Bitiricilik', 5800], creation: ['Oyuncu Merkezi · Oyun kurma', 5800],
  conditioning: ['Oyuncu Merkezi · Kondisyon', 4500], discipline: ['Oyuncu Merkezi · Disiplin', 4500],
};

export { injuryRisk } from './player-character.mjs';

export const companyTypes = {
  entertainment: ['Eğlence', 65000], fund: ['Yatırım fonu', 120000],
  property: ['Gayrimenkul', 160000], sports: ['Spor yönetimi', 85000],
  technology: ['Teknoloji', 100000],
};

export function startProgram(career, player, kind) {
  const state = profile(career, player);
  if (!state.signed || state.retired) return 'Program için aktif temsil gerekir.';
  if (!Object.hasOwn(playerPrograms, kind)) return 'Geçersiz program.';
  if (state.programs?.[kind] > turn(career)) return 'Bu program zaten devam ediyor.';
  if (kind === 'treatment' && !(state.injuredUntil > turn(career))) return 'Oyuncu sakat değil.';
  const [label, cost] = playerPrograms[kind];
  if (career.cash < cost) return 'Program için yeterli bütçe yok.';
  if (kind === 'treatment' && !shortenInjury(career, state, 2)) return 'Ek tedavi iyileşme süresini daha fazla kısaltamaz.';
  career.cash -= cost;
  (state.programs ??= {})[kind] = turn(career) + 8;
  if (kind === 'psychologist') {
    state.form = Math.min(100, (state.form ?? 70) + 9);
    for (const event of career.systems.events) {
      if (event.kind === 6 && event.player === player.id && !event.decided) closeAgencyEvent(career, event, 'Destek sağlandı');
    }
  }
  if (kind === 'language') state.trust += 5;
  career.players[player.id] = state;
  record(career, `${player.name} · ${label} başladı.`);
  return '';
}

export function changeNation(world, career, player, nationId) {
  const state = profile(career, player);
  const nation = world.nats.find(item => item.id === nationId);
  if (!state.signed || state.retired || !careerRules.canChangeNationality(ageAt(career, player))) return 'Uyruk değişimi 20 yaş altındaki temsil edilen oyuncular için açık.';
  if (!nation || nationId === playerNation(career, player)) return 'Farklı bir ülke seç.';
  const club = clubFor(world, state.club);
  if (club && !awaitingRegistration(career, player) && playerNation(career, player) === club.ulke && nationId !== club.ulke
      && !eligibleTransfer(world, career, player, club, undefined, nationId)) {
    return 'Kulübün yabancı oyuncu kontenjanı dolu.';
  }
  state.nation = nationId;
  career.players[player.id] = state;
  if (club) registerWaitingPlayers(world, career, club.id);
  record(career, `${player.name} artık ${nation.name} adına oynayabilir.`);
  return '';
}

export function scoutNation(world, career, nation) {
  if (!world.nats.some(item => item.id === nation && item.id > 0)) return 'Ülkeyi seç.';
  const current = career.systems.scouting[nation];
  if (current?.completedAt == null && current?.until >= turn(career)) return 'Bu ülkede arama sürüyor.';
  const cost = 3200;
  if (career.cash < cost) return 'Gözlem görevi için yeterli bütçe yok.';
  career.cash -= cost;
  career.systems.scouting[nation] = { until: turn(career) + 2, ids: [] };
  return '';
}

export function companyAction(career, id, type, action) {
  if (action === 'create') {
    if (!Object.hasOwn(companyTypes, type)) return 'Bir sektör seç.';
    const [label, cost] = companyTypes[type];
    if (career.cash < cost) return 'Şirket kurmak için yeterli bütçe yok.';
    career.cash -= cost;
    const next = Math.max(career.systems.companySequence ?? 0, ...career.systems.companies.map(item => item.id)) + 1;
    career.systems.companySequence = next;
    career.systems.companies.push({ id: next, name: `${label} ${next}`, type, level: 1, valuation: cost });
    record(career, `${label} sektöründe şirket kuruldu.`);
    return '';
  }
  const company = career.systems.companies.find(item => item.id === id);
  if (!company) return 'Şirket bulunamadı.';
  if (action === 'sell') {
    career.cash += rounded(companyStakeValue(company) * 0.9);
    career.systems.companies = career.systems.companies.filter(item => item.id !== id);
    record(career, `${company.name} satıldı.`);
    return '';
  }
  if (action !== 'grow') return 'Geçersiz şirket işlemi.';
  const cost = Math.max(8000, rounded(company.valuation * 0.25));
  const contribution = Math.round(cost * companyOwnership(company) / 100);
  if (career.cash < contribution) return 'Şirket yatırımı için yeterli bütçe yok.';
  career.cash -= contribution;
  company.level++;
  company.valuation += rounded(cost * 1.1);
  return '';
}

export const clubSponsorSlots = {
  shirt: 'Göğüs sponsoru', stadium: 'Stadyum isim hakkı', technical: 'Teknik sponsor',
  sleeve: 'Kol sponsoru', shorts: 'Şort sponsoru', led: 'Saha kenarı LED panoları', partner: 'Resmî ortak',
};

const sponsorSlot = (type, slot) => slot ?? (type === 'club' ? 'shirt' : type);
const sponsorAuthority = (career, target, type) => type === 'club' ? isChair(career, target)
  : type === 'federation' ? federationPresidentId(career) === target.id : profile(career, target).signed;

export function activeSponsor(career, target, type, slot) {
  return career.systems.sponsors.find(deal => deal.type === type && deal.target === target.id
    && sponsorSlot(type, deal.slot) === sponsorSlot(type, slot) && deal.end > turn(career));
}

export const playerSponsorLimit = career => 1 + Math.max(0, Math.min(5, career.systems.officeLevel ?? 0));
export const playerSponsorSlots = career => Array.from({ length: playerSponsorLimit(career) },
  (_, index) => index ? `player-${index + 1}` : 'player');

export function sponsorOfficeAction(career, action) {
  if (action === 'auto') {
    if (!career.systems.staff.negotiator) return 'Otomatik sponsorluk için sözleşme uzmanı işe al.';
    career.systems.autoPlayerSponsors = !career.systems.autoPlayerSponsors;
    record(career, career.systems.autoPlayerSponsors ? 'Otomatik oyuncu sponsorluğu açıldı.' : 'Otomatik oyuncu sponsorluğu kapatıldı.');
    return '';
  }
  const level = career.systems.officeLevel ?? 0;
  const cost = (level + 1) * 28000;
  if (level >= 5) return 'Ofis en yüksek seviyede.';
  if (career.cash < cost) return 'Ofisi geliştirmek için bütçe yetersiz.';
  career.cash -= cost;
  career.systems.officeLevel = level + 1;
  record(career, `Ofis geliştirildi. Oyuncu başına sponsor sınırı ${playerSponsorLimit(career)}.`);
  return '';
}

function playerSponsorMilestone(career, player) {
  const latest = competitionState(career).pastStats[0];
  if (latest?.year === career.year - 1 && career.week <= 8) {
    const awards = latest.awards;
    if (awards?.player?.id === player.id) return { key: `award-${latest.year}`, name: 'Yılın oyuncusu özel teklifi', factor: 1.65 };
    if (awards?.scoring?.id === player.id || awards?.assist?.id === player.id) {
      return { key: `award-${latest.year}`, name: 'Krallık ödülü özel teklifi', factor: 1.42 };
    }
    if (awards?.eleven?.some(row => row.id === player.id)) {
      return { key: `award-${latest.year}`, name: 'Yılın 11’i özel teklifi', factor: 1.24 };
    }
  }
  const trophy = profile(career, player).lastTrophyTurn;
  if (trophy != null && turn(career) - trophy < 8) return { key: `cup-${trophy}`, name: 'Şampiyonluk özel teklifi', factor: 1.24 };
  return null;
}

export function sponsorOffers(world, career, target, type, slot) {
  let power = type === 'club' ? target.rep * 12 : type === 'federation'
    ? 40 + (career.systems.federations[target.id]?.development ?? 0) * 5 : profile(career, target).ability;
  const indexOfSlot = type === 'player' ? playerSponsorSlots(career).indexOf(slot) : Object.keys(clubSponsorSlots).indexOf(slot);
  const milestone = type === 'player' ? playerSponsorMilestone(career, target) : null;
  const special = milestone && !(profile(career, target).sponsorMilestones ?? []).includes(milestone.key) ? milestone : null;
  if (type === 'player') {
    const competition = competitionState(career);
    const rows = [competition.stats[target.id], competition.clubCupStats?.[target.id], competition.nationalStats?.[target.id]].filter(Boolean);
    const impact = rows.reduce((sum, row) => sum + row.goals * 0.8 + row.assists * 0.5 + row.appearances * 0.12, 0);
    const traits = effectiveTraits(career, target);
    power += Math.min(21, impact) + Number(traits.includes(31) || traits.includes(48)) * 12
      + Math.min(10, (profile(career, target).trophies ?? 0) * 2);
  }
  const seed = career.systems.seed + target.id * 31 + Math.floor(turn(career) / 4) * 9 + Math.max(0, indexOfSlot) * 387;
  const currentNames = new Set(career.systems.sponsors.filter(deal => deal.type === type && deal.target === target.id
    && deal.end > turn(career)).map(deal => deal.name));
  const offers = world.sponsor.flatMap((sponsor, index) => {
    if (type === 'player' && currentNames.has(sponsor.name)) return [];
    const fit = chance(seed + index) - Math.abs(sponsor.rep - power / 13) * 0.105;
    const modifier = type === 'club' ? Math.max(0.7, 2 - Math.max(0, indexOfSlot) * 0.2) : type === 'federation' ? 8 : 0.75;
    return [{ index, name: sponsor.name, weekly: Math.max(100, rounded(sponsor.rep * power * modifier)),
      length: type === 'club' ? 52 : 13 + Math.floor(chance(seed + index + 9) * 3) * 13, fit }];
  }).sort((a, b) => b.fit - a.fit).slice(0, 3);
  if (special && offers[0]) {
    const offer = offers[0];
    Object.assign(offer, { special, weekly: rounded(offer.weekly * special.factor), upfront: offer.weekly * 6 });
  }
  return offers;
}

export function sponsorDeal(world, career, target, type, sponsorId, slot, action = 'accept') {
  if (!target || !sponsorAuthority(career, target, type)) return 'Sponsorluk için yönetim veya temsil yetkisi gerekli.';
  slot = sponsorSlot(type, slot);
  if (type === 'club' && !Object.hasOwn(clubSponsorSlots, slot)) return 'Geçersiz sponsor alanı.';
  if (type === 'player' && !playerSponsorSlots(career).includes(slot)) return 'Bu oyuncunun sponsor sınırı dolu.';
  const active = activeSponsor(career, target, type, slot);
  if (action === 'end') {
    if (!active) return 'Aktif sponsorluk sözleşmesi yok.';
    const fee = sponsorTermination(career, active);
    const cash = type === 'club' ? clubBudget(career, target) : career.cash;
    if (cash < fee) return 'Fesih tazminatı için bütçe yetersiz.';
    if (type === 'club') (career.systems.clubRecords[target.id] ??= {}).cash = cash - fee;
    else career.cash -= fee;
    career.systems.sponsors = career.systems.sponsors.filter(deal => deal !== active);
    record(career, `${target.name}, ${active.name} sponsorluğunu feshetti.`);
    return '';
  }
  if (active) return 'Bu alanda aktif sponsorluk sözleşmesi var.';
  const offer = sponsorOffers(world, career, target, type, slot).find(sponsor => sponsor.index === sponsorId);
  if (!offer) return 'Bu sponsorluk teklifi artık geçerli değil.';
  const key = `${type}:${target.id}:${slot}:${sponsorId}`;
  const decisions = career.systems.sponsorNegotiations ??= {};
  const period = Math.floor(turn(career) / 4);
  let decision = decisions[key]?.period === period ? decisions[key] : undefined;
  if (action === 'counter') {
    if (decision) return 'Bu teklif için pazarlık hakkını kullandın.';
    const accepts = chance(career.systems.seed + target.id * 71 + offer.index * 19 + period) < 0.66;
    decision = decisions[key] = { period, rejected: !accepts, weekly: rounded(offer.weekly * 1.15) };
    record(career, accepts ? `${offer.name} yeni tutarı kabul etti.` : `${offer.name} teklifi geri çekti.`);
    return '';
  }
  if (decision?.rejected) return 'Sponsor bu teklifi geri çekti.';
  const weekly = decision?.weekly ?? offer.weekly;
  career.systems.sponsors.push({ target: target.id, type, slot, name: offer.name, weekly,
    bonus: type === 'club' ? weekly * 8 : 0, end: turn(career) + offer.length });
  if (offer.special && type === 'player') {
    const state = profile(career, target);
    state.sponsorMilestones = [...(state.sponsorMilestones ?? []), offer.special.key].slice(-20);
    const commission = Math.round(offer.upfront * 0.10);
    career.cash += commission;
    state.earnings = (state.earnings ?? 0) + commission;
  }
  record(career, `${target.name}, ${offer.name} ile sponsorluk imzaladı.`);
  return '';
}

export const sponsorTermination = (career, deal) => Math.round((deal.end - turn(career)) * deal.weekly * 0.25);

function distributeFederationSponsor(world, career, deal) {
  const leagueIds = new Set(world.ligs.filter(item => item.tip === 1).map(item => item.id));
  const clubs = world.clubs.filter(club => club.id > 0 && club.ulke === deal.target && leagueIds.has(divisionFor(career, club)));
  const weight = clubs.reduce((sum, club) => sum + club.rep, 0);
  let remaining = deal.weekly;
  for (const [index, club] of clubs.entries()) {
    const amount = index === clubs.length - 1 ? remaining : Math.floor(deal.weekly * club.rep / weight);
    (career.systems.clubRecords[club.id] ??= {}).cash = clubBudget(career, club) + amount;
    remaining -= amount;
  }
}

function settleSponsorBonuses(world, career) {
  const tables = competitionState(career).leagueHistory?.[0]?.tables ?? {};
  for (const deal of career.systems.sponsors) {
    if (deal.type !== 'club' || !deal.bonus) continue;
    const club = clubFor(world, deal.target);
    const table = Object.values(tables).find(rows => rows.some(row => row.id === deal.target));
    const rank = table?.findIndex(row => row.id === deal.target) ?? -1;
    if (!club || rank < 0 || rank >= 4) continue;
    const bonus = rank === 0 ? deal.bonus : Math.round(deal.bonus / 2);
    (career.systems.clubRecords[club.id] ??= {}).cash = clubBudget(career, club) + bonus;
  }
}

export function electionAction(world, career, action, nationId, value) {
  if (action === 'influence') {
    if (career.respect < 5) return 'Nüfuz için en az 5 saygınlık gerekli.';
    career.respect -= 5;
    career.systems.influence += 5;
    return '';
  }
  const nation = world.nats.find(item => item.id === nationId);
  if (!nation) return 'Bir federasyon seç.';
  const state = career.systems.federations[nationId] ??= {};
  const president = federationPresidentId(career);
  if (action === 'withdraw') {
    if (!state.candidate) return 'Geri çekilecek adaylığın yok.';
    state.candidate = false;
    record(career, `${nation.name} federasyon başkanlığı adaylığından çekildin.`);
    return '';
  }
  if (action === 'resign') {
    if (president !== nationId) return 'Bu federasyonun başkanı değilsin.';
    state.president = false;
    state.candidate = false;
    career.systems.federationOffice = null;
    record(career, `${nation.name} federasyon başkanlığından istifa ettin.`);
    return '';
  }
  if (action === 'stand') {
    if (president === nationId) return 'Bu federasyonun zaten başkanısın.';
    if (president) return 'Başka bir federasyona aday olmak için önce mevcut görevinden istifa et.';
    if (state.candidate) return 'Adaylığın kaydedildi.';
    if (Object.values(career.systems.federations).some(item => item.candidate)) return 'Başka bir federasyonda adaylığın var.';
    if (career.respect < 20) return 'Adaylık için 20 saygınlık gerekli.';
    state.candidate = true;
    record(career, `${nation.name} federasyon başkanlığına aday oldun.`);
    return '';
  }
  if (president !== nationId) return 'Bu kararı yalnızca federasyon başkanı verebilir.';
  if (action === 'formation') {
    if (value !== 'auto' && !formations.includes(value)) return 'Geçersiz milli takım dizilişi.';
    state.formation = value === 'auto' ? null : value;
    return '';
  }
  if (action === 'coach') {
    if (career.cash < 25000) return 'Milli takım teknik ekibi için bütçe yetersiz.';
    if ((state.coach ?? 0) >= 10) return 'Teknik ekip en yüksek seviyede.';
    career.cash -= 25000;
    state.coach = (state.coach ?? 0) + 1;
    return '';
  }
  if (action !== 'develop') return 'Geçersiz federasyon işlemi.';
  const cost = 22000 * (1 + (state.development ?? 0));
  if (career.cash < cost) return 'Federasyon yatırımı için yeterli bütçe yok.';
  career.cash -= cost;
  state.development = (state.development ?? 0) + 1;
  state.leagueCountry = nation.kisa;
  state.reputation = Math.min(2, (state.reputation ?? 0) + 0.25);
  record(career, `${nation.name} milli takımı için gelişim yatırımı yapıldı.`);
  return '';
}

const eventRules = [
  [1, -1800, 1, 0], [2, -2100, 0, 5], [3, -4200, 0, 2], [4, -2800, 0, 9],
  [5, 0, 0, 8], [6, -2600, 0, 5], [8, 0, 0, 3], [10, -3600, 0, 4], [11, -6800, 1, 4],
  [12, -9000, 0, 0], [13, -6500, 4, 0], [14, 0, -3, 0], [15, 16000, -4, 0],
  [21, 8500, -1, 0], [22, 0, -1, 0], [23, -2500, 1, 3], [24, -4100, 2, 1],
  [26, -7500, 0, 16], [27, 5300, 2, 0], [28, -5100, 1, 5], [31, -12000, 0, 9],
];

const agencyEventKinds = [12, 13, 15];
const riskyEventCooldown = 12;

export function psychologistEventFee(career, player) {
  const cost = playerPrograms.psychologist[1] + annualSalary(career, player) * 1.5 / 52;
  return Math.min(120000, Math.round(cost / 100) * 100);
}

function closeAgencyEvent(career, event, result) {
  event.decided = result;
  if (career.systems.eventPrompt === event.id) delete career.systems.eventPrompt;
}

export function eventEffects(career, event, accept) {
  const state = event.player && career.players[event.player];
  const rule = eventRules.find(item => item[0] === event.kind);
  if (!rule && event.kind !== 0) return null;
  if (event.kind === 6 && state?.signed && !state.retired) {
    return { cash: accept ? -(event.psychologistFee ?? playerPrograms.psychologist[1]) : 0,
      respect: 0, trust: accept ? 10 : 0, ability: !accept && state.ability > 15 ? -1 : 0 };
  }
  const [, cash, respect, trust] = event.kind === 0
    ? [0, accept ? event.taxFine * 1.3 : -event.taxFine, accept ? -1 : 1, 0]
    : accept ? rule : [event.kind, 0, 0, [4, 5, 26].includes(event.kind) ? -7 : 0];
  if (!Number.isFinite(cash)) return null;
  return { cash: Math.round(cash), respect: Math.max(-career.respect, respect), trust: state ? trust : 0 };
}

export function decideEvent(world, career, id, accept) {
  const event = career.systems.events.find(item => item.id === id);
  if (!event || event.decided) return 'Bu olayın kararı alındı.';
  const player = event.player && playerFor(world, career, event.player);
  const state = player && career.players[player.id];
  if (event.player && !agencyEventKinds.includes(event.kind) && (!state?.signed || state.retired)) {
    return 'Bu oyuncu artık ajansın tarafından temsil edilmiyor.';
  }
  const effects = eventEffects(career, event, accept);
  if (!effects) return 'Bu olayın karar bilgileri eksik.';
  const { cash, respect, trust, ability = 0 } = effects;
  if (cash < 0 && career.cash + cash < 0) return 'Bu karar için bütçen yeterli değil.';
  closeAgencyEvent(career, event, accept ? 'Kabul edildi' : 'Reddedildi');
  career.cash += cash;
  career.respect += respect;
  if (state) {
    state.trust += trust;
    if (ability) state.ability += ability;
  }
  if (accept) {
    if (event.kind === 12) {
      (career.systems.investments ??= []).push({ due: turn(career) + 4,
        payout: chance(career.systems.seed + id) > 0.38 ? 15200 : 0 });
    }
    const program = ({ 2: 'language', 3: 'coach', 6: 'psychologist', 28: 'coach' })[event.kind];
    if (state && program) (state.programs ??= {})[program] = turn(career) + 8;
    if (state && [10, 11].includes(event.kind)) shortenInjury(career, state, 3);
    if (state && event.kind === 8) state.form = Math.min(100, (state.form ?? 70) + 4);
    if (state && event.kind === 14) {
      state.form = Math.min(100, (state.form ?? 70) + 6);
      if (chance(id + career.systems.seed) < 0.6) state.suspendedUntil = turn(career) + 8;
    }
    if (state && event.kind === 31) state.retirementPostponed = true;
  }
  record(career, `Ajans olayına karar verildi: ${event.decided.toLowerCase()}.`);
  return '';
}

const traitPrograms = {
  finishing: [16, 19], creation: [18, 19], conditioning: [29, 30], discipline: [44, 12],
};

function finishPrograms(career, player, state) {
  for (const [kind, end] of Object.entries(state.programs ?? {})) {
    if (end > turn(career)) continue;
    delete state.programs[kind];
    const change = traitPrograms[kind];
    if (!change) continue;
    const [gain, lose] = change;
    const traits = effectiveTraits(career, player);
    const success = chance(career.systems.seed + player.id * 9 + end * 17 + gain) < 0.70;
    if (!success) {
      record(career, `${player.name} Oyuncu Merkezi çalışmasını tamamladı. Karakter özelliği değişmedi.`);
      continue;
    }
    state.traitsRemoved = [...new Set([...(state.traitsRemoved ?? []).filter(item => item !== gain),
      ...(traits.includes(lose) ? [lose] : [])])];
    state.traitsAdded = [...new Set([...(state.traitsAdded ?? []), gain])];
    record(career, `${player.name} Oyuncu Merkezi çalışmasıyla karakter özelliğini geliştirdi.`);
  }
}

function playerDevelopment(world, career, players, rosters, { played, scheduledClubs }) {
  const active = new Set(career.systems.activeLeagues);
  const projected = new Map();
  const projectedLineups = new Map();
  const mentors = new Map();
  for (const player of players) {
    const state = profile(career, player);
    if (state.retired || (!state.signed && !played.has(player.id) && !scheduledClubs.has(state.club))) continue;
    finishPrograms(career, player, state);
    const club = clubFor(world, state.club);
    const injured = (state.injuredUntil ?? 0) > turn(career);
    const suspended = (state.suspendedUntil ?? 0) > turn(career) && !played.has(player.id);
    const division = club && divisionFor(career, club);
    if (division && !active.has(division) && !projected.has(division)) {
      const fixtures = leagueSeason(world, division, career.year, career.week, career, true).fixtures;
      projected.set(division, new Set(fixtures.flatMap(match => [match.home.id, match.away.id])));
    }
    const availableFixture = scheduledClubs.has(state.club) || Boolean(projected.get(division)?.has(state.club));
    const awaiting = awaitingRegistration(career, player);
    const projectedMatch = club && projected.get(division)?.has(club.id);
    if (projectedMatch && !projectedLineups.has(club.id)) {
      const lineup = clubLineup(career, club, rosters.get(club.id) ?? []);
      projectedLineups.set(club.id, new Set(lineup.players.length >= 7 ? lineup.players.map(item => item.id) : []));
    }
    const appeared = played.has(player.id) || (!awaiting && !injured && !suspended && projectedLineups.get(club?.id)?.has(player.id));
    const performance = played.get(player.id);
    const minutes = performance?.minutes ?? (appeared ? 90 : 0);
    const roll = chance(turn(career) * 83 + player.id + career.systems.seed);
    const medical = club ? medicalSupport(career, club) : 0;
    const traits = effectiveTraits(career, player);
    const staffTraits = club ? coachTraits(career, club) : [];
    if (club && !mentors.has(club.id)) mentors.set(club.id, (rosters.get(club.id) ?? []).some(teammate =>
      ageAt(career, teammate) >= 30 && effectiveTraits(career, teammate).includes(42)));
    if (!injured && appeared && !performance?.live
        && roll < 1 - (1 - matchInjuryRisk(career, player, medical, staffTraits)) ** (minutes / 90)) {
      applyInjury(career, player, state, injuryDuration(traits, staffTraits, medical, roll < 0.008 ? 6 : 3));
      if (state.signed) record(career, `${player.name} sakatlandı.`);
    }
    state.withoutMinutes = appeared ? 0 : (state.withoutMinutes ?? 0) + (availableFixture && !awaiting && !injured && !suspended ? 1 : 0);
    const matchFatigue = (traits.includes(29) ? 3 : traits.includes(30) ? 9 : 6) * minutes / 90;
    const recovery = injuryReturnWeeks(career, state);
    const fitnessCap = state.injuredUntil > turn(career) ? 75 : recovery ? 100 - recovery * 10 : 100;
    state.stamina = Math.min(fitnessCap, Math.max(45, (state.stamina ?? 100) + (appeared ? -matchFatigue : 13)));
    if (performance) {
      const ratings = performance.ratings ?? [performance.rating];
      state.recentForm = [...(state.recentForm ?? []), ...ratings].slice(-6);
      state.form = Math.min(100, Math.max(35, Math.round(state.recentForm.reduce((sum, rating) => sum + rating, 0) * 10 / state.recentForm.length)));
    }
    const training = club ? Math.min(0.6, facilityLevel(career, club, 'training') * 0.06) : 0;
    const program = !injured && state.programs?.coach > turn(career) ? 0.35 : 0;
    const experience = appeared ? (1 + training + program) * Math.min(2, minutes / 90)
      * trainingRate(career, player, traits, staffTraits, mentors.get(club?.id)) : program * 0.6;
    if (experience > 0 && developPlayer(career, player, state, experience) && state.signed) {
      record(career, `${player.name} gelişti. Yeni genel puanı ${state.ability}.`);
    }
    if (traits.includes(49) && roll > 0.997) {
      state.trust = Math.max(0, (state.trust ?? 50) - 6);
      state.clubAffinity = Math.max(-12, (state.clubAffinity ?? 0) - 4);
      if (state.signed) record(career, `${player.name} bir skandalla gündeme geldi.`);
    }
    reviewRepresentation(world, career, player, state);
    career.players[player.id] = state;
  }
}

function updateClubTransferLists(world, career, rosters) {
  let wages;
  for (const [clubId, roster] of rosters) {
    const club = clubFor(world, clubId);
    const recovering = career.systems.clubRecords[clubId]?.recovery?.active;
    if (!club || (!recovering && !roster.some(player => {
      const state = career.players[player.id];
      return state?.listingSource === 'club' || state?.withoutMinutes >= 8;
    }))) continue;
    const plan = clubTransferPlan(career, club, roster);
    const protectedPlayers = new Set([...plan.starters, ...plan.positions.flatMap(position => position.rotation.map(player => player.id))]);
    wages ??= weeklyPlayerWages(career, rosters);
    const needsRelief = clubCashForecast(career, club, wages) < 0;
    const candidates = isChair(career, club) ? [] : roster.filter(player => {
      const state = profile(career, player);
      const relief = recovering && annualSalary(career, player) >= wages.get(clubId) * 52 * 0.07;
      return ((state.withoutMinutes ?? 0) >= 8 || (!state.signed && relief)) && (!state.listed || state.listingSource === 'club')
        && !state.loan && !awaitingRegistration(career, player) && availableForMatch(career, player)
        && (!protectedPlayers.has(player.id) || relief)
        && player.id !== career.systems.clubRecords[club.id]?.captain && (state.relistAfter ?? 0) <= turn(career)
        && !career.systems.pending[player.id] && !career.systems.loanMarket?.[player.id]?.agreement
        && (ageAt(career, player) > 22 || playerPotential(career, player) - state.ability < 8)
        && canReleaseRotationPlayer(career, club, player, roster);
    }).sort((a, b) => (needsRelief ? annualSalary(career, b) - annualSalary(career, a) : 0)
      || profile(career, b).withoutMinutes - profile(career, a).withoutMinutes
      || profile(career, a).ability - profile(career, b).ability || a.id - b.id);
    const selected = new Set();
    let remaining = roster;
    for (const player of candidates) {
      if (!canReleaseRotationPlayer(career, club, player, remaining)) continue;
      selected.add(player.id);
      remaining = remaining.filter(teammate => teammate.id !== player.id);
      if (selected.size === 2) break;
    }
    for (const player of roster) {
      const state = selected.has(player.id) ? profile(career, player) : career.players[player.id];
      if (selected.has(player.id) && !state.listed) {
        state.listed = true;
        state.listingSource = 'club';
        state.clubListedAt = turn(career);
        if (recovering && (state.withoutMinutes ?? 0) < 8) state.listedForWageRelief = true;
        career.players[player.id] = state;
        delete career.systems.negotiations[player.id];
        if (state.signed) record(career, `${player.name} düzenli forma bulamadığı için transfer listesine alındı.`);
      } else if (state?.listingSource === 'club' && !selected.has(player.id) && !career.systems.pending[player.id]) {
        state.listed = false;
        delete state.listingSource;
        delete state.clubListedAt;
        delete state.listedForWageRelief;
        delete career.systems.negotiations[player.id];
      }
    }
  }
}

export function renewContract(world, career, player) {
  const state = profile(career, player);
  if (!state.signed || state.retired) return 'Yenileme için oyuncuyu temsil etmelisin.';
  if ((state.contract ?? player.sez_bit ?? 0) > career.year + 1) return 'Sözleşmenin bitmesine bir sezondan fazla var.';
  const club = clubFor(world, state.loan?.club ?? state.club);
  if (!club) return 'Oyuncunun yenilenecek kulüp sözleşmesi yok.';
  const traits = effectiveTraits(career, player);
  const minimum = limits.talk - 8 * Number(traits.includes(26))
    + 10 * Number(traits.includes(27) || traits.includes(46));
  if (affinity(career, player) < minimum) return 'Oyuncu sözleşme görüşmesine hazır değil.';
  if (!renewalFitsClub(world, career, player, club)) return 'Kulübün itibarı oyuncunun seviyesine göre düşük kaldığı için oyuncu sözleşme yenilemek istemiyor.';
  const previousSalary = annualSalary(career, player);
  const salary = Math.max(1000, rounded(Math.round(previousSalary * 1.05 * (traits.includes(46) ? 1.15 : 1))));
  if (salary > clubBudget(career, club) * 0.26) return 'Kulüp yenilenen maaşı karşılayamıyor.';
  const wages = weeklyPlayerWages(career, rosterIndex(world, career));
  const borrower = state.loan && clubFor(world, state.club);
  const borrowerIncrease = borrower
    ? weeklyWageShare(salary, state.loan.wageShare) - weeklyWageShare(previousSalary, state.loan.wageShare) : 0;
  const parentIncrease = weeklyWageShare(salary) - weeklyWageShare(previousSalary) - borrowerIncrease;
  if (!canFundClubCommitment(career, club, wages, 0, parentIncrease)
      || (borrower && !canFundClubCommitment(career, borrower, wages, 0, borrowerIncrease))) {
    return 'Kulübün yenileme sonrası maaş rezervi yetersiz.';
  }
  state.salary = salary;
  state.contract = career.year + 3;
  state.renewedAt = turn(career);
  record(career, `${player.name}, ${club.name} ile üç yıllık sözleşme yeniledi.`);
  return '';
}

function updateClubFinances(world, career, rosters) {
  const sponsorIncome = new Map();
  for (const deal of career.systems.sponsors) {
    if (deal.type === 'club' && deal.end > turn(career)) {
      sponsorIncome.set(deal.target, (sponsorIncome.get(deal.target) ?? 0) + deal.weekly);
    }
  }
  for (const id of rosters.keys()) {
    const club = clubFor(world, id);
    const state = career.systems.clubRecords[id];
    if (!club || !state) continue;
    trackClubRecovery(career, club, state, sponsorIncome.get(id) ?? 0);
    if (!state.recovery?.active || state.recovery.weeklyGap <= 0 || !club.lig || isChair(career, club)
        || state.lastRecoverySponsor != null && turn(career) - state.lastRecoverySponsor < 4) continue;
    const slot = ['shirt', 'partner', 'sleeve'].find(slot => !activeSponsor(career, club, 'club', slot));
    const offer = slot && sponsorOffers(world, career, club, 'club', slot)[0];
    if (!offer) continue;
    career.systems.sponsors.push({ target: id, type: 'club', slot, name: offer.name, weekly: offer.weekly,
      bonus: offer.weekly * 8, end: turn(career) + offer.length });
    state.lastRecoverySponsor = turn(career);
  }
}

function weeklyAccounts(world, career) {
  let sponsorIncome = 0;
  let companyIncome = 0;
  let investmentIncome = 0;
  let staffExpense = employedScouts(world, career).reduce((sum, scout) => sum + scout.weekly, 0);
  for (const [role, count] of Object.entries(career.systems.staff)) staffExpense += (staffRoles[role]?.[2] ?? 0) * count;
  career.systems.sponsors = career.systems.sponsors.filter(deal => deal.end > turn(career));
  for (const deal of career.systems.sponsors) {
    if (deal.type === 'player' && career.players[deal.target]?.signed) {
      const commission = Math.round(deal.weekly * 0.10);
      sponsorIncome += commission;
      const state = career.players[deal.target];
      state.earnings = (state.earnings ?? 0) + commission;
    }
    if (deal.type === 'club') {
      const club = clubFor(world, deal.target);
      if (club) (career.systems.clubRecords[club.id] ??= {}).cash = clubBudget(career, club) + deal.weekly;
    }
    if (deal.type === 'federation') distributeFederationSponsor(world, career, deal);
  }
  for (const company of career.systems.companies) {
    const variation = chance(career.systems.seed + company.id * 31 + turn(career)) - 0.35;
    company.valuation = Math.max(1000, rounded(company.valuation * (1 + variation * 0.023)));
    companyIncome += Math.round(rounded(company.level * 450 * (0.65 + variation)) * companyOwnership(company) / 100);
  }
  for (const investment of career.systems.investments ?? []) {
    if (investment.due === turn(career)) {
      investmentIncome += investment.payout;
      record(career, investment.payout ? 'Yatırımın getirisi hesaba geçti.' : 'Yatırım teklifi zarar ile sonuçlandı.');
    }
  }
  career.systems.investments = (career.systems.investments ?? []).filter(item => item.due > turn(career));
  career.cash += sponsorIncome + companyIncome + investmentIncome - staffExpense;
  return { sponsorIncome, companyIncome, investmentIncome, staffExpense };
}

function automaticPlayerSponsors(world, career, squad) {
  if (!career.systems.autoPlayerSponsors || !career.systems.staff.negotiator || career.week % 4 !== 1) return;
  for (const player of squad) {
    const slot = playerSponsorSlots(career).find(slot => !activeSponsor(career, player, 'player', slot));
    if (!slot) continue;
    const offer = sponsorOffers(world, career, player, 'player', slot).find(item => {
      const decision = career.systems.sponsorNegotiations?.[`player:${player.id}:${slot}:${item.index}`];
      return !decision?.rejected || decision.period !== Math.floor(turn(career) / 4);
    });
    if (offer) sponsorDeal(world, career, player, 'player', offer.index, slot);
  }
}

function resolveElections(world, career) {
  if (![24, 48].includes(career.week)) return;
  let president = normalizeFederationOffice(career);
  for (const [id, state] of Object.entries(career.systems.federations)) {
    if (!state.candidate) continue;
    const nation = world.nats.find(item => item.id === Number(id));
    if (president) {
      state.candidate = false;
      record(career, `${nation?.name} federasyon başkanlığı adaylığı sona erdi.`);
      continue;
    }
    const votes = Math.min(100, Math.round(25 + career.respect * 0.35 + career.systems.influence * 0.8
      + chance(career.systems.seed + Number(id) + turn(career)) * 27));
    state.president = !president && votes >= 50;
    if (state.president) {
      state.since = turn(career);
      president = Number(id);
      career.systems.federationOffice = president;
    }
    state.candidate = false;
    career.systems.elections.unshift({ nation: nation?.name, votes, won: state.president, year: career.year, week: career.week });
    career.systems.elections.length = Math.min(40, career.systems.elections.length);
    record(career, `${nation?.name} federasyon seçimi · %${votes} oy, ${state.president ? 'kazandın' : 'kaybettin'}.`);
  }
}

function makeEvent(career, squad) {
  const id = turn(career);
  const events = career.systems.events;
  for (const event of events) {
    if (!event.player || event.decided || agencyEventKinds.includes(event.kind)) continue;
    const state = career.players[event.player];
    if (!state?.signed || state.retired) closeAgencyEvent(career, event, 'Temsil sona erdi');
  }
  if (id % 3 !== 0 || events.filter(item => !item.decided).length >= 5
      || events.some(item => item.id === id)) return;
  const seed = id + career.systems.seed;
  const available = squad.filter(player => !career.players[player.id].retired
    && !events.some(event => event.player === player.id && (!event.decided || id - event.id < 8)));
  const player = available[Math.floor(chance(seed + 317) * available.length)];
  let pool = player ? eventRules : eventRules.filter(item => agencyEventKinds.includes(item[0]));
  const state = player && profile(career, player);
  if (state && ageAt(career, player) >= 35 && chance(seed + 481) < 0.002) {
    state.retired = true;
    state.signed = false;
    state.deceased = true;
    delete career.systems.pending[player.id];
    record(career, `${player.name} hayatını kaybetti.`);
    return;
  }
  pool = pool.filter(([kind, , respect]) => kind !== 6 && (kind !== 31 || ageAt(career, player) >= 34)
    && (![10, 11, 22].includes(kind) || state?.injuredUntil > id)
    && (respect >= 0 || !events.some(event => event.kind === kind && (!event.decided || id - event.id < riskyEventCooldown))));
  let event;
  if (career.cash >= 250000 && id - (career.systems.lastTaxEvent ?? -52) >= 52
      && !career.systems.events.some(item => item.kind === 0 && !item.decided)
      && chance(seed + 839) < 0.08) {
    const step = career.cash >= 2000000 ? 100000 : 1000;
    event = { id, kind: 0, taxFine: Math.floor(career.cash * 0.05 / step) * step };
    career.systems.lastTaxEvent = id;
  } else {
    const candidates = available.filter(client => {
      const current = career.players[client.id];
      return !(current.programs?.psychologist > id) && ((current.form ?? 70) <= 64 || current.withoutMinutes >= 3);
    });
    const client = candidates[Math.floor(chance(seed + 947) * candidates.length)];
    if (client && chance(seed + 971) < 0.25) {
      event = { id, kind: 6, player: client.id, psychologistFee: psychologistEventFee(career, client) };
    } else {
      const [kind] = pool[Math.floor(chance(seed) * pool.length)];
      event = { id, kind, player: agencyEventKinds.includes(kind) ? undefined : player?.id };
    }
  }
  career.systems.eventPrompt = id;
  career.systems.events.unshift(event);
  career.systems.events.length = Math.min(30, career.systems.events.length);
}

function resolveScoutTasks(world, career, players) {
  for (const [id, task] of Object.entries(career.systems.scouting)) {
    if (task.completedAt != null || task.ids?.length || task.until > turn(career)) continue;
    task.ids = players.filter(player => playerNation(career, player) === Number(id)
      && ageAt(career, player) < 24 && !profile(career, player).retired)
      .sort((a, b) => playerPotential(career, b) - playerPotential(career, a))
      .slice(0, 3 + career.scout).map(player => player.id);
    task.completedAt = turn(career);
    record(career, `${world.nats.find(nation => nation.id === Number(id))?.name} gözlem raporu hazır.`);
  }
}

export function delegateTransfer(world, career, club) {
  const state = clubState(career, club);
  if (!isChair(career, club) || !state.coordinator) return 'Transfer için kulüp başkanı ve koordinatör gerekli.';
  if (!transferWindow(career.week)) return 'Transfer kayıt dönemi kapalı.';
  const window = career.year * 2 + Number(career.week >= 26);
  if (state.recruitmentWindow === window) return 'Koordinatör bu kayıt döneminde çalışmasını tamamladı.';
  state.recruitmentWindow = window;
  const rosters = rosterIndex(world, career);
  const roster = rosters.get(club.id) ?? [];
  const candidates = careerPlayers(world, career).filter(player => {
    const state = profile(career, player);
    return state.club !== club.id && !state.signed && !state.retired && !state.loan
      && !career.systems.pending[player.id] && (!state.club || state.listed
      && canReleaseFromSquad(career, player, rosters.get(state.club) ?? []))
      && recruitmentFit(career, player, club, roster).gap >= 0;
  });
  const wages = weeklyPlayerWages(career, rosters);
  const proposals = candidates.flatMap(player => {
    const offer = offers(world, career, player, club, rosters, wages)[0];
    return offer ? [{ player, offer, priority: transferPriority(career, player, offer) }] : [];
  }).sort((a, b) => b.priority - a.priority || a.player.id - b.player.id);
  state.recruitmentAttempts = (state.recruitmentAttempts ?? 0) + 1;
  const best = proposals[0];
  if (!best) return 'Koordinatör uygun bir oyuncu bulamadı.';
  const error = completeTransfer(world, career, best.player, best.offer, false, { automatic: true });
  if (!error) state.recruitmentSuccesses = (state.recruitmentSuccesses ?? 0) + 1;
  return error;
}

function automaticTransfer(world, career, rosters) {
  if (!transferWindow(career.week) || career.week % 2 !== 0) return;
  const active = new Set(career.systems.activeLeagues);
  const forecastWages = weeklyPlayerWages(career, rosters);
  const candidates = [...rosters.values()].flat().filter(player => {
    const state = profile(career, player);
    const seller = state.club && clubFor(world, state.club);
    return seller && !isChair(career, seller) && state.listed && (!state.signed || state.withoutMinutes >= 8) && state.ability >= 50
      && !state.loan && !career.systems.pending[player.id] && !career.systems.loanMarket?.[player.id]?.agreement
      && state.lastTransfer !== turn(career) && (state.lastTransfer == null || turn(career) - state.lastTransfer >= 12)
      && !(!state.signed && active.has(divisionFor(career, seller)) && prefersReliefLoan(career, seller, player, forecastWages))
      && canReleaseRotationPlayer(career, seller, player, rosters.get(state.club) ?? []);
  });
  const seed = turn(career) * 367 + career.systems.seed;
  const local = candidates.filter(player => {
    const club = clubFor(world, profile(career, player).club);
    return club && active.has(divisionFor(career, club));
  });
  const starts = roster => Math.floor(chance(seed + roster.length) * roster.length);
  const shortlist = (pool, count) => {
    const length = Math.min(count, pool.length);
    const start = starts(pool);
    return Array.from({ length }, (_, index) => pool[(start + Math.floor(index * pool.length / length)) % pool.length]);
  };
  const free = careerPlayers(world, career).filter(player => {
    const state = profile(career, player);
    return state.freeSince != null && !state.club && !state.retired && !state.signed;
  });
  const activeNeedsKeeper = [...rosters].some(([id, roster]) => {
    const club = clubFor(world, id);
    return club && active.has(divisionFor(career, club))
      && !roster.some(player => player.poz === 0 && !awaitingRegistration(career, player));
  });
  const keepers = activeNeedsKeeper ? shortlist([...free, ...candidates].filter(player => player.poz === 0), 5) : [];
  const pool = new Set([...keepers, ...shortlist(free, 3), ...candidates.slice(0, 4), ...shortlist(local, 10), ...shortlist(candidates, 8)]);
  const marketRosters = rosterIndex(world, career);
  const wages = weeklyPlayerWages(career, marketRosters);
  const proposals = [];
  for (const player of pool) {
    const seller = clubFor(world, profile(career, player).club);
    for (const offer of offers(world, career, player, undefined, marketRosters, wages)) {
      if (!seller || offer.club.rep >= seller.rep - 2 || offer.club.ulke === seller.ulke || offer.club.ulke === playerNation(career, player)) {
        proposals.push({ player, offer });
      }
    }
  }
  proposals.sort((a, b) => Number(b.offer.vacancy) - Number(a.offer.vacancy) || b.offer.fit - a.offer.fit);
  const moved = new Set();
  let completed = 0;
  const maximum = Math.min(12, 3 + active.size);
  for (const { player, offer } of proposals) {
    if (moved.has(player.id)) continue;
    const state = profile(career, player);
    const target = marketRosters.get(offer.club.id) ?? [];
    if (offer.vacancy && !recruitmentFit(career, player, offer.club, target).vacancy) continue;
    if (!completeTransfer(world, career, player, offer, state.signed, { automatic: true })) {
      const old = marketRosters.get(offer.from);
      if (old) marketRosters.set(offer.from, old.filter(item => item.id !== player.id));
      marketRosters.set(offer.club.id, [...target, player]);
      moved.add(player.id);
      completed++;
    }
    if (completed >= maximum) break;
  }
}

export function advanceCareer(world, career, managedMatch) {
  repairClubDivisions(world, career);
  registerWaitingPlayers(world, career);
  seedLeagueRosters(world, career);
  const players = careerPlayers(world, career);
  const squad = players.filter(player => career.players[player.id]?.signed);
  const rosters = rosterIndex(world, career);
  if (!career.systems.clubSeasonCurrent || career.week === 1) {
    for (const id of rosters.keys()) {
      const club = clubFor(world, id);
      if (club) noteClubOpeningCash(career, id, clubBudget(career, club));
    }
    recordExistingClubLoans(career);
  }
  const accountingWeek = { year: career.year, week: career.week, opening: career.cash };
  const played = simulateLeagues(world, career, rosters, managedMatch);
  const archive = { year: career.year, week: career.week, matches: Object.fromEntries(
    Object.entries(competitionState(career).lineups).filter(([, matches]) => matches[0]?.week === career.week)) };
  const beforeCups = career.systems.youth.length;
  simulateCups(world, career, rosters, played.played, played.scheduledClubs);
  const currentPlayers = beforeCups === career.systems.youth.length ? players : careerPlayers(world, career);
  playerDevelopment(world, career, currentPlayers, rosters, played);
  resolveElections(world, career);
  makeEvent(career, squad.filter(player => career.players[player.id]?.signed));
  weeklyClubPayroll(world, career, rosters, played.lightHomeClubs);
  updateClubFinances(world, career, rosters);
  updateClubTransferLists(world, career, rosters);
  automaticPlayerSponsors(world, career, squad);
  const extras = weeklyAccounts(world, career);
  for (const player of currentPlayers) {
    const rival = playerAgency(career, player);
    if (rival < 0) continue;
    creditRival(career, rival, Math.round(annualSalary(career, player) * 0.025 / 52));
  }
  recruitForRivalAgencies(world, career, currentPlayers, competitionState(career).stats);
  automaticTransfer(world, career, rosters);
  if ([8, 30].includes(career.week)) settleExceptionalContracts(world, career, rosterIndex(world, career));
  if ([6, 28].includes(career.week)) {
    for (const [id, state] of Object.entries(career.systems.clubRecords)) {
      if (!state.automaticRecruitment || state.recruitmentWindow === career.year * 2 + Number(career.week >= 26)) continue;
      const club = clubFor(world, Number(id));
      if (!club || !isChair(career, club)) continue;
      const error = delegateTransfer(world, career, club);
      if (error) record(career, `${club.name} · ${error}`);
    }
  }
  const seasonEnded = career.week === 52;
  if (seasonEnded) {
    finishSeason(world, career);
    settleSponsorBonuses(world, career);
    archiveClubSeasons(career);
  }
  settleExtras(world, career, career.week, archive, { transfers: career.systems.transfers
    .filter(deal => deal.year === career.year && deal.week === career.week).length });
  const salaryIncome = nextWeek(world, career);
  if (seasonEnded) {
    applyLeagueModes(career);
    repairClubDivisions(world, career);
    seasonClubMaintenance(world, career);
    returnExpiredLoans(world, career, true);
    closePlayerSeason(world, career);
  }
  const reportPlayers = seasonEnded ? careerPlayers(world, career) : currentPlayers;
  resolveScoutTasks(world, career, reportPlayers);
  const discoveries = discoverPlayers(world, career, reportPlayers);
  completeScouting(world, career, reportPlayers);
  if (transferWindow(career.week)) {
    for (const [id, offer] of Object.entries(career.systems.pending)) {
      const player = playerFor(world, career, Number(id));
      delete career.systems.pending[id];
      if (!player || !career.players[id]?.signed) continue;
      const error = completeTransfer(world, career, player, offer);
      if (error) record(career, `${player.name} · ${error}`);
    }
  }
  processLoans(world, career);
  career.systems.accounts.unshift({ ...accountingWeek, salaryIncome, ...extras, closing: career.cash });
  career.systems.accounts.length = Math.min(52, career.systems.accounts.length);
  return { salaryIncome, net: career.cash - accountingWeek.opening, archive, discoveries };
}
