import { matchRules } from './career-rules.mjs';
import { positionModifier } from './player-character.mjs';
import {
  ageAt, availableForMatch, careerPlayers, chance, divisionFor, leagueReputation, matchGoals, playerNation, profile, record, turn,
} from './engine.mjs';
import { nationalFormations, roundRobin, selectLineup } from './formats.mjs';
import { matchPoints, penaltyShootout, unplayedMatch } from './match-effects.mjs';
import { federationPresidentId } from './federation-office.mjs';
import { continentalRankings, continentalSlots, payContinentalRound } from './competition-finance.mjs';

const cupStages = new Map([
  [7, 'Eleme'], [9, 'Eleme'], [11, 'Eleme'], [13, 'Eleme'], [14, 'Grup · 1'], [20, 'Grup · 2'], [26, 'Grup · 3'],
  [33, 'Son 16'], [38, 'Çeyrek final'], [44, 'Yarı final'], [50, 'Final'],
]);
const nationalCycle = { 14: [4, 0], 15: [4, 2], 32: [4, 3], 33: [2, 1], 66: [2, 1],
  228: [2, 1], 230: [4, 0], 237: [4, 0], 242: [4, 0] };

export function nationalRoster(world, career, nation, youth = false) {
  const available = careerPlayers(world, career).filter(player => {
    if (playerNation(career, player) !== nation || (youth && ageAt(career, player) > 20)) return false;
    return availableForMatch(career, player);
  });
  const ratings = new Map(available.map(player => [player.id, nationalRating(career, player)]));
  available.sort((a, b) => ratings.get(b.id) - ratings.get(a.id) || a.id - b.id);
  const preferred = new Set(youth ? [] : career.systems.federations[nation]?.squad ?? []);
  const squad = new Set(available.filter(player => preferred.has(player.id)));
  const keeper = available.find(player => player.poz === 0);
  if (keeper && ![...squad].some(player => player.poz === 0)) {
    if (squad.size >= 23) squad.delete([...squad].at(-1));
    squad.add(keeper);
  }
  for (const [role, minimum] of [2, 5, 5, 3].entries()) {
    const count = [...squad].filter(player => player.poz === role).length;
    for (const player of available.filter(player => player.poz === role && !squad.has(player)).slice(0, Math.max(0, minimum - count))) {
      if (squad.size < 23) squad.add(player);
    }
  }
  for (const player of available) {
    if (squad.size >= 23) break;
    squad.add(player);
  }
  return [...squad].sort((a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id))
    || ratings.get(b.id) - ratings.get(a.id) || a.id - b.id);
}

export function nationalSelection(world, career, nation, ids) {
  const federation = career.systems.federations[nation];
  if (federationPresidentId(career) !== nation) return 'Kadro seçimi için federasyon başkanı olmalısın.';
  const selected = new Set(ids);
  if (ids.length !== selected.size || ids.length < 11 || ids.length > 23) {
    return 'Milli kadroya 11 ile 23 arasında farklı oyuncu seç.';
  }
  const eligible = careerPlayers(world, career).filter(player => selected.has(player.id)
    && playerNation(career, player) === nation && !profile(career, player).retired);
  if (eligible.length !== selected.size || !eligible.some(player => player.poz === 0)) {
    return 'Kadron bu ülke adına oynayabilen oyunculardan ve en az bir kaleciden oluşmalı.';
  }
  federation.squad = ids;
  record(career, 'Milli takım kadrosu kaydedildi.');
  return '';
}

function ratedTeams(world, career, league, previous) {
  const divisions = new Map(world.ligs.filter(item => item.tip === 1 && item.seviye === 1 && item.kita === league.kita)
    .map(item => [item.id, item]));
  const clubs = new Map();
  for (const club of world.clubs) {
    const id = divisionFor(career, club);
    if (!divisions.has(id)) continue;
    if (!clubs.has(id)) clubs.set(id, []);
    clubs.get(id).push(club);
  }
  const teams = [];
  const rankings = continentalRankings(career, league.kita);
  for (const [id, roster] of clubs) {
    const position = new Map((previous?.[id] ?? []).map((row, index) => [row.id, index]));
    roster.sort((a, b) => (position.get(a.id) ?? 100) - (position.get(b.id) ?? 100) || b.rep - a.rep || a.id - b.id);
    const division = divisions.get(id);
    const slots = continentalSlots(career, division, rankings);
    const youth = league.seviye === 4;
    const start = youth ? 0 : slots.slice(0, league.seviye - 1).reduce((sum, item) => sum + item, 0);
    const count = youth ? 2 : slots[league.seviye - 1];
    teams.push(...roster.slice(start, start + count).map((club, local) => ({ club, local, rating: leagueReputation(career, division) })));
  }
  return teams.sort((a, b) => a.local - b.local || b.rating - a.rating || b.club.rep - a.club.rep || a.club.id - b.club.id)
    .map(entry => entry.club);
}

const nationalRating = (career, player) => (profile(career, player).ability ?? player.ca ?? 0)
  + positionModifier(career, player);

export function nationalLineup(roster, career, id) {
  const ratings = Object.fromEntries(roster.map(player => [player.id, nationalRating(career, player)]));
  return { ...selectLineup(roster, ratings, career.systems.federations[id]?.formation, id), ratings };
}

function nationalTeam(roster, career, id) {
  const state = career.systems.federations[id];
  const { formation, players, ratings } = nationalLineup(roster, career, id);
  const roles = nationalFormations[formation];
  const talent = players.reduce((sum, player) => sum + ratings[player.id], 0) / 11;
  return { formation, players, strength: talent + (roles[3] - 2) * 0.55 + (state?.development ?? 0) + (state?.coach ?? 0) * 1.5 };
}

function cupEntrants(world, career, definition, previous, power, nationalEligible) {
  if (definition.tip === 3) {
    const eligible = world.nats.filter(nation => nation.id > 0 && (definition.id === 242
      ? [2, 6].includes(nation.kita) : !definition.kita || nation.kita === definition.kita));
    return eligible.filter(nationalEligible).map(team => ({
      team, strength: power(team),
    })).sort((a, b) => b.strength - a.strength || a.team.id - b.team.id).map(entry => entry.team);
  }
  if (definition.tip === 4) {
    const seen = new Set();
    const winners = (career.systems.competitions?.champions ?? []).filter(item => item.club && item.competition)
      .flatMap(item => {
        if (seen.has(item.club)) return [];
        const club = world.clubs.find(team => team.id === item.club);
        if (!club) return [];
        seen.add(club.id);
        return [club];
      });
    const regional = world.clubs.filter(team => team.id > 0 && team.lig && !seen.has(team.id))
      .sort((a, b) => power(b) - power(a));
    return [...winners, ...regional.slice(0, 32)];
  }
  return ratedTeams(world, career, definition, previous);
}

function cupMatch(career, competition, home, away, lineup, knockout, onMatch, national) {
  const a = home && lineup(home);
  const b = away && lineup(away);
  const unplayed = unplayedMatch(home, away, a, b);
  if (unplayed) return unplayed;
  const seed = career.systems.seed + turn(career) * 41.03 + competition * 779 + home.id * 5 + away.id;
  const homeStrength = a.strength;
  const awayStrength = b.strength;
  const homeGoals = matchRules.tournamentGoals(seed, homeStrength + (a.attackBonus ?? 0), awayStrength, true);
  const awayGoals = matchRules.tournamentGoals(seed, awayStrength + (b.attackBonus ?? 0), homeStrength, false);
  const penalties = knockout && homeGoals === awayGoals;
  const shootout = penalties ? penaltyShootout(career, a.players, b.players, seed + 48) : undefined;
  const winner = shootout ? (shootout[0] > shootout[1] ? home : away)
    : homeGoals === awayGoals ? null : homeGoals > awayGoals ? home : away;
  const match = { a: home.name, b: away.name, home: home.id, away: away.id, aGoals: homeGoals,
    bGoals: awayGoals, winner: winner?.name, winnerId: winner?.id, penalties, shootout };
  return onMatch(match, a, b, seed, national);
}

function seedGroups(teams) {
  const groups = Array.from({ length: teams.length / 4 }, () => []);
  for (let index = 0; index < teams.length; index++) {
    const pot = Math.floor(index / groups.length);
    const target = pot % 2 ? groups.length - 1 - index % groups.length : index % groups.length;
    groups[target].push(teams[index]);
  }
  return groups;
}

const groupOrder = (a, b) => b.points - a.points || (b.goals - b.conceded) - (a.goals - a.conceded)
  || b.goals - a.goals || a.id - b.id;
function groupResults(group, matches) {
  const table = new Map(group.filter(Boolean).map(team => [team.id, { id: team.id, name: team.name, played: 0, points: 0, goals: 0, conceded: 0 }]));
  for (const match of matches) {
    for (const [id, scored, conceded] of [[match.home, match.aGoals, match.bGoals], [match.away, match.bGoals, match.aGoals]]) {
      const row = table.get(id);
      if (!row) continue;
      row.played++;
      row.points += matchPoints(match, id);
      row.goals += scored;
      row.conceded += conceded;
    }
  }
  return [...table.values()].sort(groupOrder);
}

export function simulateInternational(world, career, competitions, clubTeam, prepareClubTeams, onChampion, onMatch) {
  const stage = cupStages.get(career.week);
  if (!stage) return;
  const active = new Set(career.systems.activeLeagues);
  const regions = new Set(world.ligs.filter(item => active.has(item.id)).map(item => item.kita));
  const definitions = world.ligs.filter(item => {
    if (competitions.cups[`cup-${item.id}`]) return true;
    if (item.tip === 3) {
      const [interval, offset] = nationalCycle[item.id] ?? [4, 0];
      return career.year % interval === offset;
    }
    return item.tip === 2 ? regions.has(item.kita) : item.tip === 4 && career.year % 4 === 2;
  });
  const history = competitions.leagueHistory?.[0];
  const previous = history && Object.fromEntries(Object.entries(history.tables ?? {})
    .filter(([id]) => !history.incompleteLeagues?.includes(Number(id))));
  for (const definition of definitions) {
    const key = `cup-${definition.id}`;
    const existing = competitions.cups[key];
    if (existing?.winner || existing?.complete || existing?.rounds.some(round => round.week === career.week)
        || (!existing && career.week !== 7)) continue;
    const national = definition.tip === 3;
    const youth = definition.id === 228 || definition.tip === 2 && definition.seviye === 4;
    const scores = new Map();
    const lineup = entity => {
      if (!scores.has(entity.id)) scores.set(entity.id,
        national ? nationalTeam(nationalRoster(world, career, entity.id, youth), career, entity.id) : clubTeam(entity, youth));
      return scores.get(entity.id);
    };
    const play = (home, away, knockout) => cupMatch(career, definition.id, home, away, lineup, knockout, onMatch, national);
    const pool = national ? world.nats : world.clubs;
    const byId = new Map(pool.map(team => [team.id, team]));
    const cup = existing ?? { title: definition.name, rounds: [], groups: [], next: [] };
    const matches = [];
    const prepare = teams => {
      if (national) return;
      prepareClubTeams([...new Map(teams.filter(Boolean).map(team => [team.id, team])).values()], youth);
      scores.clear();
    };
    if (stage === 'Eleme') {
      if (existing && !cup.qualifying) continue;
      let field;
      let groupSize;
      if (cup.qualifying) {
        field = cup.qualifying.teams.map(id => byId.get(id));
        groupSize = cup.qualifying.groupSize;
      } else {
        const entrants = cupEntrants(world, career, definition, previous, entity => lineup(entity).strength, nation => {
          const team = lineup(nation);
          return team.players.length >= 11 && team.players.some(player => player.poz === 0);
        });
        if (entrants.length < 4) continue;
        groupSize = 2 ** Math.floor(Math.log2(Math.min(32, entrants.length)));
        const preliminary = Math.min(groupSize / 2, entrants.length - groupSize);
        field = definition.tip === 2 ? entrants : entrants.slice(0, groupSize + preliminary);
      }
      prepare(field);
      if (field.length > groupSize) {
        const ties = Math.min(field.length - groupSize, Math.floor(field.length / 2));
        const automatic = field.slice(0, field.length - ties * 2);
        const qualifying = field.slice(automatic.length);
        const winners = [];
        for (let index = 0; index < ties; index++) {
          const match = play(qualifying[index], qualifying.at(-1 - index), true);
          matches.push(match);
          winners.push(byId.get(match.winnerId));
        }
        field = [...automatic, ...winners];
      }
      if (field.length > groupSize) {
        cup.qualifying = { groupSize, teams: field.map(team => team?.id ?? null) };
      } else {
        delete cup.qualifying;
        cup.groups = seedGroups(field).map(teams => teams.map(team => team?.id ?? null));
      }
      competitions.cups[key] = cup;
    } else if (career.week <= 26) {
      const index = [14, 20, 26].indexOf(career.week);
      prepare(cup.groups.flat().map(id => byId.get(id)));
      cup.tables = cup.groups.map(group => {
        const teams = group.map(id => byId.get(id));
        const game = roundRobin(teams, 1)[index].map(([home, away]) =>
          play(home, away, false));
        matches.push(...game);
        const previousMatches = cup.rounds.filter(round => round.stage.startsWith('Grup'))
          .flatMap(round => round.matches.filter(match => group.includes(match.home)));
        return groupResults(teams, [...previousMatches, ...game]);
      });
      if (career.week === 26) {
        const first = cup.tables.map(table => table[0]?.id ?? null);
        const second = cup.tables.map(table => table[1]?.id ?? null).reverse();
        cup.next = first.flatMap((id, index) => [id, second[index]]);
      }
    } else {
      const size = ({ 33: 16, 38: 8, 44: 4, 50: 2 })[career.week];
      if (cup.next.length !== size) continue;
      prepare(cup.next.map(id => byId.get(id)));
      for (let index = 0; index < cup.next.length; index += 2) {
        matches.push(play(byId.get(cup.next[index]), byId.get(cup.next[index + 1]), true));
      }
      cup.next = matches.map(match => match.winnerId);
      if (cup.next.length === 1) {
        const winner = byId.get(cup.next[0]);
        cup.complete = true;
        if (winner) {
          cup.winner = winner.name;
          onChampion(key, definition.name, winner, national, youth);
        }
      }
    }
    cup.rounds.push({ week: career.week, stage, matches });
    payContinentalRound(world, career, definition, stage, matches, stage === 'Eleme' && !cup.qualifying ? cup.groups : undefined);
    if (national) {
      const points = competitions.nationalPoints ??= {};
      for (const match of matches) {
        for (const id of [match.home, match.away]) {
          if (id && match.unplayed !== 'bye') points[id] = (points[id] ?? 0) + matchPoints(match, id);
        }
      }
    }
  }
}

export function leaguePlayoff(career, id, entrants, lineup, onMatch, light = false) {
  const matches = [];
  const roundNames = { 2: 'Final', 4: 'Yarı final', 8: 'Çeyrek final' };
  let bracket = [...entrants];
  while (bracket.length >= 2) {
    const next = [];
    for (let index = 0; index < Math.floor(bracket.length / 2); index++) {
      const a = bracket[index];
      const b = bracket.at(-1 - index);
      let match;
      if (light && a && b) {
        const [aGoals, bGoals] = matchGoals(a, b, career.year, career.week + bracket.length);
        const winner = aGoals === bGoals ? (chance(id + a.id * 17 + b.id * 37 + career.year) < 0.5 ? a : b)
          : aGoals > bGoals ? a : b;
        match = { home: a.id, away: b.id, a: a.name, b: b.name, aGoals, bGoals, winner: winner.name, winnerId: winner.id,
          ...(aGoals === bGoals ? { tiebreak: true } : {}) };
      } else {
        match = cupMatch(career, id + bracket.length, a, b, lineup, true, onMatch, false);
      }
      matches.push({ ...match, stage: roundNames[bracket.length] ?? 'Eleme' });
      next.push(match.winnerId == null ? null : match.winnerId === a?.id ? a : b);
    }
    if (bracket.length % 2) next.unshift(bracket[Math.floor(bracket.length / 2)]);
    bracket = next;
  }
  return { winner: bracket[0]?.id, matches };
}
