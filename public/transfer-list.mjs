import { careerRules } from './career-rules.mjs';
import { affinity, clubFor, effectiveTraits, profile, record, rosterIndex, turn } from './engine.mjs';
import { clubState, isChair } from './clubs.mjs';

function updateListing(career, player, state, listed, source) {
  state.listed = listed;
  state.listingSource = listed ? source : undefined;
  state.relistAfter = listed ? undefined : turn(career) + 5;
  career.players[player.id] = state;
  delete career.systems.negotiations[player.id];
  record(career, listed ? `${player.name} transfer listesine alındı.` : `${player.name} transfer listesinden çıkarıldı.`);
}

export function changeTransferListing(world, career, player, action, chairClub) {
  if (!player || !['list', 'unlist'].includes(action)) return 'Geçerli bir oyuncu ve işlem seç.';
  const state = profile(career, player);
  const club = clubFor(world, state.club);
  const listed = action === 'list';
  if (!club || state.retired || state.loan) return 'Oyuncu bu kulübün aktif kadrosunda olmalı.';
  if (career.systems.pending[player.id] || career.systems.loanMarket?.[player.id]?.agreement) {
    return 'Önce bekleyen anlaşmayı sonuçlandır.';
  }
  if (Boolean(state.listed) === listed) return listed ? 'Oyuncu zaten transfer listesinde.' : 'Oyuncu transfer listesinde değil.';
  if (chairClub) {
    if (club.id !== chairClub.id || !isChair(career, chairClub)) return 'Bu karar için oyuncunun kulüp başkanı olmalısın.';
    delete state.transferListRequest;
    updateListing(career, player, state, listed, 'chair');
    return '';
  }
  if (!state.signed || !careerRules.canDiscussTransfer(affinity(career, player))) return 'Temsil ettiğin oyuncunun Sana Bakışı 100’ü geçmeli.';
  if (state.transferListRequest?.club === club.id && state.transferListRequest.retryAt > turn(career)) {
    return 'Kulüp bu talebi yeniden değerlendirmeden önce bekle.';
  }
  const room = clubState(career, club);
  const roster = rosterIndex(world, career).get(club.id) ?? [];
  const roleDepth = roster.filter(item => item.poz === player.poz && item.id !== player.id);
  const important = roleDepth.filter(item => profile(career, item).ability >= state.ability).length
    < ([1, 4, 4, 2][player.poz] ?? 2) || room.captain === player.id;
  const relation = room.relation ?? 0;
  const isRestless = (state.withoutMinutes ?? 0) >= 3 || (state.clubAffinity ?? 0) < -3;
  const expiring = (state.contract ?? player.sez_bit ?? Infinity) <= career.year;
  const willing = !important && roleDepth.length > 0 || relation >= 5 || isRestless || expiring;
  const accepted = listed ? roster.length > 11 && willing
    : !isRestless || relation >= 4 || effectiveTraits(career, player).includes(26);
  state.transferListRequest = { club: club.id, accepted, action, retryAt: turn(career) + 4 };
  career.players[player.id] = state;
  if (accepted) updateListing(career, player, state, listed, 'request');
  else record(career, `${club.name}, ${player.name} için transfer listesi talebini reddetti.`);
  return '';
}
