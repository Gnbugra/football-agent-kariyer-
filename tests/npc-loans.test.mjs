import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advanceCareer } from '../public/agency.mjs';
import { canReleaseRotationPlayer, clubBudget, clubFor, newCareer, profile, restoreCareer, rosterIndex } from '../public/engine.mjs';
import { archiveClubSeasons, recordAcademyGraduate, recordClubLoanMinutes, recordClubPayroll } from '../public/club-season.mjs';
import { loanOffers, processLoans } from '../public/loans.mjs';

const world = JSON.parse(readFileSync(new URL('../public/world.json', import.meta.url), 'utf8'));

test('NPC loan settles both clubs without an agency fee and reload preserves the return date', () => {
  const parent = clubFor(world, 2186);
  const borrower = clubFor(world, 2192);
  const roster = [3, 7, 7, 5].flatMap((count, poz) => Array.from({ length: count }, (_, index) => ({
    id: 100 + poz * 10 + index, name: `Reserve ${poz}-${index}`, club: parent.id, age: 20,
    nat: borrower.ulke, poz, ca: 72, pa: 78, value: 1000000, maas: 260000, sez_bit: 2028,
  })));
  const player = roster.at(-1);
  const fixture = { ...world, clubs: [parent, borrower], Players2: roster };
  const makeCareer = () => {
    const career = newCareer('Players2', 20);
    career.systems.activeLeagues = [];
    career.week = 2;
    career.systems.loanMarket = { [player.id]: { automatic: true, since: 2, offers: {} } };
    return career;
  };
  const career = makeCareer();
  const offer = loanOffers(fixture, career, player, { automatic: true })[0];
  assert(offer?.fee > 0);
  const cash = [clubBudget(career, parent), clubBudget(career, borrower), career.cash];
  processLoans(fixture, career);
  assert.equal(profile(career, player).club, borrower.id);
  assert.equal(profile(career, player).loan.automatic, true);
  assert.equal(profile(career, player).loan.wageShare, offer.wageShare);
  assert.equal(career.systems.loanMarket[player.id], undefined);
  assert.deepEqual([clubBudget(career, parent), clubBudget(career, borrower), career.cash],
    [cash[0] + offer.fee, cash[1] - offer.fee, cash[2]]);
  const deal = career.systems.clubLoanNews[0];
  assert.equal(deal.reason.vacancy, true);
  assert.equal(deal.pid, player.id);
  recordClubLoanMinutes(career, player.id, 1);
  recordClubLoanMinutes(career, player.id, 90);
  recordClubPayroll(career, parent.id, cash[0] + offer.fee, 35000);
  recordAcademyGraduate(career, parent.id, 900);
  archiveClubSeasons(career);
  const reports = career.systems.clubSeasonHistory[0].clubs;
  assert.equal(reports[parent.id].outgoingLoans, 1);
  assert.equal(reports[borrower.id].incomingLoans, 1);
  assert.equal(reports[parent.id].loanFeesReceived, offer.fee);
  assert.equal(reports[parent.id].payroll, 35000);
  assert.equal(reports[parent.id].closingCash, cash[0] + offer.fee);
  assert.deepEqual(reports[parent.id].graduates, [900]);
  assert.equal(Object.values(reports[parent.id].loans)[0].minutes, 91);
  assert.equal(Object.values(reports[borrower.id].loans)[0].minutes, 91);
  const loaded = restoreCareer(JSON.parse(JSON.stringify(career)));
  loaded.week = profile(loaded, player).loan.untilTurn - 1;
  processLoans(fixture, loaded);
  assert.equal(profile(loaded, player).club, borrower.id);
  loaded.week++;
  processLoans(fixture, loaded);
  assert.equal(profile(loaded, player).club, parent.id);
  assert.equal(profile(loaded, player).loan, undefined);
  assert.deepEqual([clubBudget(loaded, parent), clubBudget(loaded, borrower), loaded.cash],
    [cash[0] + offer.fee, cash[1] - offer.fee, cash[2]]);

  const thin = makeCareer();
  const protectedRoster = roster.filter(teammate => teammate.poz !== player.poz || teammate.id === player.id);
  assert(!canReleaseRotationPlayer(thin, parent, player, protectedRoster));
  processLoans({ ...fixture, Players2: protectedRoster }, thin);
  assert.equal(profile(thin, player).club, parent.id);

  for (const mode of ['president', 'represented', 'closed']) {
    const control = makeCareer();
    if (mode === 'president') control.holdings[borrower.id] = 6000;
    if (mode === 'represented') control.players[player.id] = { ...profile(control, player), signed: true };
    if (mode === 'closed') control.week = 10;
    processLoans(fixture, control);
    assert.equal(profile(control, player).club, parent.id, mode);
    assert.equal(control.cash, cash[2]);
  }
});

test('NPC clubs complete loans over a season with no user representation', () => {
  let career = newCareer('Players2', 20);
  const completed = new Set();
  for (let week = 1; week <= 52; week++) {
    advanceCareer(world, career);
    const outgoing = new Map();
    const incoming = new Map();
    for (const [id, state] of Object.entries(career.players)) {
      if (!state.loan?.automatic) continue;
      completed.add(`${id}:${state.loan.untilTurn}`);
      outgoing.set(state.loan.club, (outgoing.get(state.loan.club) ?? 0) + 1);
      incoming.set(state.club, (incoming.get(state.club) ?? 0) + 1);
      assert(!state.signed);
    }
    assert([...outgoing.values(), ...incoming.values()].every(count => count <= 2));
    if (week === 12) career = restoreCareer(JSON.parse(JSON.stringify(career)));
  }
  assert(completed.size > 0);
  const archive = career.systems.clubSeasonHistory.find(season => season.year === 2026);
  assert(archive);
  const reports = Object.values(archive.clubs);
  assert(reports.some(report => report.payroll > 0 && report.payrollWeeks === 52));
  assert(reports.some(report => Object.values(report.loans).some(loan => loan.minutes > 0)));
  assert.equal(reports.reduce((sum, report) => sum + report.incomingLoans, 0),
    reports.reduce((sum, report) => sum + report.outgoingLoans, 0));
  assert(rosterIndex(world, career).size > 0);
  console.log(`Completed NPC loans: ${completed.size}`);
});
