import { ageAt, affinity, chance, creditRival, effectiveTraits, limits, marketValue, playerAgency, playerNation,
  profile, record, rivalAgencies, rivalFunds, rounded, signingTerms, turn } from './engine.mjs';
import { rivalPersonnel } from './agency-personnel.mjs';

const quietWeeks = 12;

export function representationThresholds(career, player) {
  const shift = effectiveTraits(career, player).includes(36) ? 10 : 0;
  return { risk: limits.talk + shift, release: limits.talk - 18 + shift };
}

function agencyMove(career, player, state, from, to, fee, payment, type) {
  if (to >= 0) creditRival(career, to, -payment);
  if (from >= 0) creditRival(career, from, fee);
  if (from === 'own') {
    career.cash += fee;
    state.earnings = (state.earnings ?? 0) + fee;
    delete career.systems.pending[player.id];
    delete career.systems.negotiations[player.id];
    if (career.systems.loanMarket) delete career.systems.loanMarket[player.id];
  }
  state.signed = false;
  state.rival = to;
  state.agencyChangedAt = turn(career);
  delete state.representationWarning;
  career.players[player.id] = state;
  const moves = career.systems.agencyMoves ??= [];
  moves.unshift({ player: player.id, from, to, fee, payment, type, year: career.year, week: career.week });
  if (moves.length > 100) moves.length = 100;
}

function agencyProposal(career, player, state, from, country, seed, teams, counts, stats, unavailable) {
  const playerValue = marketValue(career, player);
  const fee = from === 'own' ? Math.max(500, rounded(playerValue * 0.0025))
    : from >= 0 ? signingTerms(career, player).compensation : 0;
  const incentive = Math.max(500, rounded(playerValue * 0.0045));
  const payment = incentive + fee;
  const quality = Number(state.ability) || 0;
  const form = state.form ?? 70;
  const age = ageAt(career, player);
  const seasonImpact = Math.min(7, (stats?.goals ?? 0) * 0.55 + (stats?.assists ?? 0) * 0.4);
  const score = agency => {
    if (!agency) return 0;
    const level = 1 - agency.id / rivalAgencies.length;
    const representative = teams[agency.id].employees.find(person => person.role === 'assistant');
    return 40 * level + (agency.country === country ? 11 : 0) + (counts?.get(agency.id) ?? 0) * -0.035
      + (representative.quality - 65) * 0.08;
  };
  const currentScore = typeof from === 'number' ? score(rivalAgencies[from]) : 0;
  let best;
  for (const agency of rivalAgencies) {
    if (agency.id === from || unavailable?.has(agency.id) || (counts?.get(agency.id) ?? 0) >= 450) continue;
    const budget = rivalFunds(career, agency.id);
    if (payment > budget * 0.12) continue;
    const reputation = 1 - agency.id / rivalAgencies.length;
    const fit = 64 + reputation * 17;
    const local = agency.country === country;
    if (quality < fit - (local ? 29 : 20) && (age > 21 || player.pa < fit - 12)) continue;
    const interest = score(agency) - 0.50 * Math.abs(quality - fit) + (form - 65) * 0.15 + seasonImpact
      + chance(seed + agency.id * 71) * 14;
    if (from >= 0 && (score(agency) < currentScore + 3 || (!local && quality < 60))) continue;
    if (!best || interest > best.interest) best = { id: agency.id, interest, payment, fee };
  }
  return best;
}

export function reviewRepresentation(world, career, player, state) {
  if (!state.signed) return;
  const relation = affinity(career, player);
  const thresholds = representationThresholds(career, player);
  const warning = state.representationWarning;
  const now = turn(career);
  if (relation >= thresholds.risk) {
    if (warning) {
      delete state.representationWarning;
      record(career, `${player.name} temsil sözleşmesine devam etmek istiyor.`);
    }
    return;
  }
  if (!warning) {
    state.representationWarning = { until: now + 3 };
    record(career, `${player.name} temsil sözleşmesi için uyardı. İlişkiyi düzeltmek için 3 hafta var.`);
    return;
  }
  if (warning.until > now) return;
  const country = world.nats.find(item => item.id === playerNation(career, player))?.kisa;
  const proposal = relation < thresholds.release ? null
    : agencyProposal(career, player, state, 'own', country, now + career.systems.seed + player.id, rivalPersonnel(world, career));
  agencyMove(career, player, state, 'own', proposal?.id ?? -1, proposal?.fee ?? 0, proposal?.payment ?? 0, 'warning');
  record(career, proposal ? `${player.name}, ${rivalAgencies[proposal.id].name} ile anlaştı.`
    : `${player.name} temsil sözleşmesini feshetti ve ajanssız kaldı.`);
}

export function recruitForRivalAgencies(world, career, players, stats = {}) {
  if (turn(career) % 4 !== 0 || !players.length) return;
  const teams = rivalPersonnel(world, career);
  const countries = new Map(world.nats.map(nation => [nation.id, nation.kisa]));
  const counts = new Map();
  for (const player of players) {
    const agency = playerAgency(career, player);
    if (agency >= 0) counts.set(agency, (counts.get(agency) ?? 0) + 1);
  }
  const seed = career.systems.seed + turn(career) * 251;
  const shortlists = [[], []];
  for (let index = 0; index < Math.min(170, players.length); index++) {
    const player = players[(Math.floor(chance(seed) * players.length) + index) % players.length];
    const state = profile(career, player);
    if (state.signed || state.retired || turn(career) - (state.agencyChangedAt ?? -quietWeeks) < quietWeeks) continue;
    const from = playerAgency(career, player);
    const ability = state.ability ?? player.ca ?? 0;
    const priority = ability + Math.max(0, (player.pa ?? 0) - ability) * 0.25
      + (state.form ?? 70) * 0.12 + chance(seed + player.id) * 22;
    shortlists[Number(from >= 0)].push({ player, state, from, priority });
  }
  const hired = new Set();
  for (const [index, list] of shortlists.entries()) {
    let remaining = index ? 3 : 7;
    for (const { player, state, from } of list.sort((a, b) => b.priority - a.priority || a.player.id - b.player.id)) {
      const country = countries.get(playerNation(career, player));
      const bid = agencyProposal(career, player, state, from, country, seed + player.id, teams, counts, stats[player.id], hired);
      if (!bid) continue;
      if (from >= 0 && chance(seed + player.id * 3) < 0.62) continue;
      agencyMove(career, player, state, from, bid.id, bid.fee, bid.payment, from >= 0 ? 'poach' : 'sign');
      if (from >= 0) counts.set(from, (counts.get(from) ?? 1) - 1);
      counts.set(bid.id, (counts.get(bid.id) ?? 0) + 1);
      hired.add(bid.id);
      remaining--;
      if (!remaining) break;
    }
  }
}
