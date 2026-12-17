import {
  chance, clubFor, datasets, divisionFor, leagueSeason, playerFor, record,
} from './engine.mjs';
import { isChair } from './clubs.mjs';
import { competitionState } from './competitions.mjs';
import { leagueScore } from './match-effects.mjs';

export function careerExtras(career) {
  return career.systems.extras ??= {
    favorites: [], edits: { players: {}, clubs: {}, leagues: {} }, papers: [],
    credits: 0, spent: 0, items: [], palette: 'classic', bets: { balance: 2000, tickets: [] },
  };
}

export const themes = {
  classic: ['Kulüp yeşili', 0], navy: ['Gece mavisi', 60], amber: ['Altın tribün', 100],
};

export function toggleFavorite(career, id) {
  const values = careerExtras(career).favorites;
  const index = values.indexOf(id);
  if (index >= 0) values.splice(index, 1);
  else values.push(id);
}

export function storeAction(career, item) {
  if (!Object.hasOwn(themes, item)) return 'Bu tema bulunamadı.';
  const state = careerExtras(career);
  if (item !== 'classic' && !state.items.includes(item)) {
    const cost = themes[item][1];
    if (state.credits < cost) return 'Kariyer puanın bu tema için yeterli değil.';
    state.credits -= cost;
    state.spent += cost;
    state.items.push(item);
  }
  state.palette = item;
  return '';
}

export const vipTier = career => {
  const lifetime = careerExtras(career).credits + careerExtras(career).spent;
  return lifetime >= 225 ? 'Altın' : lifetime >= 100 ? 'Gümüş' : lifetime >= 30 ? 'Bronz' : 'Aday';
};

function validInt(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function editDatabase(base, career, subject, id, fields) {
  const edits = careerExtras(career).edits;
  const name = fields.name?.trim();
  if (subject !== 'leagues' && (!name || name.length > 64)) return '1–64 karakterlik bir ad gir.';
  if (subject === 'players') {
    const row = base[career.dataset].find(item => item.id === id);
    if (!row) return 'Bu oyuncu başlangıç veritabanında yok.';
    if (!validInt(fields.ca, 1, 99) || !validInt(fields.pa, fields.ca, 99)) return 'Genel ve potansiyel değerleri geçersiz.';
    const key = career.dataset + ':' + id;
    edits.players[key] = { name, ca: fields.ca, pa: fields.pa };
    const state = career.players[id];
    if (state) state.ability = fields.ca;
  } else if (subject === 'clubs') {
    if (!clubFor(base, id) || !validInt(fields.rep, 1, 10)) return 'Kulüp veya saygınlık değeri geçersiz.';
    edits.clubs[id] = { name, rep: fields.rep };
  } else if (subject === 'leagues') {
    const league = base.ligs.find(item => item.id === id && item.tip === 1);
    const teams = base.clubs.filter(club => club.id > 0 && divisionFor(career, club) === id).length;
    const lower = league && base.ligs.find(item => item.tip === 1 && item.ulke === league.ulke && item.seviye === league.seviye + 1);
    const lowerCount = lower && base.clubs.filter(club => club.id > 0 && divisionFor(career, club) === lower.id).length;
    if (!league || teams < 2) return 'Düzenlenebilir bir yerel lig seç.';
    if (!validInt(fields.direct, 0, 6) || !validInt(fields.playoff, 0, 2)
        || fields.direct + fields.playoff > Math.min(teams - 2, lowerCount ? lowerCount - 2 : teams - 2)) {
      return 'Yükselme ve düşme kontenjanı liglerdeki takım sayısını aşıyor.';
    }
    const quotas = [fields.cham, fields.uefa, fields.conf];
    if (quotas.some(slot => !validInt(slot, 0, 12)) || quotas.reduce((total, slot) => total + slot, 0) > teams) {
      return 'Kıtasal kupa kontenjanları geçersiz.';
    }
    edits.leagues[id] = { name: name || league.name, direct: fields.direct, playoff: fields.playoff,
      cham: fields.cham, uefa: fields.uefa, conf: fields.conf };
  } else return 'Geçersiz düzenleme türü.';
  record(career, 'Veritabanı düzenlemesi bu kariyere uygulandı.');
  return '';
}

export function careerWorld(base, career) {
  const edits = careerExtras(career).edits;
  const keys = Object.keys(datasets);
  return {
    ...base,
    ...Object.fromEntries(keys.map(key => [key, base[key].map(player => {
      const patch = edits.players[key + ':' + player.id];
      return patch ? { ...player, ...patch } : player;
    })])),
    clubs: base.clubs.map(club => edits.clubs[club.id] ? { ...club, ...edits.clubs[club.id] } : club),
    ligs: base.ligs.map(league => edits.leagues[league.id]
      ? { ...league, ...edits.leagues[league.id], customFormat: edits.leagues[league.id] } : league),
  };
}

const ticketOptions = ['home', 'draw', 'away'];

export function projectedOdds(home, away) {
  const boost = Math.max(-0.19, Math.min(0.19, ((Number(home.rep) || 0) - (Number(away.rep) || 0)) * 0.035));
  return Object.fromEntries(ticketOptions.map((side, index) => {
    const probability = [0.42 + boost, 0.27, 0.31 - boost][index];
    return [side, Math.round(0.93 / probability * 100) / 100];
  }));
}

export function placeTicket(world, career, league, homeId, pick, stake) {
  const model = careerExtras(career).bets;
  if (!career.systems.activeLeagues.includes(league)) return 'Tahmin için etkin bir lig seç.';
  const match = leagueSeason(world, league, career.year, career.week, career, true)
    .fixtures.find(item => item.home.id === homeId);
  if (!match || !ticketOptions.includes(pick)) return 'Bu fikstür artık açık değil.';
  if (isChair(career, match.home) || isChair(career, match.away)) return 'Yönettiğin kulübün maçına kupon açamazsın.';
  if (!validInt(stake, 10, 500) || stake > model.balance) return '10–500 puan arasında, bakiyen kadar tutar gir.';
  if (model.tickets.some(item => item.state === 'pending' && item.year === career.year
      && item.week === career.week && item.league === league && item.home === homeId)) return 'Bu maç için zaten bir kuponun var.';
  const odds = projectedOdds(match.home, match.away)[pick];
  model.balance -= stake;
  model.tickets.unshift({ year: career.year, week: career.week, league, home: homeId, away: match.away.id,
    title: `${match.home.name} – ${match.away.name}`, pick, stake, odds, state: 'pending' });
  return '';
}

const draftLeague = world => world.ligs.find(league => league.ulke === 'USA' && league.seviye === 1 && league.tip === 1);

function draftAdvance(world, career, requested) {
  const state = careerExtras(career).draft;
  if (!state || state.year !== career.year || state.cursor >= state.order.length) return 'Şu anda bir draft seçimi yok.';
  const team = clubFor(world, state.order[state.cursor]);
  if (requested != null && !isChair(career, team)) return 'Sıra otomatik seçim yapan bir kulüpte.';
  const candidate = requested == null ? state.pool[0] : state.pool.find(item => item.id === requested);
  if (!candidate) return 'Bu aday zaten seçilmiş veya listede yok.';
  state.pool = state.pool.filter(item => item.id !== candidate.id);
  career.systems.youth.push({ ...candidate, club: team.id, nclub: team.name });
  state.picks.push({ name: candidate.name, club: team.name, playerId: candidate.id, clubId: team.id,
    round: 1 + Math.floor(state.cursor / state.teamCount) });
  state.cursor++;
  return '';
}

export function draftAction(world, career, action, id) {
  const league = draftLeague(world);
  if (!league) return 'Başlangıç verisinde draft ligi bulunamadı.';
  const state = careerExtras(career);
  if (action === 'start') {
    if (career.week > 3) return 'Draft sezonun ilk üç haftasında yapılır.';
    if (state.draft?.year === career.year) return 'Bu sezonun draftı zaten açılmış.';
    const teams = world.clubs.filter(team => team.id > 0 && divisionFor(career, team) === league.id);
    const history = competitionState(career).leagueHistory?.[0]?.tables[league.id] ?? [];
    const ranks = new Map(history.map((row, index) => [row.id, index]));
    const order = teams.sort((a, b) => (ranks.get(b.id) ?? -1) - (ranks.get(a.id) ?? -1)
      || a.rep - b.rep || a.id - b.id).map(club => club.id);
    const size = order.length * 2;
    const territory = world.nats.filter(nation => ['USA', 'CAN', 'MEX'].includes(nation.kisa));
    const pool = world.pla_names.filter(row => territory.some(nation => nation.id === row.nat));
    if (order.length < 2 || !pool.length) return 'Draft için yeterli kulüp veya aday verisi yok.';
    const seed = career.systems.seed + career.year;
    const candidates = Array.from({ length: size }, (_, index) => {
      const name = pool[(Math.floor(chance(seed) * pool.length) + index * 29) % pool.length];
      const nation = territory.find(item => item.id === name.nat);
      const ability = Math.floor(chance(seed + index * 16.7) * 24) + 40;
      return { id: 1500000000 + (career.year - 2024) * 500 + index, name: name.name, nat: name.nat, nnat: nation?.name,
        born: career.year - 18 - index % 4, ca: ability, pa: Math.min(92, ability + 13 + index % 11),
        poz: index % 4, age: 18 + index % 4, maas: 6500, value: ability * 1800, sez_bit: career.year + 2 };
    }).sort((a, b) => b.ca - a.ca || b.pa - a.pa);
    state.draft = { year: career.year, order: [...order, ...order], teamCount: order.length, pool: candidates, picks: [], cursor: 0 };
    record(career, `${league.name} draftı açıldı.`);
    return '';
  }
  if (action === 'pick') return draftAdvance(world, career, id);
  const draft = state.draft;
  if (!draft || draft.year !== career.year || draft.cursor >= draft.order.length) return 'Şu anda açık bir draft yok.';
  const start = draft.cursor;
  const max = action === 'complete' ? draft.order.length : start + 1;
  while (draft.cursor < max && draft.cursor < draft.order.length) {
    if (action === 'complete' && isChair(career, clubFor(world, draft.order[draft.cursor]))) break;
    const error = draftAdvance(world, career);
    if (error) return error;
  }
  return draft.cursor === start ? 'Sıra senin kulübünde. Bir oyuncu seç.' : '';
}

export function settleExtras(world, career, week, archive, extras = {}) {
  const state = careerExtras(career);
  const draft = state.draft;
  if (draft?.year === career.year && week === 3 && draft.cursor < draft.order.length) {
    while (draft.cursor < draft.order.length && !draftAdvance(world, career)) {
      // Unused choices are handled automatically when the draft window closes.
    }
    record(career, 'Draft penceresi kapandı. Kalan seçimler otomatik yapıldı.');
  }
  const rewards = 2 + Math.min(10, Math.max(0, extras.transfers ?? 0)) + (week === 52 ? 15 : 0);
  state.credits += rewards;
  for (const ticket of state.bets.tickets) {
    if (ticket.state !== 'pending' || ticket.year !== career.year || ticket.week !== week) continue;
    const match = archive.matches[ticket.league]?.find(item => !item.unplayed && item.home === ticket.home && item.away === ticket.away);
    const result = match && (match.homeGoals > match.awayGoals ? 'home' : match.homeGoals < match.awayGoals ? 'away' : 'draw');
    ticket.state = !match ? 'void' : result === ticket.pick ? 'won' : 'lost';
    ticket.payout = !match ? ticket.stake : result === ticket.pick ? Math.round(ticket.stake * ticket.odds) : 0;
    state.bets.balance += ticket.payout;
  }
  while (state.bets.tickets.length > 120 && state.bets.tickets.at(-1).state !== 'pending') state.bets.tickets.pop();
  if (week === 52 || week % 6 === 0) {
    const competitions = competitionState(career);
    const matches = Object.values(archive.matches).flat()
      .sort((a, b) => b.homeGoals + b.awayGoals - (a.homeGoals + a.awayGoals));
    const headlineMatches = matches.slice(0, 3).map(match => ({ home: match.home, away: match.away, score: leagueScore(match) }));
    const headlines = headlineMatches.map(match => `${clubFor(world, match.home)?.name} ${match.score} ${clubFor(world, match.away)?.name}`);
    const champions = competitions.champions.filter(item => item.year === career.year)
      .map(item => ({ name: item.name, club: item.club, title: item.title ?? item.type }));
    const standings = competitions.leagueHistory?.find(item => item.year === career.year);
    state.papers.unshift({ year: career.year, week, headlines, headlineMatches, champions: week === 52 ? champions : champions.slice(0, 4),
      movements: week === 52 ? standings?.movements ?? [] : [],
      award: week === 52 ? competitions.pastStats[0]?.awards?.player?.name : undefined,
      awardId: week === 52 ? competitions.pastStats[0]?.awards?.player?.id : undefined,
      transfers: career.systems.transfers.filter(item => item.year === career.year && item.week >= week - 5)
        .slice(0, 5).map(item => ({ name: playerFor(world, career, item.pid)?.name, club: clubFor(world, item.to)?.name,
          playerId: item.pid, clubId: item.to, fee: item.fee })) });
    state.papers.length = Math.min(100, state.papers.length);
  }
}
