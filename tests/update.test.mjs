import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  annualSalary, buyShares, clubBudget, clubFor, contact, leagueReputation, newCareer, offers, playerPotential,
  playerAgency, presidentClubId, profile, restoreCareer, rivalFunds, rosterIndex, setClubPresidency, sign, transfer, leagueSeason, turn,
} from '../public/engine.mjs';
import { academyPlayer, chairAction, seasonClubMaintenance, sellShares, shareQuote } from '../public/clubs.mjs';
import { activeSponsor, advanceCareer, changeNation, companyAction, delegateTransfer, electionAction, injuryRisk, playerSponsorLimit, scoutNation,
  renewContract, sponsorDeal, sponsorOfficeAction, sponsorOffers, sponsorTermination } from '../public/agency.mjs';
import { clubLineup, competitionState } from '../public/competitions.mjs';
import { nationalLineup } from '../public/tournaments.mjs';
import { seedLeagueRosters } from '../public/roster-seeding.mjs';
import { changeClubMorale, dressingRoom } from '../public/dressing-room.mjs';
import { passAgencyToHeir } from '../public/agency-succession.mjs';
import { penaltyShootout } from '../public/match-effects.mjs';
import { injuryDuration, trainingRate } from '../public/player-character.mjs';
import { federationPresidentId } from '../public/federation-office.mjs';
import { changeTransferListing } from '../public/transfer-list.mjs';
import { recruitForRivalAgencies, reviewRepresentation } from '../public/representation.mjs';
import { closeContinentalSeason, continentalRankings, continentalSlots, payContinentalRound } from '../public/competition-finance.mjs';
import { managerFor, managerResult } from '../public/coaches.mjs';
import { assignScout, discoverPlayers, employedScouts, scoutAction, scoutAssignmentTerms, scoutCandidates } from '../public/scouting.mjs';
import { companyOffering, companyStakeValue, executeCompanyOffering } from '../public/company-finance.mjs';
import { agencyRanking } from '../public/agency-ranking.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));
const player = world.Players2.find(item => item.id === 20801);

test('new careers receive an affordable youth recommendation automatically and keep it across reload', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [];
  assert.equal(advanceCareer(world, career).discoveries, 1);
  const [discovery] = career.systems.playerDiscoveries;
  const recommended = world.Players2.find(item => item.id === discovery.id);
  assert(recommended.age >= 16 && recommended.age <= 23);
  assert.equal(playerAgency(career, recommended), -1);
  assert(!career.players[recommended.id]?.signed);
  assert(discovery.low <= playerPotential(career, recommended) && playerPotential(career, recommended) <= discovery.high);
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert.equal(discoverPlayers(world, restored, world.Players2), 0);
  for (let week = 2; week < 6; week++) advanceCareer(world, restored);
  assert.equal(restored.systems.playerDiscoveries.length, 2);
  assert.notEqual(restored.systems.playerDiscoveries[0].id, discovery.id);
});

test('idle scouts add regional prospects, while assigned scouts and unavailable players are excluded', () => {
  const career = newCareer('Players2', 20);
  career.systems.staff.scout = 2;
  career.week = 2;
  const [available, busy] = employedScouts(world, career);
  busy.task = { nation: 175, due: 4 };
  const notable = world.Players2.find(item => item.age < 22 && item.pa >= 80);
  career.players[notable.id] = { signed: true, club: notable.club, ability: notable.ca };
  const cash = career.cash;
  const count = discoverPlayers(world, career, world.Players2);
  const findings = career.systems.playerDiscoveries;
  assert.equal(count, 2);
  assert.equal(career.cash, cash);
  assert(findings.every(item => item.id !== notable.id && item.source !== busy.name));
  const fromScout = findings.find(item => item.source === available.name);
  const scouted = world.Players2.find(item => item.id === fromScout.id);
  assert.equal(world.nats.find(item => item.id === scouted.nat).kita, available.region);
  assert(busy.task);
});

test('named scouts have independent assignments, wages and persistent reports', () => {
  const career = newCareer('Players2', 20);
  career.scout = 2;
  career.cash = 160000;
  career.systems.activeLeagues = [];
  const candidates = scoutCandidates(world, career);
  assert(candidates[0].quality >= candidates[1].quality);
  for (const candidate of candidates.slice(0, 2)) assert.equal(scoutAction(world, career, candidate.id, 'hire'), '');
  assert(scoutAction(world, career, candidates[2].id, 'hire'));
  const team = employedScouts(world, career);
  const specialist = world.nats.find(nation => nation.id > 0 && nation.kita === team[0].region
    && world.Players2.some(player => player.nat === nation.id && player.age < 24));
  const outside = world.nats.find(nation => nation.id > 0 && nation.kita !== team[1].region
    && world.Players2.some(player => player.nat === nation.id && player.age < 24));
  assert.equal(scoutAssignmentTerms(world, team[0], specialist.id).weeks, 2);
  assert.equal(scoutAssignmentTerms(world, team[1], outside.id).weeks, 3);
  assert.equal(assignScout(world, career, team[0].id, specialist.id), '');
  assert.equal(assignScout(world, career, team[1].id, outside.id), '');
  assert(assignScout(world, career, team[0].id, outside.id));
  assert(scoutAction(world, career, team[1].id, 'release'));
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  advanceCareer(world, restored);
  assert.equal(restored.systems.accounts[0].staffExpense, team[0].weekly + team[1].weekly);
  assert.equal(restored.systems.scoutReports, undefined);
  advanceCareer(world, restored);
  assert.equal(restored.systems.scoutReports.length, 1);
  assert.equal(restored.systems.scoutReports[0].scout, team[0].name);
  assert(restored.systems.scoutReports[0].results.every(row => row.low <= row.estimate && row.estimate <= row.high));
  advanceCareer(world, restored);
  assert.equal(restored.systems.scoutReports.length, 2);
  assert.equal(restored.systems.scoutReports[0].scout, team[1].name);
  assert.equal(scoutAction(world, restored, team[0].id, 'release'), '');
  assert.equal(restored.systems.staff.scout, 1);
});

test('legacy scouting personnel and in-progress country reports remain usable', () => {
  const career = newCareer('Players2', 20);
  career.systems.activeLeagues = [];
  career.systems.staff.scout = 1;
  const turkey = world.nats.find(nation => nation.kisa === 'TUR');
  assert.equal(scoutNation(world, career, turkey.id), '');
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  advanceCareer(world, restored);
  assert.equal(restored.systems.accounts[0].staffExpense, 280);
  assert.equal(employedScouts(world, restored).length, 1);
  advanceCareer(world, restored);
  const report = restored.systems.scouting[turkey.id];
  assert.equal(report.completedAt, turn(restored));
  assert(report.ids.length > 0);
});

test('a company offering pays net proceeds once and shares later income and sale value by ownership', () => {
  const career = newCareer('Players2', 20);
  career.cash = 250000;
  career.systems.activeLeagues = [];
  assert.equal(companyAction(career, 0, 'sports', 'create'), '');
  const company = career.systems.companies[0];
  const opening = career.cash;
  const oldRank = agencyRanking(world, career).find(row => row.id === -1);
  assert(executeCompanyOffering(career, company.id, 50));
  assert.equal(career.cash, opening);
  const quote = companyOffering(company, 40);
  assert.equal(quote.gross, 34000);
  assert.equal(quote.fee, 3040);
  assert.equal(executeCompanyOffering(career, company.id, 40), '');
  assert.equal(career.cash, opening + quote.net);
  assert.equal(company.ownership, 60);
  assert.equal(companyStakeValue(company), 51000);
  assert(executeCompanyOffering(career, company.id, 10));
  assert.equal(career.cash, opening + quote.net);
  assert.equal(agencyRanking(world, career).find(row => row.id === -1).value, oldRank.value - quote.fee);
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  const full = structuredClone(restored);
  full.systems.companies[0].ownership = 100;
  advanceCareer(world, restored);
  advanceCareer(world, full);
  assert.equal(restored.systems.accounts[0].companyIncome, Math.round(full.systems.accounts[0].companyIncome * 0.6));
  const value = companyStakeValue(restored.systems.companies[0]);
  const beforeSale = restored.cash;
  assert.equal(companyAction(restored, company.id, '', 'sell'), '');
  assert.equal(restored.cash - beforeSale, Math.round(value * 0.9 / 100) * 100);
});

test('one federation presidency and candidacy are enforced and resignation preserves national development', () => {
  const career = newCareer('Players2', 20);
  career.respect = 300;
  career.week = 24;
  career.systems.activeLeagues = [];
  const turkey = world.nats.find(item => item.kisa === 'TUR');
  const england = world.nats.find(item => item.kisa === 'ENG');
  assert.equal(electionAction(world, career, 'stand', turkey.id), '');
  assert(electionAction(world, career, 'stand', england.id));
  advanceCareer(world, career);
  assert.equal(federationPresidentId(career), turkey.id);
  assert(electionAction(world, career, 'stand', england.id));
  career.systems.federations[turkey.id].development = 4;
  assert.equal(electionAction(world, career, 'resign', turkey.id), '');
  assert.equal(career.systems.federations[turkey.id].development, 4);
  assert.equal(electionAction(world, career, 'stand', england.id), '');
  assert.equal(electionAction(world, career, 'withdraw', england.id), '');
  assert.equal(federationPresidentId(career), null);
  const legacy = newCareer('Players2', 20);
  legacy.systems.federations[turkey.id] = { president: true, since: 2, development: 3 };
  legacy.systems.federations[england.id] = { president: true, since: 4, development: 8 };
  const restored = restoreCareer(legacy);
  assert.equal(federationPresidentId(restored), england.id);
  assert.equal(restored.systems.federations[turkey.id].president, false);
  assert.equal(restored.systems.federations[turkey.id].development, 3);
});

test('transfer-list decisions respect the selling club, pending deals and club authority', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  const recruit = world.Players2.find(item => item.club === club.id && item.ca >= 80);
  const state = career.players[recruit.id] = { signed: true, club: club.id, ability: recruit.ca, trust: 125, contract: career.year + 3 };
  career.systems.clubRecords[club.id] = { captain: recruit.id };
  assert.equal(changeTransferListing(world, career, recruit, 'list'), '');
  assert.equal(state.transferListRequest.accepted, false);
  assert(changeTransferListing(world, career, recruit, 'list'));
  career.week = 5;
  career.systems.clubRecords[club.id].relation = 6;
  career.systems.negotiations[recruit.id] = { 1: { fee: 1000 } };
  assert.equal(changeTransferListing(world, career, recruit, 'list'), '');
  assert.equal(state.listed, true);
  assert.equal(career.systems.negotiations[recruit.id], undefined);
  assert(changeTransferListing(world, career, recruit, 'unlist', club));
  career.holdings[club.id] = 5100;
  career.systems.pending[recruit.id] = {};
  assert(changeTransferListing(world, career, recruit, 'unlist', club));
  delete career.systems.pending[recruit.id];
  assert.equal(changeTransferListing(world, career, recruit, 'unlist', club), '');
  assert.equal(state.listed, false);
  assert(state.relistAfter > turn(career));
});

test('representation warnings survive reload, allow recovery and distinguish release from poaching', () => {
  const fresh = newCareer('Players2', 20);
  fresh.respect = 0;
  fresh.players[player.id] = { signed: true, club: player.club, ability: player.ca, trust: 52 };
  reviewRepresentation(world, fresh, player, fresh.players[player.id]);
  const career = restoreCareer(JSON.parse(JSON.stringify(fresh)));
  const state = career.players[player.id];
  career.week = 3;
  reviewRepresentation(world, career, player, state);
  assert.equal(state.signed, true);
  state.trust = 105;
  reviewRepresentation(world, career, player, state);
  assert.equal(state.representationWarning, undefined);
  state.trust = 51;
  reviewRepresentation(world, career, player, state);
  career.week = 6;
  const before = career.cash;
  reviewRepresentation(world, career, player, state);
  assert.equal(state.signed, false);
  assert(state.rival >= 0);
  assert(career.cash > before);
  const other = world.Players2.find(item => item.id === 70700);
  const severe = career.players[other.id] = { signed: true, club: other.club, ability: other.ca, trust: 10 };
  career.systems.pending[other.id] = { fee: 100 };
  reviewRepresentation(world, career, other, severe);
  assert.equal(severe.signed, true);
  career.week = 9;
  reviewRepresentation(world, career, other, severe);
  assert.equal(severe.rival, -1);
  assert.equal(career.systems.pending[other.id], undefined);
});

test('rival agencies recruit and poach with compensation and a persistent market history', () => {
  const career = newCareer('Players2', 20);
  career.week = 4;
  const candidates = world.Players2.filter(item => item.ca >= 52 && item.ca < 85).slice(0, 170);
  const original = candidates.map(item => [item.id, playerAgency(career, item)]);
  const budgets = Array.from({ length: 70 }, (_, id) => rivalFunds(career, id));
  recruitForRivalAgencies(world, career, candidates);
  const moves = career.systems.agencyMoves ?? [];
  assert(moves.some(move => move.from === -1));
  assert(moves.some(move => move.from >= 0 && move.fee > 0));
  const expected = [...budgets];
  for (const move of moves) {
    assert.equal(move.from, original.find(([id]) => id === move.player)[1]);
    expected[move.to] -= move.payment;
    if (move.from >= 0) expected[move.from] += move.fee;
  }
  assert.deepEqual(expected, expected.map((_, id) => rivalFunds(career, id)));
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  for (const move of moves) assert.equal(playerAgency(restored, candidates.find(item => item.id === move.player)), move.to);
});

test('cup awards and continental coefficients affect income and future slots without duplicate payments', () => {
  const career = newCareer('Players2', 20);
  const definition = world.ligs.find(item => item.tip === 2 && item.kita === 1 && item.seviye === 1);
  const countries = ['TUR', 'ENG', 'ESP', 'ITA', 'FRA'].map(code => world.ligs.find(item => item.tip === 1 && item.ulke === code && item.seviye === 1));
  const teams = countries.map(league => world.clubs.find(item => item.lig === league.id));
  const results = teams.slice(1).map(team => ({
    home: teams[0].id, away: team.id, aGoals: 2, bGoals: 0, winnerId: teams[0].id,
  }));
  const before = clubBudget(career, teams[0]);
  payContinentalRound(world, career, definition, 'Grup · 1', [results[0]]);
  const after = clubBudget(career, teams[0]);
  assert(after > before);
  payContinentalRound(world, career, definition, 'Grup · 1', [results[0]]);
  assert.equal(clubBudget(career, teams[0]), after);
  const state = competitionState(career);
  state.cups[`cup-${definition.id}`] = { rounds: [{ stage: 'Grup · 1', matches: results }] };
  closeContinentalSeason(world, career, state);
  assert(career.systems.clubRecords[teams[0].id].competitionIncome.some(row => row.kind === 'ranking'));
  const next = clubBudget(career, teams[0]);
  closeContinentalSeason(world, career, state);
  assert.equal(clubBudget(career, teams[0]), next);
  career.year++;
  assert.equal(continentalRankings(career, 1)[0].country, 'TUR');
  assert.deepEqual(continentalSlots(career, countries[0]), [4, 2, 1]);
  assert.deepEqual(continentalSlots(career, { ...countries[0], cham: 1, uefa: 2, conf: 0, customFormat: true }), [1, 2, 0]);
});

test('auto maintenance spends club funds and repeated losses end the active coach job', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  career.holdings[club.id] = 5100;
  let state = career.systems.clubRecords[club.id] = { cash: 21000, wear: 3, support: 16 };
  assert.equal(chairAction(world, career, club, 'auto-maintenance'), '');
  assert.equal(state.wear, 0);
  assert.equal(state.cash, 6000);
  seasonClubMaintenance(world, career);
  assert.equal(state.cash, 1000);
  seasonClubMaintenance(world, career);
  assert.equal(state.wear, 1);
  const original = managerFor(world, career, club);
  for (let week = 1; week <= 5; week++) {
    career.week = week;
    managerResult(world, career, club, 0, 2);
  }
  assert.equal(original.club, null);
  assert.equal(original.jobs.at(-1).endWeek, 5);
  const caretaker = managerFor(world, career, club);
  assert.notEqual(caretaker.id, original.id);
  assert.equal(caretaker.caretaker, true);
  state = restoreCareer(JSON.parse(JSON.stringify(career))).systems.clubRecords[club.id];
  assert.equal(state.manager, caretaker.id);
});

test('active lower-league squads are filled once, retaining original data and saved players', () => {
  const career = newCareer('Players2', 20);
  const top = clubFor(world, 2186);
  const baseline = rosterIndex(world, career).get(top.id).map(player => player.id);
  const lower = world.clubs.filter(club => [55, 112].includes(club.lig));
  assert.equal(lower.length, 36);
  seedLeagueRosters(world, career);
  const rosters = rosterIndex(world, career);
  assert.deepEqual(rosters.get(top.id).map(player => player.id), baseline);
  for (const club of lower) {
    assert.equal(rosters.get(club.id).length, 18);
    assert.equal(rosters.get(club.id).filter(player => player.poz === 0).length, 2);
    assert.equal(clubLineup(career, club, rosters.get(club.id)).players.length, 11);
  }
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  seedLeagueRosters(world, restored);
  assert.deepEqual(restored.systems.youth, career.systems.youth);
  advanceCareer(world, restored);
  const playedLower = [55, 112].flatMap(id => competitionState(restored).lineups[id] ?? []);
  assert(playedLower.length > 0);
  assert(playedLower.every(match => match.homePlayers.length >= 11 && match.awayPlayers.length >= 11));
});

test('transfer coordinator honors authority, strategy, registration and recruitment records', () => {
  const career = newCareer('Players2', 20);
  const club = world.clubs.find(item => item.lig === 55 && item.id > 0);
  seedLeagueRosters(world, career);
  const recruit = world.Players2.find(item => item.ca === 64);
  career.players[recruit.id] = { club: 0, ability: recruit.ca, listed: true };
  assert(delegateTransfer(world, career, club));
  career.holdings[club.id] = 5100;
  assert.equal(chairAction(world, career, club, 'coordinator'), '');
  assert.equal(chairAction(world, career, club, 'strategy', 'young'), '');
  assert.equal(career.systems.clubRecords[club.id].strategy, 'young');
  career.systems.clubRecords[club.id].cash = 10000000;
  career.week = 14;
  assert(delegateTransfer(world, career, club));
  career.week = 26;
  assert.equal(delegateTransfer(world, career, club), '');
  assert.equal(career.players[recruit.id].club, club.id);
  assert.equal(career.systems.clubRecords[club.id].recruitmentSuccesses, 1);
  assert(delegateTransfer(world, career, club));
});

test('unhappy captain and recent arrivals change squad cohesion and morale', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  const squad = rosterIndex(world, career).get(club.id);
  const captain = squad[0];
  const base = dressingRoom(career, club, squad);
  career.holdings[club.id] = 5100;
  assert.equal(chairAction(world, career, club, 'captain', captain.id), '');
  const fresh = { ...squad[1], id: 700000 };
  career.players[captain.id] = { ...captain, ability: captain.ca, listed: true, withoutMinutes: 6 };
  career.players[fresh.id] = { club: club.id, ability: fresh.ca, lastTransfer: 1 };
  const mood = dressingRoom(career, club, [captain, fresh, ...squad.slice(2)]);
  assert(mood.morale < base.morale);
  assert(mood.cohesion < base.cohesion);
  changeClubMorale(career, club.id, 4);
  assert(dressingRoom(career, club, squad).morale > mood.morale);
});

test('sponsor slots coexist, terminate independently and fund federation clubs', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  const nation = world.nats.find(item => item.kisa === 'ENG');
  career.holdings[club.id] = 5100;
  career.systems.federations[nation.id] = { president: true };
  for (const slot of ['shirt', 'stadium']) {
    const offer = sponsorOffers(world, career, club, 'club', slot)[0];
    assert.equal(sponsorDeal(world, career, club, 'club', offer.index, slot), '');
    assert(activeSponsor(career, club, 'club', slot));
  }
  const stadium = activeSponsor(career, club, 'club', 'stadium');
  const budget = clubBudget(career, club);
  assert.equal(sponsorDeal(world, career, club, 'club', null, 'stadium', 'end'), '');
  assert.equal(clubBudget(career, club), budget - sponsorTermination(career, stadium));
  assert(activeSponsor(career, club, 'club', 'shirt'));
  const offer = sponsorOffers(world, career, nation, 'federation')[0];
  assert.equal(sponsorDeal(world, career, nation, 'federation', offer.index), '');
  const recipient = world.clubs.find(item => item.id !== club.id && item.ulke === nation.id && item.lig === 1);
  career.systems.activeLeagues = [];
  const baseline = structuredClone(career);
  baseline.systems.sponsors = baseline.systems.sponsors.filter(deal => deal.type !== 'federation');
  advanceCareer(world, career);
  advanceCareer(world, baseline);
  assert(clubBudget(career, recipient) > clubBudget(baseline, recipient));
});

test('federation investment improves the reputation of multiple domestic leagues', () => {
  const career = newCareer('Players2', 20);
  const nation = world.nats.find(item => item.kisa === 'TUR');
  career.systems.federations[nation.id] = { president: true };
  assert.equal(electionAction(world, career, 'develop', nation.id), '');
  for (const id of [13, 55, 112]) {
    const league = world.ligs.find(item => item.id === id);
    assert.equal(leagueReputation(career, league), league.rep + 0.25);
  }
  const foreign = world.ligs.find(item => item.id === 1);
  assert.equal(leagueReputation(career, foreign), foreign.rep);
  const active = leagueSeason(world, 55, career.year, career.week, career, true).fixtures[0].away;
  const baseline = newCareer('Players2', 20);
  advanceCareer(world, career);
  advanceCareer(world, baseline);
  assert(career.systems.clubRecords[active.id].weeklyMedia > baseline.systems.clubRecords[active.id].weeklyMedia);
  assert(clubBudget(career, active) > clubBudget(baseline, active));
});

test('unsigned veterans retire and youth intake replenishes their club across saves', () => {
  const career = newCareer('Players2', 20);
  career.year = 2035;
  career.week = 52;
  const original = world.Players2.find(item => item.name === 'Cristiano Ronaldo');
  career.holdings[original.club] = 6000;
  const rosters = rosterIndex(world, career);
  for (const veteran of rosters.get(original.club)) {
    career.players[veteran.id] = { club: veteran.club, ability: veteran.ca, contract: career.year + 2, retired: veteran.id !== original.id };
  }
  advanceCareer(world, career);
  assert.equal(profile(career, original).retired, true);
  assert.equal(profile(career, original).club, 0);
  assert(career.systems.youth.some(item => item.id >= 300000000 && item.club === original.club && item.born >= 2016));
  const restored = restoreCareer(JSON.parse(JSON.stringify(career)));
  assert.equal(profile(restored, original).retired, true);
  assert(rosterIndex(world, restored).get(original.club).some(player => player.id >= 300000000));
  assert.equal(new Set(restored.systems.youth.map(player => player.id)).size, restored.systems.youth.length);
});

test('clubs outside user ownership settle wages, media and match receipts', () => {
  const career = newCareer('Players2', 20);
  const fixture = leagueSeason(world, 1, career.year, career.week, career, true).fixtures[0];
  const opening = clubBudget(career, fixture.home);
  advanceCareer(world, career);
  const state = career.systems.clubRecords[fixture.home.id];
  assert(state.lastGate > 0);
  assert(state.weeklyPayroll > 0);
  assert(state.weeklyMedia > 0);
  assert.equal(state.cash, opening + state.lastGate + state.weeklyMedia + state.weeklyMembers + state.weeklyCommercial - state.weeklyPayroll
    + 1500 * (Number(fixture.home.commercial) || 0));
});

test('national squads reserve the goalkeeper position and record competition statistics', async () => {
  const { nationalRoster } = await import('../public/tournaments.mjs');
  const career = newCareer('Players2', 20);
  const scotland = world.nats.find(item => item.kisa === 'SCO');
  const chosen = nationalRoster(world, career, scotland.id);
  assert(chosen.some(player => player.poz === 0));
  for (const goalkeeper of chosen.filter(player => player.poz === 0)) {
    career.players[goalkeeper.id] = { club: goalkeeper.club, ability: goalkeeper.ca, injuredUntil: 4 };
  }
  assert(nationalRoster(world, career, scotland.id).every(player => !career.players[player.id]?.injuredUntil));
  career.year = 2028;
  for (const week of [7, 10, 14]) {
    career.week = week;
    advanceCareer(world, career);
  }
  const competition = competitionState(career);
  assert(Object.values(competition.nationalStats).some(row => row.appearances > 0));
  assert(Object.values(competition.clubCupStats).some(row => row.appearances > 0));
  const match = Object.values(competition.cups).flatMap(cup => cup.rounds.flatMap(round => round.matches))
    .find(row => row.players?.[0]?.length && row.players?.[1]?.length);
  assert.equal(match.players[0].reduce((goals, player) => goals + player[2], 0), match.aGoals);
  assert.equal(match.players[1].reduce((goals, player) => goals + player[2], 0), match.bGoals);
});

test('one club presidency is allowed and resignation preserves shares', () => {
  const career = newCareer('Players2', 20);
  const first = clubFor(world, 2186);
  const second = clubFor(world, 2192);
  career.week = 10;
  career.cash = 10000000;
  career.holdings[first.id] = 5000;
  career.holdings[second.id] = 5000;
  assert.equal(buyShares(career, first, 100000), '');
  const originalCash = career.cash;
  assert(buyShares(career, second, 100000));
  assert.equal(career.cash, originalCash);
  assert(setClubPresidency(career, first, 'resign'));
  career.week = 14;
  assert.equal(setClubPresidency(career, first, 'resign'), '');
  assert.equal(career.holdings[first.id], 6000);
  assert.equal(presidentClubId(career), null);
  assert.equal(buyShares(career, second, 100000), '');
  assert.equal(presidentClubId(restoreCareer(JSON.parse(JSON.stringify(career)))), second.id);
});

test('injury, training, salary and penalty traits affect their corresponding calculations', () => {
  const career = newCareer('Players2', 20);
  const player = world.Players2.find(item => item.id === 70700);
  const state = career.players[player.id] = { club: player.club, ability: player.ca, salary: 100000,
    trust: 125, contract: career.year, signed: true, traitsAdded: [14, 46] };
  const baseRisk = injuryRisk(career, { ...player, id: -1, karakter: '[]' });
  assert(injuryRisk(career, player) <= baseRisk / 2);
  assert.equal(injuryDuration([11], [], 0, 3), 6);
  assert(trainingRate(career, { ...player, age: 20 }, [32], [50], true) > 1.8);
  assert.equal(renewContract(world, career, player), '');
  assert.equal(state.salary, 120800);
  const team = id => Array.from({ length: 11 }, (_, i) => ({ id: id + i, ca: 65, poz: i === 0 ? 0 : 3 }));
  const a = team(700000);
  const b = team(710000);
  const baseline = Array.from({ length: 100 }, (_, seed) => penaltyShootout(career, a, b, seed * 31));
  career.players[a[0].id] = { ability: 65, traitsAdded: [39] };
  const advantaged = Array.from({ length: 100 }, (_, seed) => penaltyShootout(career, a, b, seed * 31));
  const wins = scores => scores.filter(([home, away]) => home > away).length;
  assert(wins(advantaged) > wins(baseline));
});

test('office expansion, awards and staff automation open additional player sponsor contracts', () => {
  const career = newCareer('Players2', 20);
  career.cash = 500000;
  career.players[player.id] = { club: player.club, ability: player.ca, trust: 125, signed: true };
  const report = competitionState(career);
  report.pastStats = [{ year: career.year - 1, awards: { player: { id: player.id } } }];
  const offer = sponsorOffers(world, career, player, 'player', 'player')[0];
  assert(offer.special && offer.upfront > 0);
  assert.equal(sponsorDeal(world, career, player, 'player', offer.index), '');
  assert.equal(playerSponsorLimit(career), 1);
  assert.equal(sponsorOfficeAction(career, 'expand'), '');
  assert.equal(playerSponsorLimit(career), 2);
  career.systems.staff.negotiator = 1;
  assert.equal(sponsorOfficeAction(career, 'auto'), '');
  advanceCareer(world, career);
  const second = activeSponsor(career, player, 'player', 'player-2');
  assert(second);
  assert.notEqual(second.name, offer.name);
  assert.equal(career.players[player.id].sponsorMilestones.length, 1);
});

test('hard-mode succession transfers the career and removes leadership without replacing the world', () => {
  const career = newCareer('Players2', 20, 'hard');
  career.year = 2030;
  career.week = 28;
  career.cash = 1000000;
  career.respect = 100;
  career.holdings[2186] = 6500;
  career.systems.federations[175] = { president: true, development: 2 };
  career.systems.companies = [{ id: 1 }];
  career.systems.personalAssets = { home: 3, car: 1, education: 4 };
  career.players[player.id] = { signed: true, trust: 100, club: player.club, ability: player.ca };
  assert(passAgencyToHeir(career, 'Deniz', false));
  assert.equal(passAgencyToHeir(career, 'Deniz', true), '');
  assert.equal(career.year, 2030);
  assert.equal(career.week, 28);
  assert.equal(career.cash, 400000);
  assert.equal(career.respect, 40);
  assert.equal(career.players[player.id].trust, 70);
  assert.equal(career.systems.personalAssets.education, 2);
  assert.equal(presidentClubId(career), null);
  assert.equal(career.systems.federations[175].president, false);
  assert.equal(career.systems.federations[175].development, 2);
  assert.equal(career.systems.companies.length, 0);
  assert.equal(restoreCareer(JSON.parse(JSON.stringify(career))).systems.agentName, 'Deniz');
});

test('automatic club and national formations fit available players and respect manual choices', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  const nation = world.nats.find(item => item.kisa === 'TUR');
  const roster = (counts, start) => counts.flatMap((count, poz) =>
    Array.from({ length: count }, (_, index) => ({ id: start + poz * 10 + index, poz, ca: 65, pa: 65 })));
  const withWingers = roster([1, 3, 4, 3], 50000);
  const withDefenders = roster([1, 5, 4, 1], 50100);
  assert.equal(clubLineup(career, club, withWingers).formation, '3-4-3');
  assert.equal(clubLineup(career, club, withDefenders).formation, '5-4-1');
  assert.equal(nationalLineup(withDefenders, career, nation.id).formation, '5-4-1');
  const merged = [...withWingers, ...withDefenders];
  for (const injured of withWingers.filter(item => item.poz === 3)) {
    career.players[injured.id] = { injuredUntil: 1000000, ability: injured.ca };
  }
  const lineup = clubLineup(career, club, merged);
  assert.equal(lineup.players.length, 11);
  assert.equal(lineup.formation, '4-5-1');
  assert.equal(lineup.players.filter(item => item.poz === 3).length, 1);
  career.holdings[club.id] = 5100;
  assert.equal(chairAction(world, career, club, 'formation', '4-2-3-1'), '');
  assert.equal(clubLineup(restoreCareer(JSON.parse(JSON.stringify(career))), club, merged).formation, '4-2-3-1');
  assert.equal(chairAction(world, career, club, 'formation', 'auto'), '');
  assert.equal(clubLineup(career, club, merged).formation, '4-5-1');
  career.systems.federations[nation.id] = { president: true };
  assert.equal(electionAction(world, career, 'formation', nation.id, '4-4-2'), '');
  assert.equal(nationalLineup(withDefenders, career, nation.id).formation, '4-4-2');
  assert.equal(electionAction(world, career, 'formation', nation.id, 'auto'), '');
  assert.equal(nationalLineup(withDefenders, career, nation.id).formation, '5-4-1');
});

test('previous career save preserves career data and receives new defaults', () => {
  const saved = newCareer('Players25', 20);
  saved.cash = 182000;
  saved.players[20801] = { signed: true, trust: 118, club: 3256, ability: 85 };
  delete saved.systems;
  const restored = restoreCareer(saved);
  assert.equal(restored.cash, 182000);
  assert.equal(restored.dataset, 'Players25');
  assert.equal(restored.players[20801].trust, 118);
  assert.deepEqual(restored.systems.activeLeagues, [1, 13, 55, 112]);
  const first = playerPotential(restored, player);
  assert.equal(playerPotential(restoreCareer(JSON.parse(JSON.stringify(restored))), player), first);
});

test('club presidency applies the buy window, tax and ownership floor', () => {
  const career = newCareer('Players2', 20);
  const club = clubFor(world, 2186);
  career.cash = 1000000000;
  const quote = shareQuote(career, club, world.Players2.filter(item => item.club === club.id));
  assert(buyShares(career, club, quote));
  career.week = 10;
  const opening = career.cash;
  for (let count = 0; count < 6; count++) assert.equal(buyShares(career, club, quote), '');
  assert.equal(career.cash, opening - 6 * Math.round(quote * 1.03));
  assert.equal(chairAction(world, career, club, 'formation', '3-5-2'), '');
  assert.equal(academyPlayer(world, career, club), '');
  assert.equal(career.systems.youth[0].club, club.id);
  assert.equal(sellShares(career, club, quote), '');
  assert.equal(career.holdings[club.id], 5100);
  assert(sellShares(career, club, quote));
});

test('signed transfer waits for the next window, then updates destination and fees', () => {
  const player = world.Players2.find(item => item.id === 70700);
  const career = newCareer('Players2', 20);
  career.cash = 1000000000;
  for (let week = 1; week <= 6; week++) {
    career.week = week;
    assert.equal(contact(career, player), '');
  }
  assert.equal(sign(career, player), '');
  career.week = 25;
  const offer = offers(world, career, player)[0];
  const buyer = offer.club.id;
  assert.equal(transfer(world, career, player, buyer), '');
  assert.equal(career.players[player.id].club, player.club);
  assert.equal(career.systems.pending[player.id].club.id, buyer);
  advanceCareer(world, career);
  assert.equal(career.week, 26);
  assert.equal(career.players[player.id].club, buyer);
  assert.equal(career.systems.pending[player.id], undefined);
  assert.equal(career.systems.transfers.some(deal => deal.pid === player.id && deal.to === buyer), true);
});

test('transfer fees, wage estimates and buyers reflect the player and the buying club', () => {
  const career = newCareer('Players2', 20);
  const messi = world.Players2.find(item => item.name === 'Lionel Messi');
  const mbappe = world.Players2.find(item => item.name === 'Kylian Mbappé');
  const arsenal = world.clubs.find(item => item.name === 'Arsenal');
  assert.equal(messi.maas, 0);
  career.systems.clubRecords[arsenal.id] = { cash: 150000000 };
  const contracted = offers(world, career, messi, arsenal)[0];
  assert(contracted.salary >= 1000000);
  assert(contracted.fee >= messi.value * 0.9);
  assert.equal(offers(world, career, mbappe, arsenal).length, 0);
  career.players[messi.id] = { club: messi.club, signed: true, trust: 125, ability: messi.ca, listed: true };
  assert(offers(world, career, messi, arsenal)[0].fee < contracted.fee);
  career.players[messi.id].lastTransfer = 1;
  career.players[messi.id].listed = false;
  assert.equal(offers(world, career, messi, arsenal).length, 0);
  career.players[messi.id].club = 0;
  career.players[messi.id].listed = true;
  assert.equal(annualSalary(career, messi), 0);
  const free = offers(world, career, messi)[0];
  const buyerBudget = clubBudget(career, free.club);
  assert.equal(free.fee, 0);
  assert.equal(free.commission, 0);
  assert.equal(transfer(world, career, messi, free.club.id), '');
  assert.equal(clubBudget(career, free.club), buyerBudget);
  assert.equal(annualSalary(career, messi), free.salary);
});

test('club transfer debits the commission and rejects a formerly affordable queued deal', () => {
  const career = newCareer('Players2', 20);
  const recruit = world.Players2.find(item => item.id === 70700);
  career.players[recruit.id] = { club: recruit.club, signed: true, trust: 125, ability: recruit.ca };
  const offer = offers(world, career, recruit)[0];
  const seller = clubFor(world, recruit.club);
  const budget = clubBudget(career, offer.club);
  const sellerBudget = clubBudget(career, seller);
  const cash = career.cash;
  assert.equal(transfer(world, career, recruit, offer.club.id), '');
  assert.equal(clubBudget(career, offer.club), budget - offer.fee - offer.commission);
  assert.equal(clubBudget(career, seller), sellerBudget + offer.fee);
  assert.equal(career.cash, cash + offer.commission);

  const queued = newCareer('Players2', 20);
  queued.week = 25;
  queued.players[recruit.id] = { club: recruit.club, signed: true, trust: 125, ability: recruit.ca };
  const destination = offers(world, queued, recruit)[0].club;
  assert.equal(transfer(world, queued, recruit, destination.id), '');
  queued.systems.activeLeagues = [];
  queued.systems.clubRecords[destination.id] = { cash: 0 };
  advanceCareer(world, queued);
  assert.equal(queued.players[recruit.id].club, recruit.club);
  assert.equal(queued.systems.pending[recruit.id], undefined);
  assert.equal(queued.systems.transfers.length, 0);
});

test('automatic transfers move surplus reserves while protecting squads through both registration windows', () => {
  let career = newCareer('Players2', 20);
  for (let week = 1; week <= 31; week++) {
    advanceCareer(world, career);
    for (const roster of rosterIndex(world, career).values()) {
      assert(roster.filter(player => {
        const state = profile(career, player);
        return state.listed && state.listingSource === 'club';
      }).length <= 2);
    }
    if (week === 9) career = restoreCareer(JSON.parse(JSON.stringify(career)));
  }
  assert(career.systems.transfers.length > 0);
  const sales = new Map();
  for (const deal of career.systems.transfers) {
    assert(deal.week <= 8 || (deal.week >= 26 && deal.week <= 30));
    assert.notEqual(deal.from, deal.to);
    if (!deal.from) continue;
    const key = `${deal.from}:${deal.week <= 8 ? 1 : 26}`;
    sales.set(key, (sales.get(key) ?? 0) + 1);
  }
  assert(sales.size > 0);
  assert([...sales.values()].every(value => value <= 3));
});

test('season records fixtures, player stats, cup champions and promotions', () => {
  const career = newCareer('Players2', 30);
  const original = leagueSeason(world, 13, career.year, 1, career, true);
  assert.equal(original.fixtures.length, 9);
  advanceCareer(world, career);
  assert.equal(competitionState(career).lineups[13].length, 9);
  assert(Object.keys(competitionState(career).stats).length > 100);
  for (let week = 2; week <= 52; week++) advanceCareer(world, career);
  assert.equal(career.year, 2027);
  assert.equal(career.week, 1);
  assert(competitionState(career).champions.some(cup => cup.type === 'cup-15'));
  assert(competitionState(career).champions.some(cup => cup.type === 'cup-8'));
  assert(competitionState(career).champions.some(cup => cup.type === 'domestic-TUR'));
  assert.equal(competitionState(career).pastStats[0].year, 2026);
  assert(Object.keys(career.systems.divisions).length >= 6);
  assert.equal(leagueSeason(world, 13, career.year, 1, career, true).standings.length, 18);
});

test('company, federation and sponsorship states integrate with the weekly cycle', () => {
  const career = newCareer('Players2', 21);
  career.cash = 160000000;
  career.respect = 150;
  career.players[player.id] = { signed: true, trust: 115, club: player.club, ability: player.ca };
  assert(changeNation(world, career, player, 175));
  assert.equal(companyAction(career, 0, 'sports', 'create'), '');
  const sponsor = sponsorOffers(world, career, player, 'player')[0];
  assert.equal(sponsorDeal(world, career, player, 'player', sponsor.index), '');
  assert.equal(electionAction(world, career, 'stand', 175), '');
  career.week = 24;
  advanceCareer(world, career);
  assert.equal(career.systems.federations[175].president, true);
  assert(career.systems.accounts[0].companyIncome > 0);
  assert(career.systems.accounts[0].sponsorIncome > 0);
});

test('split leagues and two-stage leagues follow their country-specific schedules', () => {
  const career = newCareer('Players2', 17);
  const belgium = leagueSeason(world, 16, 2026, 32, career, true);
  assert.deepEqual(belgium.groups.map(group => group.length), [6, 6, 4]);
  const scotland = leagueSeason(world, 20, 2026, 53, career);
  assert(scotland.standings.every(team => team.played === 38));
  const mexico = leagueSeason(world, 38, 2026, 53, career);
  assert.equal(mexico.phases.Apertura[0].played, 17);
  assert.equal(mexico.phases.Clausura[0].played, 17);
});

test('general loans negotiate, queue outside the window, and return on schedule', async () => {
  const { acceptLoan, counterLoan, loanListing, loanOffers, processLoans } = await import('../public/loans.mjs');
  const career = newCareer('Players2', 31);
  const recruit = world.Players2.find(item => item.club && item.age < 23 && item.ca >= 60 && item.ca <= 65);
  career.players[recruit.id] = { signed: true, trust: 125, club: recruit.club, ability: recruit.ca };
  career.week = 25;
  assert.equal(loanListing(career, recruit), '');
  const offer = loanOffers(world, career, recruit)[0];
  assert(offer);
  assert.equal(counterLoan(world, career, recruit, offer.club.id, 'duration'), '');
  assert.equal(acceptLoan(world, career, recruit, offer.club.id), '');
  assert.equal(career.players[recruit.id].club, recruit.club);
  advanceCareer(world, career);
  assert.equal(career.players[recruit.id].club, offer.club.id);
  career.week = 39;
  processLoans(world, career);
  assert.equal(career.players[recruit.id].club, recruit.club);
  assert.equal(career.players[recruit.id].loan, undefined);
});

test('national selection enforces nationality and a goalkeeper and affects the selected squad', async () => {
  const { nationalRoster, nationalSelection } = await import('../public/tournaments.mjs');
  const career = newCareer('Players2', 15);
  const nation = world.nats.find(item => item.kisa === 'TUR');
  career.systems.federations[nation.id] = { president: true };
  const shortlist = nationalRoster(world, career, nation.id);
  const goalkeeper = shortlist.find(item => item.poz === 0);
  assert(goalkeeper);
  const selected = [goalkeeper, ...shortlist.filter(item => item.poz !== 0).slice(8, 18)].map(item => item.id);
  assert.equal(nationalSelection(world, career, nation.id, selected), '');
  assert(nationalRoster(world, career, nation.id).slice(0, 11).every(item => selected.includes(item.id)));
  assert(nationalSelection(world, career, nation.id, shortlist.filter(item => item.poz !== 0).slice(0, 11).map(item => item.id)));
});

test('season awards, club history and the match timeline are produced from simulated results', async () => {
  const { matchTimeline } = await import('../public/history.mjs');
  const career = newCareer('Players2', 12);
  const report = advanceCareer(world, career);
  const match = report.archive.matches[13][0];
  for (const side of ['home', 'away']) {
    assert.equal(matchTimeline(match).filter(event => event.type === 'Gol' && event.side === side).length, match[side + 'Goals']);
  }
  assert(Object.values(career.systems.managers).every(manager => manager.games > 0));
  for (let week = 2; week <= 52; week++) advanceCareer(world, career);
  const state = competitionState(career);
  assert.equal(state.pastStats[0].awards.eleven.length, 11);
  const nonClient = match.homePlayers[0];
  assert(state.pastStats[0].performance[nonClient.id][0] > 0);
  assert(Number.isFinite(state.pastStats[0].performance[nonClient.id][4]));
  assert.equal(state.leagueHistory[0].tables[13].length, 18);
  const international = state.cupHistory[0].cups['cup-8'];
  assert.equal(international.rounds.filter(stage => stage.stage.startsWith('Grup')).length, 3);
  assert(international.rounds.some(stage => stage.stage === 'Final'));
});

test('player-center completion applies a seeded character gain and loss', async () => {
  const { effectiveTraits } = await import('../public/engine.mjs');
  const { startProgram } = await import('../public/agency.mjs');
  const recruit = world.Players2.find(item => JSON.parse(item.karakter).includes(12));
  for (let seed = 0; seed < 10; seed++) {
    const career = newCareer('Players2', seed);
    career.systems.activeLeagues = [];
    career.players[recruit.id] = { signed: true, trust: 125, club: recruit.club, ability: recruit.ca };
    assert.equal(startProgram(career, recruit, 'discipline'), '');
    career.week = 9;
    advanceCareer(world, career);
    const traits = effectiveTraits(career, recruit);
    if (traits.includes(44)) {
      assert(!traits.includes(12));
      return;
    }
  }
  assert.fail('Expected one deterministic successful program');
});

test('Dart rules match the conversation boundary and preserve past browser saves', async () => {
  const { careerRules } = await import('../public/career-rules.mjs');
  const { affinity, talkToPlayer } = await import('../public/engine.mjs');
  assert.equal(careerRules.canTalk(60), false);
  assert.equal(careerRules.canTalk(61), true);
  assert.equal(careerRules.canDiscussTransfer(100), false);
  assert.equal(careerRules.canDiscussTransfer(101), true);
  const old = restoreCareer({ version: 1, dataset: 'Players2', year: 2026, week: 1, cash: 60000,
    respect: 9, scout: 1, holdings: {}, facilities: {}, logs: [],
    players: { [player.id]: { signed: false, trust: 57, club: player.club, ability: player.ca } } });
  assert.equal(affinity(old, player), 60);
  assert.match(talkToPlayer(old, player), /60/);
  assert.equal(old.players[player.id].introduced, undefined);
  old.players[player.id].trust++;
  assert.equal(talkToPlayer(old, player), '');
  assert.equal(old.players[player.id].introduced, true);
  assert.equal(talkToPlayer(old, player), '');
  assert.equal(old.logs.length, 1);
});

test('Dart scoring preserves the previous web league and international cup model', async () => {
  const { matchRules } = await import('../public/career-rules.mjs');
  const jsChance = seed => {
    const value = Math.sin(seed * 19.367 + 0.317) * 43758.5453;
    return value - Math.floor(value);
  };
  const goals = (seed, power, spacing) => Array.from({ length: 8 }, (_, index) =>
    jsChance(seed + index * spacing) < power).filter(Boolean).length;
  for (let index = 0; index < 200; index++) {
    const seed = 10844 + index * 93519;
    const strength = 17 + index % 78;
    const opponent = 20 + index % 53;
    const attack = index % 4;
    const defense = index % 3;
    const advantage = (strength - opponent) / 170;
    const first = Math.min(0.52, Math.max(0.035, 0.19 + advantage + (attack - defense) * 0.023));
    const second = Math.min(0.52, Math.max(0.035, 0.15 - advantage + (defense - attack) * 0.023));
    const delta = Math.min(0.15, Math.max(-0.15, (strength - opponent) / 230));
    assert.deepEqual([
      matchRules.leagueGoals(seed, strength, opponent, attack, defense, true),
      matchRules.leagueGoals(seed, opponent, strength, defense, attack, false),
      matchRules.tournamentGoals(seed, strength, opponent, true),
      matchRules.tournamentGoals(seed, opponent, strength, false),
    ], [goals(seed, first, 11.39), goals(seed + 83.3, second, 11.39),
      goals(seed, 0.19 + delta, 6.43), goals(seed + 83.3, 0.19 - delta, 6.43)]);
  }
});

test('fixture-free weeks do not mark a client as failing to get selected', () => {
  const career = newCareer('Players2', 23);
  const recruit = world.Players2.find(item => clubFor(world, item.club)?.lig === 13);
  career.players[recruit.id] = { club: recruit.club, ability: recruit.ca, signed: true, trust: 150 };
  career.week = 41;
  for (let week = 41; week <= 44; week++) {
    assert.equal(advanceCareer(world, career).archive.matches[13], undefined);
  }
  assert.equal(career.players[recruit.id].withoutMinutes, 0);
  assert.equal(career.players[recruit.id].listed, undefined);
});

test('club analytics affects offers and stadium capacity affects the home match', async () => {
  const { clubLineup } = await import('../public/competitions.mjs');
  const club = world.clubs.find(item => item.name === 'Arsenal');
  const base = newCareer('Players2', 189);
  const improved = newCareer('Players2', 189);
  base.systems.clubRecords[club.id] = { cash: 200000000, analytics: 0, stadiumLevel: 0 };
  improved.systems.clubRecords[club.id] = { cash: 200000000, analytics: 20, stadiumLevel: 20 };
  const recruit = world.Players2.find(item => item.name === 'Victor Osimhen');
  assert(offers(world, improved, recruit, club)[0].fit > offers(world, base, recruit, club)[0].fit);
  const roster = world.Players2.filter(player => player.club === club.id);
  assert(clubLineup(improved, club, roster).homeAdvantage > clubLineup(base, club, roster).homeAdvantage);
});

test('managed match substitutions and tactics affect the saved career match', async () => {
  const { liveDecision, prepareLiveMatch, tickLiveMatch } = await import('../public/live-match.mjs');
  const career = newCareer('Players2', 23);
  const fixture = leagueSeason(world, 13, career.year, career.week, career, true).fixtures[0];
  career.holdings[fixture.home.id] = 5100;
  const live = prepareLiveMatch(world, career, 13, fixture.home.id);
  assert(live.homeTeam.bench.length);
  const original = live.homeTeam.starters[0].id;
  const replacement = live.homeTeam.bench[0].id;
  assert.equal(liveDecision(live, 'substitution', original, replacement), '');
  assert.equal(liveDecision(live, 'formation', '5-3-2'), '');
  assert.equal(liveDecision(live, 'tactic', 'attack'), '');
  tickLiveMatch(live, 90);
  assert(liveDecision(live, 'tactic', 'defend'));
  const stored = advanceCareer(world, career, live).archive.matches[13].find(match => match.home === live.home);
  assert.equal(stored.formations[0], '5-3-2');
  assert.equal(stored.homeGoals, live.homeTeam.goals);
  assert.equal(stored.awayGoals, live.awayTeam.goals);
  assert.equal(stored.timeline[0].type, 'Maç önü seremonisi');
  assert.equal(stored.timeline.at(-1).type, 'Maç sonu');
  assert(stored.timeline.some(item => item.type === 'Oyuncu değişikliği'));
  assert(stored.homePlayers.some(item => item.id === replacement));
  assert.equal(career.week, 2);
});

test('career editor and favorites preserve initial data and virtual points do not change cash', async () => {
  const { careerExtras, careerWorld, editDatabase, placeTicket, settleExtras, storeAction, toggleFavorite } =
    await import('../public/career-extras.mjs');
  const career = newCareer('Players2', 68);
  const player = world.Players2[0];
  toggleFavorite(career, player.id);
  assert.deepEqual(careerExtras(career).favorites, [player.id]);
  assert.equal(editDatabase(world, career, 'players', player.id, {name:'Yeni Oyuncu',ca:90,pa:95}), '');
  assert.equal(careerWorld(world, career).Players2[0].name, 'Yeni Oyuncu');
  assert.notEqual(world.Players2[0].name, 'Yeni Oyuncu');
  const { home, away } = leagueSeason(world, 13, career.year, career.week, career, true).fixtures[0];
  assert.equal(placeTicket(world, career, 13, home.id, 'home', 80), '');
  assert(placeTicket(world, career, 13, home.id, 'away', 80));
  const cash = career.cash;
  settleExtras(world, career, 1, {matches:{13:[{home:home.id,away:away.id,homeGoals:2,awayGoals:1}]}});
  assert.equal(careerExtras(career).bets.tickets[0].state, 'won');
  assert.equal(career.cash, cash);
  careerExtras(career).credits = 60;
  assert.equal(storeAction(career, 'navy'), '');
  assert.equal(careerExtras(career).palette, 'navy');
  assert.equal(careerExtras(career).credits, 0);
});

test('draft accepts a manual pick for a chaired MLS club', async () => {
  const { careerExtras, draftAction } = await import('../public/career-extras.mjs');
  const career = newCareer('Players2', 22);
  assert.equal(draftAction(world, career, 'start'), '');
  const draft = careerExtras(career).draft;
  career.holdings[draft.order[0]] = 5100;
  const recruit = draft.pool[0];
  assert.equal(draftAction(world, career, 'pick', recruit.id), '');
  assert.equal(career.systems.youth[0].club, draft.order[0]);
  assert.equal(draft.cursor, 1);
  assert(draftAction(world, career, 'pick', recruit.id));
});

test('agency board has 70 active rivals, uses real portfolio totals, and preserves legacy rival IDs', async () => {
  const { agencyRanking, renameAgency } = await import('../public/agency-ranking.mjs');
  const { careerPlayers, playerAgency, rivalFunds } = await import('../public/engine.mjs');
  const career = restoreCareer(newCareer('Players2', 23));
  const rows = agencyRanking(world, career);
  assert.equal(rows.length, 71);
  assert.equal(rows.filter(row => row.id !== -1 && row.count > 0).length, 70);
  assert.equal(new Set(rows.flatMap(row => row.players.map(item => item.id))).size,
    rows.reduce((sum, row) => sum + row.count, 0));
  const chosen = careerPlayers(world, career).find(item => playerAgency(career, item) >= 0);
  career.players[chosen.id] = { signed: false, rival: 3, trust: 150, club: chosen.club, ability: chosen.ca };
  assert.equal(playerAgency(career, chosen), 3);
  career.cash = 1000000;
  const oldCash = rivalFunds(career, 3);
  const oldFunds = career.cash;
  assert.equal(sign(career, chosen), '');
  const cost = oldFunds - career.cash;
  assert(cost > 0);
  assert.equal(rivalFunds(career, 3), oldCash + cost);
  assert.equal(renameAgency(career, 'Yeni Ajans'), '');
  const own = agencyRanking(world, career, 'value').find(row => row.id === -1);
  assert.equal(own.name, 'Yeni Ajans');
  assert.equal(own.count, 1);
  assert.equal(own.average, chosen.ca);
  assert.equal(own.value, own.cash + own.assets + own.portfolioValue);
  assert.equal(agencyRanking(world, career, 'count')[0].rank, 1);
  assert.equal(agencyRanking(world, career, 'name').find(row => row.id === -1).name, 'Yeni Ajans');
  const nextMoney = rivalFunds(career, 3);
  advanceCareer(world, career);
  assert(rivalFunds(career, 3) > nextMoney);
});
