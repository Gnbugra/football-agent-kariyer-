import { recordClubLoanMinutes } from './club-season.mjs';
import { matchRules } from './career-rules.mjs';
import {
  ageAt, availableForMatch, awaitingRegistration, careerPlayers, chance, clubBudget, clubFor, creditRival, divisionFor, leagueSeason, effectiveTraits,
  matchGoals, playerAgency, playerPotential, profile, record, rosterIndex, turn,
} from './engine.mjs';
import { clubMatchIncome, clubState, facilityLevel } from './clubs.mjs';
import { managerFor, managerResult } from './coaches.mjs';
import { leaguePlayoff, simulateInternational } from './tournaments.mjs';
import { leagueFormat, nationalFormations as formationsByRole, primarySchedule, selectLineup } from './formats.mjs';
import { changeClubMorale, dressingRoom, roomMood } from './dressing-room.mjs';
import { finishingWeights, matchCardRisk, matchPositions, minimumMatchPlayers, penaltyShootout, unplayedMatch, weightedPlayer } from './match-effects.mjs';
import { repairThinRosters, seedCupRosters } from './roster-seeding.mjs';
import { federationPresidentId } from './federation-office.mjs';
import { closeContinentalSeason, competitionPayment } from './competition-finance.mjs';
import { applyInjury, coachTraits, injuryDuration, injuryReturnWeeks, positionModifier } from './player-character.mjs';

export function competitionState(career) {
  return career.systems.competitions ??= { lineups: {}, stats: {}, cups: {}, pastStats: [], champions: [] };
}

function lineupScore(career, player) {
  const state = profile(career, player);
  const traits = effectiveTraits(career, player);
  const matchModifier = (traits.includes(10) || traits.includes(12) ? 2 : 0)
    - 2 * Number(traits.includes(15)) + 2 * Number(traits.includes(28) && career.week >= 43);
  return (Number(state.ability) || 0) * 0.86 + playerPotential(career, player) * 0.14
    + positionModifier(career, player) - injuryReturnWeeks(career, state) * 2
    + (state.form ?? 70) * 0.08 + matchModifier - (100 - (state.stamina ?? 100)) * 0.08 + roomMood(career, player) * 0.10;
}

export function clubLineup(career, club, roster, cup = false) {
  const state = clubState(career, club);
  const available = roster.filter(player => !awaitingRegistration(career, player) && availableForMatch(career, player));
  const ratings = Object.fromEntries(available.map(player => [player.id, lineupScore(career, player)]));
  available.sort((a, b) => ratings[b.id] - ratings[a.id]);
  const { formation, players } = selectLineup(available, ratings, state.formation, club.id);
  const base = (Number(club.rep) || 1) * 7 + 24;
  const strength = (players.reduce((sum, player) => sum + ratings[player.id], 0) + (11 - players.length) * base) / 11;
  const training = facilityLevel(career, club, 'training');
  const { morale, cohesion } = dressingRoom(career, club, roster);
  const traits = coachTraits(career, club);
  const managerScale = 1 + 0.05 * (Number(traits.includes(22)) - Number(traits.includes(23)))
    + 0.04 * Number(cup && traits.includes(53));
  const keeper = players.find(player => player.poz === 0);
  const keeperEffect = keeper && effectiveTraits(career, keeper).includes(39) ? 1.4 : 0;
  return {
    formation, players, available, ratings,
    coachTraits: traits,
    attackBonus: Number(traits.includes(24)) * 1.4 - Number(traits.includes(25)) * 1.4 + Number(traits.includes(52)) * 1.2,
    homeAdvantage: Math.max(0, facilityLevel(career, club, 'stadiumLevel') - (state.wear ?? 0)) * 0.38,
    strength: strength * managerScale + keeperEffect + training * 0.33 + (state.coach ?? 0) * 1.1 + (state.assistants ?? 0) * 0.55 + (state.analysts ?? 0) * 0.30 - (state.wear ?? 0) * 0.3
      + ((state.campUntil ?? 0) > turn(career) ? 2 : 0) + (morale - 50) * 0.09 + (cohesion - 58) * 0.10,
    attack: formationsByRole[formation][3] - 2,
    defense: formationsByRole[formation][1] - 4,
  };
}

function payContractBonus(world, career, player, state, bonus) {
  if (!Number.isFinite(bonus) || bonus <= 0) return;
  const employer = clubFor(world, state.loan?.club ?? state.club);
  if (!employer) return;
  const cash = clubBudget(career, employer);
  (career.systems.clubRecords[employer.id] ??= {}).cash = cash - bonus;
  const commission = Math.round(bonus * 0.07);
  if (state.signed) {
    career.cash += commission;
    state.earnings = (state.earnings ?? 0) + commission;
  } else {
    creditRival(career, playerAgency(career, player), commission);
  }
}

function matchPlayerStats(world, career, lineup, goals, seed, won, liveEvents, side, category = 'stats', context) {
  const assigned = matchPositions(lineup.players, lineup.formation);
  const rows = lineup.players.map(player => {
    const roll = chance(seed + player.id);
    const traits = effectiveTraits(career, player);
    const modifier = (traits.includes(20) ? 0.3 : 0) - (traits.includes(21) ? 0.3 : 0)
      + (traits.includes(45) ? (roll - 0.5) * 1.35 : 0);
    const stints = context?.team?.stints?.[player.id];
    const end = context?.minute ?? 90;
    const positions = stints?.map(([pos, from, to]) => [pos, from, to ?? end]);
    const pos = positions?.[0]?.[0] ?? assigned[player.id] ?? player.poz;
    const weights = finishingWeights(career, player, traits, pos);
    const cardRisk = 1 - (1 - matchCardRisk(traits, lineup.coachTraits) / Math.max(1, lineup.players.length)) ** 90;
    const red = chance(seed + player.id + 19) < cardRisk * (0.055 + cardRisk / 2) ? 1 : 0;
    const minutes = positions ? positions.reduce((total, [, from, to]) => total + Math.max(0, to - from), 0)
      : !liveEvents && red ? 1 + Math.floor(chance(seed + player.id + 29) * 90) : end;
    return {
      id: player.id, name: player.name, pos, minutes, positions: positions ?? [[pos, 0, minutes]],
      rating: Math.min(10, Math.round((5.6 + roll * 2.5 + (won ? 0.55 : 0) + modifier) * 10) / 10),
      goals: 0, assists: 0, yellow: chance(seed + player.id + 17) < cardRisk && !red ? 1 : 0, red,
      goalWeight: weights.goal, assistWeight: weights.assist,
    };
  });
  if (liveEvents) {
    for (const row of rows) {
      const events = liveEvents.filter(event => event.side === side);
      row.goals = events.filter(event => event.type === 'Gol' && event.id === row.id).length;
      row.assists = events.filter(event => event.type === 'Gol' && event.assist === row.id).length;
      row.yellow = events.filter(event => event.type === 'Sarı kart' && event.id === row.id).length;
      row.red = events.filter(event => event.type === 'Kırmızı kart' && event.id === row.id).length;
      const injury = events.find(event => event.type === 'Sakatlık' && event.id === row.id);
      if (injury) {
        const player = lineup.players.find(player => player.id === row.id);
        const state = profile(career, player);
        applyInjury(career, player, state, injuryDuration(effectiveTraits(career, player), lineup.coachTraits ?? [],
          context?.team?.medical ?? 0, injury.severe ? 6 : 3));
        career.players[player.id] = state;
      }
      row.rating = Math.min(10, Math.round((row.rating + row.goals * 0.55) * 10) / 10);
    }
  }
  const targets = rows.filter(row => row.pos >= 2);
  if (!targets.length) targets.push(...rows);
  for (let goal = 0; !liveEvents && goal < goals && targets.length; goal++) {
    const scorer = weightedPlayer(targets, seed + goal * 23 + 1, row => row.goalWeight);
    scorer.goals++;
    scorer.rating = Math.min(10, Math.round((scorer.rating + 0.55) * 10) / 10);
    const helpers = rows.filter(row => row.id !== scorer.id && row.pos > 0);
    if (helpers.length) weightedPlayer(helpers, seed + goal * 23 + 2, row => row.assistWeight).assists++;
  }
  const competition = competitionState(career);
  const categoryStats = competition[category] ??= {};
  for (const row of rows) {
    const stats = categoryStats[row.id] ??= { appearances: 0, goals: 0, assists: 0, rating: 0, yellow: 0, red: 0 };
    if (row.minutes <= 0) continue;
    stats.appearances++;
    stats.minutes = (stats.minutes ?? 0) + row.minutes;
    if (context?.league) {
      const byLeague = (competition.leagueStats ??= {})[context.league] ??= {};
      const totals = byLeague[row.id] ??= { goals: 0, minutes: 0, clubs: {} };
      const atClub = totals.clubs[context.club] ??= { goals: 0, minutes: 0 };
      for (const entry of [totals, atClub]) {
        entry.goals += row.goals;
        entry.minutes += row.minutes;
      }
    }
    stats.goals += row.goals;
    stats.assists += row.assists;
    stats.rating += row.rating;
    stats.yellow += row.yellow;
    stats.red += row.red;
    if (category === 'nationalStats') continue;
    recordClubLoanMinutes(career, row.id, row.minutes);
    const player = lineup.players.find(player => player.id === row.id);
    const state = career.players[row.id] ?? (row.red ? profile(career, player) : null);
    if (!state) continue;
    if (row.red) {
      state.suspendedUntil = turn(career) + 2;
      career.players[row.id] = state;
    }
    payContractBonus(world, career, player, state, (state.matchBonus ?? 0) + row.goals * (state.goalBonus ?? 0));
  }
  return rows.map(({ goalWeight, assistWeight, ...row }) => row);
}

const lightSchedules = new WeakMap();

function simulateLightLeagues(world, career, rosters, competitions) {
  const homeClubs = new Set();
  let season = lightSchedules.get(career);
  if (!season || season.world !== world || season.year !== career.year) {
    const teams = new Map();
    for (const club of world.clubs) {
      if (club.id <= 0) continue;
      const id = divisionFor(career, club);
      if (!teams.has(id)) teams.set(id, []);
      teams.get(id).push(club);
    }
    const leagues = world.ligs.filter(league => league.tip === 1 && teams.get(league.id)?.length > 1)
      .map(league => [league.id, leagueFormat(league), primarySchedule(teams.get(league.id), leagueFormat(league))]);
    lightSchedules.set(career, season = { world, year: career.year, leagues });
  }
  const active = new Set(career.systems.activeLeagues);
  const minutes = competitions.lightMinutes ??= {};
  const initialized = competitions.lightLeagues ??= {};
  for (const [id, format, schedule] of season.leagues) {
    if (active.has(id)) continue;
    const rounds = career.systems.results[id] ??= {};
    if (!initialized[id] && career.week > 1) {
      leagueSeason(world, id, career.year, career.week, career, false,
        (week, home, score, away) => { (rounds[week] ??= {})[home] = [...score, null, null, away]; });
    }
    initialized[id] = true;
    const pairs = schedule[career.week - 1] ?? (format.split
      ? leagueSeason(world, id, career.year, career.week, career, true).fixtures.map(match => [match.home, match.away]) : []);
    if (!pairs.length) continue;
    const round = rounds[career.week] ??= {};
    for (const [home, away] of pairs) {
      homeClubs.add(home.id);
      if (round[home.id]) continue;
      round[home.id] = [...matchGoals(home, away, career.year, career.week), null, null, away.id];
      for (const club of [home, away]) {
        const available = (rosters.get(club.id) ?? []).filter(player => !awaitingRegistration(career, player) && availableForMatch(career, player));
        available.sort((a, b) => profile(career, b).ability - profile(career, a).ability || a.id - b.id);
        const selected = selectLineup(available, Object.fromEntries(available.map(player => [player.id, profile(career, player).ability])),
          career.systems.clubRecords[club.id]?.formation, club.id).players;
        if (selected.length >= minimumMatchPlayers) {
          for (const player of selected) {
            minutes[player.id] = (minutes[player.id] ?? 0) + 90;
            recordClubLoanMinutes(career, player.id, 90);
          }
        }
      }
    }
  }
  return homeClubs;
}


export function simulateLeagues(world, career, rosters, managedMatch) {
  const competitions = competitionState(career);
  const lightHomeClubs = simulateLightLeagues(world, career, rosters, competitions);
  const played = new Map();
  const scheduledClubs = new Set();
  const original = new Map((world.fifa_clubs ?? []).map(row => [row.game_cid, row]));
  for (const leagueId of career.systems.activeLeagues) {
    const schedule = leagueSeason(world, leagueId, career.year, career.week, career, true);
    const rounds = career.systems.results[leagueId] ??= {};
    const round = rounds[career.week] ??= {};
    const details = [];
    for (const { home, away } of schedule.fixtures) {
      const a = clubLineup(career, home, rosters.get(home.id) ?? []);
      const b = clubLineup(career, away, rosters.get(away.id) ?? []);
      const unplayed = unplayedMatch(home, away, a, b);
      if (unplayed) {
        round[home.id] = [0, 0, unplayed.unplayed, unplayed.winnerId];
        details.push({ home: home.id, away: away.id, week: career.week, homeGoals: 0, awayGoals: 0,
          unplayed: unplayed.unplayed, winnerId: unplayed.winnerId, homePlayers: [], awayPlayers: [] });
        continue;
      }
      scheduledClubs.add(home.id);
      scheduledClubs.add(away.id);
      const seed = career.systems.seed + turn(career) * 71 + home.id * 233 + away.id;
      const session = managedMatch?.home === home.id && managedMatch?.away === away.id && managedMatch?.league === leagueId
        && managedMatch?.week === career.week && managedMatch?.year === career.year && (managedMatch?.minute === 90 || managedMatch?.stoppage)
        ? managedMatch : null;
      const homeStrength = a.strength + a.homeAdvantage * (b.coachTraits.includes(54) ? 0.5 : 1);
      const homeGoals = session?.homeTeam.goals ?? matchRules.leagueGoals(seed, homeStrength + a.attackBonus, b.strength, a.attack, b.defense, true);
      const awayGoals = session?.awayTeam.goals ?? matchRules.leagueGoals(seed, b.strength + b.attackBonus, homeStrength, b.attack, a.defense, false);
      const stoppage = session?.stoppage;
      const result = stoppage ? [stoppage.unplayed, stoppage.winnerId] : [];
      round[home.id] = [homeGoals, awayGoals, ...result];
      const homePlayers = matchPlayerStats(world, career, session ? { ...a, players: session.homeTeam.appearances } : a,
        homeGoals, seed + 100, stoppage ? stoppage.winnerId === home.id : homeGoals > awayGoals, session?.events, 'home', 'stats', { league: leagueId, club: home.id, team: session?.homeTeam, minute: session?.minute });
      const awayPlayers = matchPlayerStats(world, career, session ? { ...b, players: session.awayTeam.appearances } : b,
        awayGoals, seed + 200, stoppage ? stoppage.winnerId === away.id : awayGoals > homeGoals, session?.events, 'away', 'stats', { league: leagueId, club: away.id, team: session?.awayTeam, minute: session?.minute });
      for (const row of [...homePlayers, ...awayPlayers]) if (row.minutes > 0) played.set(row.id, { ...row, ratings: [row.rating], live: Boolean(session) });
      details.push({ home: home.id, away: away.id, week: career.week, homeGoals, awayGoals,
        formations: [session?.homeTeam.formation ?? a.formation, session?.awayTeam.formation ?? b.formation], homePlayers, awayPlayers,
        ...(session ? { timeline: session.events, matchStats: { home: session.homeTeam.stats, away: session.awayTeam.stats } } : {}),
        ...(stoppage ? { ...stoppage, stoppedAt: session.minute } : {}) });
      const homeRecord = original.get(home.id);
      const awayRecord = original.get(away.id);
      const derby = Boolean(homeRecord && awayRecord &&
        (homeRecord.rivalteamid === awayRecord.id || awayRecord.rivalteamid === homeRecord.id));
      if (stoppage?.unplayed === 'abandoned') continue;
      const homeResult = stoppage ? Number(stoppage.winnerId === home.id) : homeGoals;
      const awayResult = stoppage ? Number(stoppage.winnerId === away.id) : awayGoals;
      clubMatchIncome(career, home, away, homeResult, awayResult, derby);
      managerResult(world, career, home, homeResult, awayResult);
      managerResult(world, career, away, awayResult, homeResult);
      changeClubMorale(career, home.id, Math.sign(homeResult - awayResult) * 2);
      changeClubMorale(career, away.id, Math.sign(awayResult - homeResult) * 2);
    }
    if (details.length) competitions.lineups[leagueId] = details;
  }
  return { played, scheduledClubs, lightHomeClubs };
}

const cupWeeks = [10, 16, 22, 32, 38, 44, 50];

function championRecord(world, career, competitions, rosters, type, title, champion, national, competition, youth = false) {
  competitions.champions.unshift({ type, title, name: champion.name, year: career.year,
    club: national ? null : champion.id, competition });
  competitions.champions = competitions.champions.filter(item => item.year >= career.year - 4);
  record(career, `${champion.name}, ${title} şampiyonu oldu.`);
  if (national) {
    if (federationPresidentId(career) === champion.id) career.respect += 18;
    return;
  }
  managerFor(world, career, champion).titles.push({ year: career.year, title });
  for (const player of rosters.get(champion.id) ?? []) {
    const state = profile(career, player);
    if (awaitingRegistration(career, player) || (youth && ageAt(career, player) > 20)) continue;
    state.trophies = (state.trophies ?? 0) + 1;
    state.lastTrophyTurn = turn(career);
    career.players[player.id] = state;
    payContractBonus(world, career, player, state, state.cupBonus ?? 0);
  }
}

function saveCupMatch(world, career, played, scheduledClubs, match, a, b, seed, national = false) {
  const category = national ? 'nationalStats' : 'clubCupStats';
  const home = matchPlayerStats(world, career, a, match.aGoals, seed + 100, match.winnerId === match.home, null, 'home', category);
  const away = matchPlayerStats(world, career, b, match.bGoals, seed + 200, match.winnerId === match.away, null, 'away', category);
  if (!national) {
    scheduledClubs.add(match.home);
    scheduledClubs.add(match.away);
  }
  for (const row of [...home, ...away]) {
    if (row.minutes <= 0) continue;
    const previous = played.get(row.id);
    const games = previous?.games ?? Number(Boolean(previous));
    played.set(row.id, { ...row, minutes: (previous?.minutes ?? 0) + row.minutes,
      ratings: [...(previous?.ratings ?? []), row.rating], games: games + 1, rating: ((previous?.rating ?? 0) * games + row.rating) / (games + 1) });
  }
  const compact = rows => rows.map(row => [row.id, Math.round(row.rating * 10), row.goals, row.assists, row.yellow, row.red,
    row.minutes, row.pos]);
  return { ...match, formations: [a.formation, b.formation], players: [compact(home), compact(away)] };
}

export function simulateCups(world, career, rosters, played = new Map(), scheduledClubs = new Set()) {
  const competitions = competitionState(career);
  const lineup = (club, youth = false) => {
    const roster = rosters.get(club.id) ?? [];
    return clubLineup(career, club, youth ? roster.filter(player => ageAt(career, player) <= 20) : roster, true);
  };
  const saveMatch = (match, a, b, seed, national) => saveCupMatch(world, career, played, scheduledClubs, match, a, b, seed, national);
  const prepare = (clubs, youth) => {
    const start = career.systems.youth.length;
    if (!youth) repairThinRosters(world, career, clubs, rosters);
    seedCupRosters(world, career, clubs, youth);
    for (const player of career.systems.youth.slice(start)) {
      if (!rosters.has(player.club)) rosters.set(player.club, []);
      rosters.get(player.club).push(player);
    }
  };
  simulateInternational(world, career, competitions, lineup, prepare, (key, title, champion, national, youth) => {
    championRecord(world, career, competitions, rosters, key, title, champion, national, Number(key.slice(4)), youth);
  }, saveMatch);
  if (!cupWeeks.includes(career.week)) return;
  const active = new Set(career.systems.activeLeagues);
  const countries = new Set(world.ligs.filter(league => active.has(league.id) && league.tip === 1).map(league => league.ulke));
  for (const [key, cup] of Object.entries(competitions.cups)) {
    if (key.startsWith('domestic-') && cup.rounds.length && !cup.winner && !cup.complete) countries.add(key.slice(9));
  }
  for (const country of countries) {
    const key = 'domestic-' + country;
    const cup = competitions.cups[key] ??= { rounds: [] };
    if (cup.winner || cup.complete || cup.rounds.some(round => round.week === career.week)) continue;
    const leagues = new Set(world.ligs.filter(league => league.ulke === country && league.tip === 1 && league.seviye <= 3).map(league => league.id));
    const entrants = world.clubs.filter(club => leagues.has(divisionFor(career, club)))
      .sort((a, b) => b.rep - a.rep || a.id - b.id);
    if (entrants.length < 2) continue;
    const size = 2 ** Math.floor(Math.log2(Math.min(32, entrants.length)));
    const participantMap = new Map(entrants.map(team => [team.id, team]));
    const bracket = cup.next ? cup.next.map(id => participantMap.get(id)) : entrants.slice(0, size);
    if (bracket.length < 2) continue;
    prepare(bracket.filter(Boolean));
    const matches = [];
    for (let i = 0; i + 1 < bracket.length; i += 2) {
      const a = bracket[i];
      const b = bracket[i + 1];
      const home = a && lineup(a);
      const away = b && lineup(b);
      const unplayed = unplayedMatch(a, b, home, away);
      if (unplayed) {
        matches.push(unplayed);
        continue;
      }
      const seed = career.systems.seed + turn(career) * 61 + a.id * 7 + b.id;
      const difference = (home.strength - away.strength) / 250;
      const aGoals = matchRules.goalsFromShots(seed, Math.max(0.04, Math.min(0.48, 0.2 + difference)), 11.39);
      const bGoals = matchRules.goalsFromShots(seed + 3, Math.max(0.04, Math.min(0.48, 0.2 - difference)), 11.39);
      const shootout = aGoals === bGoals ? penaltyShootout(career, home.players, away.players, seed + 82) : undefined;
      const winner = shootout ? (shootout[0] > shootout[1] ? a : b) : aGoals > bGoals ? a : b;
      matches.push(saveMatch({ a: a.name, b: b.name, home: a.id, away: b.id, aGoals, bGoals,
        winner: winner.name, winnerId: winner.id, penalties: Boolean(shootout), shootout }, home, away, seed));
    }
    cup.rounds.push({ week: career.week, stage: bracket.length === 2 ? 'Final' : `Son ${bracket.length}`, matches });
    cup.next = matches.map(match => match.winnerId);
    if (cup.next.length === 1) {
      cup.complete = true;
      const champion = participantMap.get(cup.next[0]);
      if (!champion) continue;
      cup.winner = champion.name;
      const final = matches[0];
      const runner = participantMap.get(final.home === champion.id ? final.away : final.home);
      const prize = 100000 + (Number(champion.rep) || 1) * 65000;
      competitionPayment(career, champion, 'cup', `${country} ülke kupası · Şampiyon`, prize, key);
      if (!final.unplayed) competitionPayment(career, runner, 'cup', `${country} ülke kupası · Finalist`, Math.round(prize * 0.42), key);
      championRecord(world, career, competitions, rosters, key, `${country} ülke kupası`, champion, false);
    }
  }
}

function seasonAwards(world, career, competitions) {
  const index = new Map(careerPlayers(world, career).map(player => [player.id, player]));
  const rankings = Object.entries(competitions.stats).flatMap(([id, stats]) => {
    const player = index.get(Number(id));
    if (!player || stats.appearances < 3) return [];
    return [{ id: player.id, club: profile(career, player).club, name: player.name,
      position: player.poz, age: ageAt(career, player), rating: Math.round(stats.rating / stats.appearances * 100) / 100,
      goals: stats.goals, assists: stats.assists, games: stats.appearances }];
  });
  const byQuality = [...rankings].sort((a, b) => b.rating - a.rating || b.games - a.games || a.id - b.id);
  const eleven = [1, 4, 3, 3].flatMap((count, position) => byQuality.filter(player => player.position === position).slice(0, count));
  const topGoals = [...rankings].sort((a, b) => b.goals - a.goals || b.rating - a.rating);
  const assist = [...rankings].sort((a, b) => b.assists - a.assists || b.rating - a.rating)[0];
  const topManager = Object.values(career.systems.managers ?? {}).filter(manager => manager.club && manager.games >= 6)
    .sort((a, b) => (b.wins + b.draws / 3) / b.games - (a.wins + a.draws / 3) / a.games || b.wins - a.wins)[0];
  return { player: byQuality[0], scoring: topGoals[0], assist, young: byQuality.find(player => player.age <= 21),
    manager: topManager?.name, eleven, best: topGoals.slice(0, 12) };
}

export function finishSeason(world, career) {
  const competitions = competitionState(career);
  const active = new Set(career.systems.activeLeagues);
  const rosters = rosterIndex(world, career);
  const lineup = club => clubLineup(career, club, rosters.get(club.id) ?? [], true);
  const saveMatch = (match, a, b, seed) => saveCupMatch(world, career, new Map(), new Set(), match, a, b, seed);
  const tables = {};
  const ranked = new Map();
  const playoffs = {};
  const movements = [];
  for (const league of world.ligs) {
    if ((!active.has(league.id) && !career.systems.results[league.id]) || !league.seviye || league.tip !== 1) continue;
    const season = leagueSeason(world, league.id, career.year, 53, career);
    tables[league.id] = season.standings.map(({ club, played, wins, draws, losses, scored, conceded, points }) =>
      ({ id: club.id, played, wins, draws, losses, scored, conceded, points }));
    if (!season.complete) continue;
    ranked.set(league.id, season.standings);
    const format = leagueFormat(league);
    if (season.standings.length < 2) continue;
    if (format.leaguePlayoff) {
      const phases = Object.keys(season.phases).length ? season.phases : { 'Sezon finali': season.standings };
      for (const [phase, rows] of Object.entries(phases)) {
        const bracket = leaguePlayoff(career, league.id * 10 + phase.length,
          rows.slice(0, format.leaguePlayoff).map(row => row.club), lineup, saveMatch, !active.has(league.id));
        playoffs[`${league.name} · ${phase}`] = bracket.matches;
        const winner = clubFor(world, bracket.winner);
        if (winner) championRecord(world, career, competitions, rosters, 'league-' + league.id, `${league.name} · ${phase}`, winner, false);
      }
    } else {
      championRecord(world, career, competitions, rosters, 'league-' + league.id, league.name, season.standings[0].club, false);
    }
  }

  for (const [id, upper] of ranked) {
    const league = world.ligs.find(item => item.id === id);
    const rule = leagueFormat(league);
    const next = world.ligs.find(item => ranked.has(item.id) && item.ulke === league.ulke
      && item.seviye === league.seviye + 1 && item.tip === 1);
    if (!next || rule.closed || upper.length < 5 || ranked.get(next.id).length < 5) continue;
    const lower = ranked.get(next.id);
    const up = lower.slice(0, rule.direct).map(row => row.club.id);
    const down = rule.direct ? upper.slice(-rule.direct).map(row => row.club.id) : [];
    if (rule.playoff > 0) {
      let contenders = lower.slice(rule.direct, Math.min(lower.length - 2, rule.direct + 4)).map(row => row.club);
      for (let index = 0; index < rule.playoff && contenders.length; index++) {
        const result = leaguePlayoff(career, id * 20 + index, contenders, lineup, saveMatch, !active.has(id) && !active.has(next.id));
        playoffs[`${league.name} · Yükselme play-off ${index + 1}`] = result.matches;
        if (!result.winner) break;
        up.push(result.winner);
        down.push(upper.at(-rule.direct - index - 1).club.id);
        contenders = contenders.filter(club => club.id !== result.winner);
      }
    } else if (rule.crossPlayoff) {
      const upperSide = upper.at(-rule.direct - 1).club;
      const lowerSide = lower[rule.direct].club;
      const bracket = leaguePlayoff(career, id * 20 + 1, [upperSide, lowerSide], lineup, saveMatch, !active.has(id) && !active.has(next.id));
      playoffs[`${league.name} · Baraj maçı`] = bracket.matches;
      if (bracket.winner === lowerSide.id) {
        up.push(lowerSide.id);
        down.push(upperSide.id);
      }
    }
    movements.push({ upper: id, lower: next.id, up, down });
  }
  for (const change of movements) {
    for (const id of change.up) career.systems.divisions[id] = change.upper;
    for (const id of change.down) career.systems.divisions[id] = change.lower;
  }
  const awards = seasonAwards(world, career, competitions);
  const clients = Object.fromEntries(Object.entries(competitions.stats).filter(([id]) => career.players[id]?.signed));
  const performance = {};
  for (const player of careerPlayers(world, career)) {
    const stats = competitions.stats[player.id];
    const state = profile(career, player);
    if (!stats && !state.signed && state.ability === player.ca && !competitions.clubCupStats?.[player.id]
        && !competitions.nationalStats?.[player.id]) continue;
    performance[player.id] = [stats?.appearances ?? 0, stats?.goals ?? 0, stats?.assists ?? 0,
      stats?.appearances ? Math.round(stats.rating * 100 / stats.appearances) : 0, state.ability ?? player.ca];
  }
  const lightResults = Object.fromEntries(Object.keys(competitions.lightLeagues ?? {})
    .map(id => [id, career.systems.results[id]]));
  (competitions.leagueHistory ??= []).unshift({ year: career.year, tables, playoffs, movements, lightResults,
    incompleteLeagues: Object.keys(tables).map(Number).filter(id => !ranked.has(id)),
    countries: Object.entries(competitions.nationalPoints ?? {}).sort((a, b) => b[1] - a[1]) });
  competitions.leagueHistory = competitions.leagueHistory.slice(0, 10);
  closeContinentalSeason(world, career, competitions);
  (competitions.cupHistory ??= []).unshift({ year: career.year, cups: competitions.cups });
  competitions.cupHistory = competitions.cupHistory.slice(0, 4);
  const compact = category => Object.fromEntries(Object.entries(category ?? {}).map(([id, row]) =>
    [id, [row.appearances, row.goals, row.assists, row.yellow, row.red]]));
  competitions.pastStats.unshift({ year: career.year, best: awards.best, awards, clients, performance,
    lightMinutes: competitions.lightMinutes, leagueStats: competitions.leagueStats,
    clubCup: compact(competitions.clubCupStats), national: compact(competitions.nationalStats) });
  competitions.pastStats.length = Math.min(10, competitions.pastStats.length);
  competitions.stats = {};
  competitions.lightMinutes = {};
  competitions.leagueStats = {};
  competitions.lightLeagues = {};
  competitions.clubCupStats = {};
  competitions.nationalStats = {};
  competitions.lineups = {};
  competitions.cups = {};
  career.systems.results = {};
}
