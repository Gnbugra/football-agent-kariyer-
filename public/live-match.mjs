import { clubLineup } from './competitions.mjs';
import { isChair, medicalSupport } from './clubs.mjs';
import { chance, effectiveTraits, leagueSeason, registerWaitingPlayers, rosterIndex, turn } from './engine.mjs';
import { nationalFormations } from './formats.mjs';
import { seedLeagueRosters } from './roster-seeding.mjs';
import { finishingWeights, matchCardRisk, matchPositions, minimumMatchPlayers, weightedPlayer } from './match-effects.mjs';
import { matchInjuryRisk } from './player-character.mjs';

export const tactics = {
  defend: ['Savunma', -0.0035, 0.003],
  balance: ['Dengeli', 0, 0],
  attack: ['Hücum', 0.0045, -0.0025],
};

export const matchCeremony = (home, away) => [
  { minute: 0, type: 'Maç önü seremonisi', player: `${home} · ${away}` },
  { minute: 0, type: 'Yazı tura' },
];

function makeTeam(career, club, roster) {
  const lineup = clubLineup(career, club, roster);
  const medical = medicalSupport(career, club);
  const team = {
    id: club.id, name: club.name, starters: [...lineup.players], appearances: [...lineup.players],
    bench: lineup.available.filter(player => !lineup.players.includes(player)).slice(0, 9),
    formation: lineup.formation, baseline: lineup.strength, ratings: lineup.ratings,
    homeAdvantage: lineup.homeAdvantage, tactic: 'balance', changes: 0, goals: 0,
    coachTraits: lineup.coachTraits, attackBonus: lineup.attackBonus, medical,
    skills: Object.fromEntries(lineup.available.map(player => [player.id, [0, 1, 2, 3].map(pos => finishingWeights(career, player, undefined, pos))])),
    risks: Object.fromEntries(lineup.available.map(player => [player.id, matchInjuryRisk(career, player, medical, lineup.coachTraits)])),
    stats: { shots: 0, onTarget: 0, xg: 0, saves: 0, corners: 0, passes: 0, passesCompleted: 0, offsides: 0 },
  };
  updateRoles(team, 0);
  return team;
}

function updateRoles(team, minute) {
  const previous = team.roles ?? {};
  const assignments = matchPositions(team.starters, team.formation);
  const stints = team.stints ??= {};
  for (const [id, pos] of Object.entries(previous)) {
    if (assignments[id] !== pos) stints[id].at(-1)[2] = minute;
  }
  for (const [id, pos] of Object.entries(assignments)) {
    if (previous[id] !== pos) (stints[id] ??= []).push([pos, minute]);
  }
  team.roles = assignments;
}

function trackRoles(session, side, minute) {
  const team = session[side + 'Team'];
  const keeper = Object.keys(team.roles ?? {}).find(id => team.roles[id] === 0);
  updateRoles(team, minute);
  const next = team.starters.find(player => team.roles[player.id] === 0);
  if (keeper && next && Number(keeper) !== next.id) {
    session.events.push({ minute, side, type: 'Kaleci değişti', player: next.name, id: next.id });
  }
}

export function prepareLiveMatch(world, career, league, homeId) {
  if (!career.systems.activeLeagues.includes(league)) return null;
  registerWaitingPlayers(world, career);
  seedLeagueRosters(world, career, [league]);
  const fixture = leagueSeason(world, league, career.year, career.week, career, true)
    .fixtures.find(match => match.home.id === homeId);
  if (!fixture) return null;
  const { home, away } = fixture;
  const side = isChair(career, home) ? 'home' : isChair(career, away) ? 'away' : null;
  if (!side) return null;
  const rosters = rosterIndex(world, career);
  const homeTeam = makeTeam(career, home, rosters.get(home.id) ?? []);
  const awayTeam = makeTeam(career, away, rosters.get(away.id) ?? []);
  if (homeTeam.starters.length < minimumMatchPlayers || awayTeam.starters.length < minimumMatchPlayers) return null;
  return {
    home: home.id, away: away.id, league, year: career.year, week: career.week, minute: 0, side,
    seed: career.systems.seed + turn(career) * 71 + home.id * 233 + away.id,
    homeTeam, awayTeam,
    traits: Object.fromEntries([...rosters.get(home.id) ?? [], ...rosters.get(away.id) ?? []]
      .map(player => [player.id, effectiveTraits(career, player)])),
    events: matchCeremony(home.name, away.name),
  };
}

const controlledTeam = session => session[session.side + 'Team'];

export function liveDecision(session, key, value, replacement) {
  if (session.minute >= 90 || session.stoppage) return 'Maç tamamlandı.';
  const team = controlledTeam(session);
  if (!team) return 'Bu maçta takım yönetmiyorsun.';
  if (!team.roles) updateRoles(team, 0);
  if (key === 'tactic' && Object.hasOwn(tactics, value)) {
    if (team.tactic === value) return '';
    team.tactic = value;
    session.events.push({ minute: session.minute, side: session.side, type: 'Taktik', player: tactics[value][0] });
    return '';
  }
  if (key === 'formation' && Object.hasOwn(nationalFormations, value)) {
    if (team.formation === value) return '';
    team.formation = value;
    trackRoles(session, session.side, session.minute);
    session.events.push({ minute: session.minute, side: session.side, type: 'Diziliş', player: value });
    return '';
  }
  if (key !== 'substitution') return 'Geçersiz maç kararı.';
  if (team.changes >= 5) return 'Beş oyuncu değişikliği yapıldı.';
  const index = team.starters.findIndex(player => player.id === value);
  const bench = team.bench.findIndex(player => player.id === replacement);
  if (index < 0 || bench < 0) return 'Sahadaki bir oyuncuyu ve yedekten girecek oyuncuyu seç.';
  const outgoing = team.starters[index];
  const [incoming] = team.bench.splice(bench, 1);
  team.starters[index] = incoming;
  team.appearances.push(incoming);
  team.changes++;
  trackRoles(session, session.side, session.minute);
  session.events.push({ minute: session.minute, side: session.side, type: 'Oyuncu değişikliği',
    player: `${outgoing.name} → ${incoming.name}`, playerIds: [outgoing.id, incoming.id] });
  return '';
}

function strength(team) {
  const average = players => players.reduce((sum, player) => sum + (team.ratings[player.id] ?? 55), 0) / 11;
  return team.baseline + average(team.starters) - average(team.appearances.slice(0, 11));
}

function actions(session, side, minute) {
  const team = session[side + 'Team'];
  const opposition = session[side === 'home' ? 'awayTeam' : 'homeTeam'];
  const seed = session.seed + minute * 491.17 + (side === 'home' ? 100 : 971);
  const roles = nationalFormations[team.formation];
  const against = nationalFormations[opposition.formation];
  const strengthAdvantage = (strength(team) - strength(opposition)) / 250;
  const venueAdvantage = session.homeTeam.homeAdvantage / 230 * (side === 'home' ? 1 : -1)
    * (session.awayTeam.coachTraits?.includes(54) ? 0.5 : 1);
  const [, attack] = tactics[team.tactic];
  const [, , defense] = tactics[opposition.tactic];
  const chanceOfShot = Math.min(0.35, Math.max(0.04, 0.13 + strengthAdvantage * 0.3 + venueAdvantage * 0.25
    + attack * 6 - defense * 5 + (roles[3] - against[1] + 2) * 0.012 + (team.attackBonus ?? 0) * 0.004
    + (team.coachTraits?.includes(56) && minute >= 65 && opposition.goals - team.goals === 1 ? 0.018 : 0)));
  const passes = 2 + Math.floor(chance(seed + 11) * 7);
  team.stats.passes += passes;
  team.stats.passesCompleted += Math.floor(passes * Math.min(0.95, 0.74 + chance(seed + 12) * 0.2));
  if (chance(seed + 19) < 0.045) team.stats.offsides++;
  if (chance(seed + 17) < 0.07) team.stats.corners++;
  if (chance(seed + 1) < chanceOfShot && team.starters.length) {
    team.stats.shots++;
    const quality = Math.min(0.52, Math.max(0.05, 0.11 + chance(seed + 3) * 0.18 + strengthAdvantage * 0.1));
    team.stats.xg += quality;
    const provisionalGoal = chance(seed + 4) < quality;
    const review = provisionalGoal && chance(seed + 30) < 0.18;
    const disallowed = review && chance(seed + 31) < 0.40;
    const goal = provisionalGoal && !disallowed;
    if (review) {
      session.events.push({ minute, side, type: 'VAR incelemesi', player: team.name });
      if (disallowed) session.events.push({ minute, side, type: 'Gol iptal edildi', player: team.name });
    }
    if (!disallowed && (goal || chance(seed + 5) < 0.32)) {
      team.stats.onTarget++;
      if (!goal) opposition.stats.saves++;
      if (!goal && !disallowed && chance(seed + 32) < 0.22) {
        session.events.push({ minute, side: side === 'home' ? 'away' : 'home', type: 'Çizgiden kurtarış', player: opposition.name });
      }
    }
    if (goal) {
      team.goals++;
      const position = player => team.roles?.[player.id] ?? player.poz;
      const preferred = team.starters.filter(player => position(player) >= 2);
      const scorer = weightedPlayer(preferred.length ? preferred : team.starters, seed + 8,
        player => (team.skills?.[player.id]?.[position(player)]?.goal ?? team.skills?.[player.id]?.goal ?? 1)
          * (session.traits?.[player.id]?.includes(40) && team.appearances.indexOf(player) >= 11 ? 2 : 1));
      const helpers = team.starters.filter(player => player.id !== scorer.id && position(player) !== 0);
      const assist = weightedPlayer(helpers, seed + 9, player => team.skills?.[player.id]?.[position(player)]?.assist ?? team.skills?.[player.id]?.assist ?? 1);
      session.events.push({ minute, side, type: 'Gol', player: scorer.name, id: scorer.id, assist: assist?.id });
    }
  }
  if (team.starters.length) {
    const index = Math.floor(chance(seed + 22) * team.starters.length);
    const player = team.starters[index];
    const risk = matchCardRisk(session.traits?.[player.id] ?? [], team.coachTraits);
    if (chance(seed + 21) < risk) {
      const red = chance(seed + 23) < 0.055 || session.events.some(event =>
        event.side === side && event.type === 'Sarı kart' && event.id === player.id);
      session.events.push({ minute, side, type: red ? 'Kırmızı kart' : 'Sarı kart', player: player.name, id: player.id });
      if (red) {
        team.starters.splice(index, 1);
        trackRoles(session, side, minute);
      }
    }
  }
  const risk = player => team.risks?.[player.id] ?? 0.0135;
  const incident = team.starters.reduce((total, player) => total + risk(player), 0) / 90;
  if (chance(seed + 53) < incident && team.starters.length) {
    const hurt = weightedPlayer(team.starters, seed + 54, risk);
    team.starters.splice(team.starters.indexOf(hurt), 1);
    session.events.push({ minute, side, type: 'Sakatlık', player: hurt.name, id: hurt.id, severe: chance(seed + 53) < incident * 0.25 });
    if (team.changes < 5 && team.bench.length) {
      const index = team.bench.findIndex(player => player.poz === hurt.poz);
      const [replacement] = team.bench.splice(Math.max(0, index), 1);
      team.appearances.push(replacement);
      team.starters.push(replacement);
      team.changes++;
      session.events.push({ minute, side, type: 'Oyuncu değişikliği', player: `${hurt.name} → ${replacement.name}`,
        playerIds: [hurt.id, replacement.id] });
    }
    trackRoles(session, side, minute);
  }
  if (side !== session.side && team.coachTraits?.includes(55) && [55, 62, 69, 76, 83].includes(minute)
      && team.changes < 5 && team.bench.length) {
    const incoming = team.bench.find(player => player.poz > 0) ?? team.bench[0];
    const outgoing = team.starters.find(player => player.poz === incoming.poz && team.appearances.indexOf(player) < 11);
    if (outgoing) liveDecision({ ...session, side }, 'substitution', outgoing.id, incoming.id);
  }
}

export function tickLiveMatch(session, end = session.minute + 1) {
  for (const team of [session.homeTeam, session.awayTeam]) if (!team.roles) updateRoles(team, 0);
  while (!session.stoppage && session.minute < Math.min(90, end)) {
    session.minute++;
    for (const side of ['home', 'away']) {
      actions(session, side, session.minute);
      if (session[side + 'Team'].starters.length >= minimumMatchPlayers) continue;
      const winnerId = session[side === 'home' ? 'awayTeam' : 'homeTeam'].id;
      session.stoppage = { unplayed: 'walkover', winnerId };
      session.events.push({ minute: session.minute, side, type: 'Maç yetersiz oyuncu nedeniyle durduruldu' });
      break;
    }
    if (session.minute === 90 && !session.stoppage) session.events.push({ minute: 90, type: 'Maç sonu' });
  }
  return session;
}
