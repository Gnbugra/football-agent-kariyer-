import { payClubSettlements } from './club-season.mjs';
import { recordAcademyGraduate, recordClubLoan, recordClubPayroll } from './club-season.mjs';
import { careerRules } from './career-rules.mjs';
import {
  ageAt, annualSalary, canFundClubCommitment, canReleaseFromSquad, chance, clubBudget, clubFor, clubRoles, divisionFor, eligibleTransfer, leagueReputation, marketValue,
  presidentClubId, profile, record, registerWaitingPlayers, rosterIndex, rounded, transferStrategies, transferWindow, turn,
  weeklyPlayerWages, weeklyStaffCost,
} from './engine.mjs';
import { nationalFormations } from './formats.mjs';

export const clubFacilities = {
  stadiumLevel: ['Stadyum', 'stad'], training: ['Antrenman tesisi', 'tesis'],
  medical: ['Sağlık merkezi', 'saglik'], academy: ['Altyapı akademisi', 'akademi'],
  commercial: ['Ticari merkez', 'commercial'], analytics: ['Analitik', 'analytics'],
};
export const formations = Object.keys(nationalFormations);
export { clubRoles };
export const medicalSupport = (career, club) => facilityLevel(career, club, 'medical')
  + (clubState(career, club).physios ?? 0) * 2;


export const clubState = (career, club) => career.systems.clubRecords[club.id] ?? {};
export const isChair = (career, club) => presidentClubId(career) === club.id;
const mutableClub = (career, club) => career.systems.clubRecords[club.id] ??= {};
export const facilityLevel = (career, club, facility) => clubState(career, club)[facility]
  ?? (facility === 'training' ? career.facilities[club.id] : undefined) ?? (Number(club[clubFacilities[facility][1]]) || 0);

export const maintenanceCost = (career, club) => Math.max(0, (clubState(career, club).wear ?? 0) * 5000);

function automaticMaintenance(career, club) {
  const state = clubState(career, club);
  if (!state.autoMaintenance || !state.wear || !isChair(career, club)) return;
  const cost = maintenanceCost(career, club);
  const cash = clubBudget(career, club);
  if (cash < cost) return;
  state.cash = cash - cost;
  state.wear = 0;
  state.lastMaintenance = { year: career.year, week: career.week, cost };
  record(career, `${club.name} stadyum ve tesis bakımı otomatik yapıldı.`);
}

export function clubValue(career, club, roster) {
  const state = clubState(career, club);
  const squad = roster.reduce((sum, player) => sum + marketValue(career, player), 0);
  return Math.max(10000, careerRules.clubValuation(squad, clubBudget(career, club), state.investment || 0, (state.wear || 0) * 5000));
}

export function shareQuote(career, club, roster) {
  return Math.round(clubValue(career, club, roster) * 0.10);
}
export function sellShares(career, club, base) {
  const shares = career.holdings[club.id] ?? 0;
  const floor = isChair(career, club) ? careerRules.minimumSharesAfterSale(shares) : 0;
  const amount = Math.min(1000, shares - floor);
  if (amount <= 0) return floor ? 'Başkan olarak payını %51’in altına indiremezsin.' : 'Satabileceğin hisse yok.';
  career.holdings[club.id] -= amount;
  career.cash += Math.round(base * amount / 1000);
  record(career, `${club.name} hissesinin %${amount / 100}’ini sattın.`);
  return '';
}

export function clubDonation(career, club) {
  const amount = careerRules.donationFrom(career.cash);
  if (amount < 1) return 'Bağış için yeterli ajans kasası yok.';
  const cash = clubBudget(career, club);
  const state = mutableClub(career, club);
  career.cash -= amount;
  state.cash = cash + amount;
  state.relation = Math.min(10, (state.relation ?? 0) + 1);
  record(career, `${club.name} kulübüne bağış yaptın.`);
  return '';
}

export function chairAction(world, career, club, action, value) {
  if (!isChair(career, club)) return 'Bu karar için kulüp başkanı olmalısın.';
  const state = mutableClub(career, club);
  let cost = 0;
  const patch = {};
  if (Object.hasOwn(clubFacilities, action)) {
    const level = facilityLevel(career, club, action);
    if (level >= 20) return 'Tesis en yüksek seviyede.';
    cost = rounded((level + 1) * (action === 'stadiumLevel' ? 35000 : 15000));
    patch[action] = level + 1;
    patch.investment = (state.investment ?? 0) + cost;
  } else if (Object.hasOwn(clubRoles, action)) {
    if ((state[action] ?? 0) >= (action === 'coordinator' ? 1 : 5)) return 'Bu pozisyonda yeterli personel çalışıyor.';
    cost = clubRoles[action][1];
    patch[action] = (state[action] ?? 0) + 1;
  } else {
    switch (action) {
      case 'captain': {
        const squad = rosterIndex(world, career).get(club.id) ?? [];
        if (!squad.some(player => player.id === value)) return 'Kaptanı kulüp kadrosundan seç.';
        patch.captain = value;
        break;
      }
      case 'strategy':
        if (!Object.hasOwn(transferStrategies, value)) return 'Geçersiz transfer stratejisi.';
        patch.strategy = value;
        break;
      case 'coordinator-auto':
        if (!state.coordinator) return 'Önce transfer koordinatörü işe al.';
        patch.automaticRecruitment = !state.automaticRecruitment;
        break;
      case 'formation':
        if (value !== 'auto' && !formations.includes(value)) return 'Geçersiz diziliş.';
        patch.formation = value === 'auto' ? null : value;
        break;
      case 'ticket':
        if (!Number.isInteger(value) || value < 5 || value > 150) return 'Bilet fiyatı €5–150 arasında olmalı.';
        patch.ticket = value;
        break;
      case 'premium':
        if (!Number.isInteger(value) || value < 0 || value > 25000) return 'Takım primi €0–25.000 arasında olmalı.';
        patch.premium = value;
        break;
      case 'coach':
        cost = 30000;
        patch.coach = (state.coach ?? 0) + 1;
        if (patch.coach > 10) return 'Teknik ekip en yüksek seviyede.';
        patch.support = Math.min(100, (state.support ?? 65) + 8);
        break;
      case 'camp':
        if ((state.campUntil ?? 0) > turn(career)) return 'Takım hâlâ kampta.';
        cost = 22000;
        patch.campUntil = turn(career) + 5;
        break;
      case 'repair':
        if (!state.wear) return 'Bakım borcu yok.';
        cost = maintenanceCost(career, club);
        patch.wear = 0;
        patch.lastMaintenance = { year: career.year, week: career.week, cost };
        break;
      case 'auto-maintenance':
        state.autoMaintenance = !state.autoMaintenance;
        automaticMaintenance(career, club);
        record(career, `${club.name} otomatik tesis bakımı ${state.autoMaintenance ? 'açıldı' : 'kapatıldı'}.`);
        return '';
      case 'affiliate': {
        const affiliate = clubFor(world, value);
        if (!affiliate || affiliate.id === club.id || affiliate.ulke !== club.ulke
            || divisionFor(career, affiliate) === divisionFor(career, club) || affiliate.rep >= club.rep) {
          return 'Aynı ülkede, daha düşük seviyede ve farklı ligde bir kulüp seç.';
        }
        if (state.affiliate === affiliate.id) return 'Bu kulüple alt takım anlaşması var.';
        cost = 15000;
        patch.affiliate = affiliate.id;
        break;
      }
      default:
        return 'Geçersiz kulüp kararı.';
    }
  }
  const cash = clubBudget(career, club);
  const weeklyIncrease = clubRoles[action]?.[2] ?? (action === 'coach' ? 600
    : action === 'premium' ? Math.max(0, value - (state.premium ?? 0)) : 0);
  if (cost > 0 && cash < cost) return 'Kulüp kasasında yeterli bütçe yok.';
  if ((weeklyIncrease > 0 || Object.hasOwn(clubFacilities, action))
      && !canFundClubCommitment(career, club, weeklyPlayerWages(career, rosterIndex(world, career)), cost, weeklyIncrease)) {
    return 'Bu harcama sonrası kulübün maaş rezervi yetersiz.';
  }
  Object.assign(state, patch, { cash: cash - cost });
  const title = clubFacilities[action]?.[0] ?? clubRoles[action]?.[0] ?? ({
    formation: 'Diziliş', ticket: 'Bilet fiyatı', premium: 'Takım primi', coach: 'Teknik ekip',
    camp: 'Takım kampı', repair: 'Tesis bakımı', affiliate: 'Alt takım',
    strategy: 'Transfer stratejisi', 'coordinator-auto': 'Otomatik transfer', captain: 'Kaptan',
  })[action];
  record(career, `${club.name} · ${title} güncellendi.`);
  return '';
}

export function academyPlayer(world, career, club) {
  if (!isChair(career, club)) return 'Genç oyuncu çıkarmak için kulüp başkanı olmalısın.';
  const state = mutableClub(career, club);
  const level = facilityLevel(career, club, 'academy');
  if (state.youthYear === career.year) return 'Bu sezon akademiden zaten bir oyuncu çıkardın.';
  const cash = clubBudget(career, club);
  const fee = 7000;
  if (cash < fee) return 'Akademi için kulüp kasasında yeterli bütçe yok.';
  const local = world.pla_names.filter(item => item.nat === club.ulke);
  const pool = local.length ? local : world.pla_names;
  if (!pool.length) return 'Akademi isim havuzu bulunamadı.';
  const seed = career.systems.seed + club.id * 69 + career.year;
  const name = pool[Math.floor(chance(seed) * pool.length)].name;
  const ability = Math.min(72, 39 + level * 2 + Math.floor(chance(seed + 1) * 12));
  const nation = world.nats.find(item => item.id === club.ulke);
  const player = {
    id: 1000000000 + career.systems.youth.length, name, nat: club.ulke, club: club.id,
    age: 17,
    born: career.year - 17, ca: ability, pa: Math.min(95, ability + 13 + level),
    maas: 4000, value: (ability - 30) * 3000, sez_bit: career.year + 3,
    nclub: club.name, nnat: nation?.name, poz: Math.floor(chance(seed + 2) * 4),
    att: ability, def: ability, tec: ability, men: ability, phy: ability, spe: ability,
  };
  const canRegister = eligibleTransfer(world, career, player, club);
  career.systems.youth.push(player);
  recordAcademyGraduate(career, club.id, player.id, cash);
  if (!canRegister) career.players[player.id] = { ...profile(career, player), registrationPending: turn(career) };
  state.youthYear = career.year;
  state.cash = cash - fee;
  record(career, `${club.name} akademisinden ${name} çıktı.${canRegister ? '' : ' Kadro kaydı için kontenjan bekliyor.'}`);
  return '';
}

export function loanAffiliate(world, career, club, player) {
  if (!isChair(career, club)) return 'Kiralama için kulüp başkanı olmalısın.';
  if (!transferWindow(career.week)) return 'Alt takıma kiralama için kayıt dönemi açık olmalı.';
  const state = profile(career, player);
  const affiliate = clubFor(world, clubState(career, club).affiliate);
  if (!affiliate || affiliate.id === club.id || state.club !== club.id || ageAt(career, player) >= 24 || state.loan || state.retired) {
    return 'Uygun bir alt takım anlaşması ve 24 yaş altı kulüp oyuncusu gerekli.';
  }
  if (career.systems.pending[player.id] || career.systems.loanMarket?.[player.id]?.agreement) {
    return 'Oyuncunun kayıt bekleyen bir anlaşması var.';
  }
  const rosters = rosterIndex(world, career);
  if (!canReleaseFromSquad(career, player, rosters.get(club.id) ?? [])) return 'Gönderen kulüpte en az 11 kayıtlı oyuncu kalmalı.';
  if (!eligibleTransfer(world, career, player, affiliate, rosters.get(affiliate.id) ?? [])) return 'Alt takımın kadrosu veya yabancı oyuncu kotası dolu.';
  if (!canFundClubCommitment(career, affiliate, weeklyPlayerWages(career, rosters), 0, Math.round(annualSalary(career, player) / 52))) {
    return 'Alt takımın maaş rezervi yetersiz.';
  }
  const start = turn(career);
  recordClubLoan(career, { pid: player.id, from: club.id, to: affiliate.id, fee: 0 },
    clubBudget(career, club), clubBudget(career, affiliate), start);
  state.club = affiliate.id;
  state.loan = { club: club.id, start, until: career.year + 1 };
  delete state.registrationPending;
  career.players[player.id] = state;
  registerWaitingPlayers(world, career, club.id);
  record(career, `${player.name}, ${affiliate.name} kulübüne kiralandı.`);
  return '';
}

function homeGate(career, club, derby = false) {
  const state = clubState(career, club);
  const ticket = state.ticket ?? 20;
  const fans = state.fans ?? (Number(club.fans) || 2000);
  const capacity = 3500 + facilityLevel(career, club, 'stadiumLevel') * 6500;
  const crowd = Math.min(capacity, Math.round(fans * (state.support ?? 65) / 100
    * Math.max(0.25, 1 - (ticket - 20) * 0.006) * (derby ? 1.18 : 1)));
  return crowd * ticket;
}

export function clubMatchIncome(career, home, away, homeGoals, awayGoals, derby = false) {
  for (const [club, scored, conceded, atHome] of [[home, homeGoals, awayGoals, true], [away, awayGoals, homeGoals, false]]) {
    const state = mutableClub(career, club);
    const cash = clubBudget(career, club);
    const support = state.support ?? 65;
    const fans = state.fans ?? (Number(club.fans) || 2000);
    const ticketIncome = atHome ? homeGate(career, club, derby) : 0;
    const premium = scored > conceded ? state.premium ?? 0 : 0;
    if (atHome) state.lastGate = ticketIncome;
    state.cash = cash + ticketIncome + facilityLevel(career, club, 'commercial') * 1500 - premium;
    state.fans = Math.max(100, fans + (scored > conceded ? 150 : scored < conceded ? -65 : 10));
    state.support = Math.min(100, Math.max(0, support + (scored > conceded ? 3 : scored < conceded ? -4 : 0)));
  }
}

export function seasonClubMaintenance(world, career) {
  for (const [id, state] of Object.entries(career.systems.clubRecords)) {
    const club = clubFor(world, Number(id));
    if (club && isChair(career, club)) {
      state.wear = (state.wear ?? 0) + 1;
      automaticMaintenance(career, club);
    }
  }
}

export function weeklyClubPayroll(world, career, rosters, lightHomeClubs) {
  const wages = weeklyPlayerWages(career, rosters);
  const active = new Set(career.systems.activeLeagues);
  const leagues = new Map(world.ligs.map(league => [league.id, league]));
  const funded = new Set([...rosters.keys(), ...wages.keys(), ...Object.keys(career.holdings).map(Number)]);
  for (const [id, state] of Object.entries(career.systems.clubRecords)) {
    if (weeklyStaffCost(state) > 0 || state.contractSettlements?.length) funded.add(Number(id));
    if (!funded.has(Number(id)) && state.weeklyPayroll > 0) state.weeklyPayroll = 0;
  }
  for (const id of funded) {
    const club = clubFor(world, id);
    if (!club) continue;
    const state = mutableClub(career, club);
    const division = divisionFor(career, club);
    const league = leagues.get(division);
    const rating = league ? leagueReputation(career, league) : 0;
    const members = Math.round((Number(club.uye) || 0) * (state.support ?? 65) / 220);
    const media = league ? Math.round((100 + rating ** 5 * 65 + club.rep ** 4 * 40) / Math.max(1, league.seviye ?? 1)) : 0;
    const gate = league?.tip === 1 ? homeGate(career, club) : 0;
    // The payroll model averages roughly 18 home league dates across 52 weeks.
    const estimatedGate = Math.round(gate * 18 / 52);
    const gateIncome = active.has(division) ? 0
      : lightHomeClubs ? (lightHomeClubs.has(id) ? gate : 0) : estimatedGate;
    const squadValue = (rosters.get(club.id) ?? []).reduce((value, player) => value + marketValue(career, player), 0);
    const commercial = league ? Math.round((squadValue * 0.055 + club.rep ** 4 * 12000
      + facilityLevel(career, club, 'commercial') * club.rep * 60000) / 52) : 0;
    state.weeklyMedia = media;
    state.weeklyMembers = members;
    state.weeklyProjectedGate = estimatedGate;
    state.weeklyCommercial = commercial;
    state.weeklyPayroll = (wages.get(club.id) ?? 0) + weeklyStaffCost(state);
    const cash = clubBudget(career, club);
    recordClubPayroll(career, club.id, cash, state.weeklyPayroll);
    state.cash = cash - state.weeklyPayroll - payClubSettlements(state) + members + media + gateIncome + commercial;
    automaticMaintenance(career, club);
  }
}
