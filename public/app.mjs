import { careerRules } from './career-rules.mjs';
import {
  datasets, contactCost, scoutCost, marketValue, clubFor, clubBudget, ageAt, newCareer,
  record, profile, affinity, contact, talkToPlayer, sign, offers, transfer, buyShares,
  leagueSeason, restoreCareer, careerPlayers, playerFor, divisionFor, repairClubDivisions, scheduleLeagueMode, setClubPresidency,
  transferWindow, transferMedicalHold, negotiatedOffer, counterOffer, rosterIndex,
} from './engine.mjs';
import { academyPlayer, chairAction, clubDonation, isChair, loanAffiliate, sellShares, shareQuote } from './clubs.mjs';
import {
  advanceCareer, changeNation, companyAction, decideEvent, electionAction, renewContract, scoutNation,
  delegateTransfer, sponsorDeal, sponsorOfficeAction, startProgram,
} from './agency.mjs';
import { passAgencyToHeir, upgradePersonalAsset } from './agency-succession.mjs';
import { changeTransferListing } from './transfer-list.mjs';
import { assignScout, employedScouts, scoutAction, scoutAssignmentTerms } from './scouting.mjs';
import { companyOffering, executeCompanyOffering } from './company-finance.mjs';
import { continentalRankings, continentalSlots } from './competition-finance.mjs';
import { competitionState } from './competitions.mjs';
import {
  agencyEventView, awardsView, clubManagement, cupsView, discoveryPanel, federationView, newsView, officeView, offeringSummary, playerManagement, scoutAssignmentSummary,
} from './management.mjs';
import { button, escapeHtml, money, option } from './format.mjs';
import { clubBadgeLink, clubCrest, clubLink, entityText, playerLink, selectedEntityLink } from './entity-links.mjs';
import { matchTimeline, readMatches, writeMatches } from './history.mjs';
import { archiveMatches, archiveView, coachesView, loanPanel } from './career-views.mjs';
import { appointManager } from './coaches.mjs';
import { nationalSelection } from './tournaments.mjs';
import { acceptLoan, counterLoan, listedForLoan, loanListing } from './loans.mjs';
import { liveDecision, prepareLiveMatch, tactics, tickLiveMatch } from './live-match.mjs';
import { leagueScore } from './match-effects.mjs';
import { nationalFormations } from './formats.mjs';
import { backUpLocalCareer, recoverCareer, writeLargeCareer } from './career-storage.mjs';
import { seedLeagueRosters } from './roster-seeding.mjs';
import { careerExtras, careerWorld, draftAction, editDatabase, placeTicket, storeAction, toggleFavorite } from './career-extras.mjs';
import { draftView, editorView, extrasMenu, oddsFields, paperView, predictionsView, vipView } from './extra-views.mjs';
import { onlineAction, onlineView, startOnlinePolling, stopOnlinePolling } from './online-match.mjs';
import { agenciesView, agencyBoard, agencyDetail, agencyRanking, renameAgency } from './agency-ranking.mjs';
import { staffAction } from './agency-personnel.mjs';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const dialog = $('#player-dialog');
const eventDialog = $('#event-dialog');
const saveKey = 'football-agent-career-v1';
const liveSaveKey = 'football-agent-live-match-v1';
const positions = ['Kaleci', 'Defans', 'Orta saha', 'Forvet'];
const pageSize = 24;
const searchKey = value => String(value ?? '').normalize('NFD')
  .replace(/\p{Diacritic}/gu, '').toLowerCase().replaceAll('ı', 'i');

let world;
let originalWorld;
let editorSubject = 'players';
let editorItem;
let editorQuery = '';
let predictionLeague = 1;
let agencyOrder = 'average';
let agencyQuery = '';
let selectedAgency;
let agencyRows = [];
let translations;
let career;
let activePlayer;
let activeClub;
let recommendedClub;
let dialogType;
const dialogTrail = [];
let filter = '';
let page = 0;
let visibleItems = 0;
let selectedLeague = 13;
let selectedFederation = 175;
let guideTranslations;
let archiveYear;
let archiveLeague = 13;
let archiveRows = [];
let archiveRequest = 0;
let cupYear;
let matchTimer;
let matchPlayback;
let managed;
let advancing = false;
let resolvingEvent = false;
let saveSequence = 0;
let savingLarge = Promise.resolve();

async function load() {
  const { saved, recovered } = await recoverCareer(saveKey,
    item => item?.version === 1 && Object.hasOwn(datasets, item.dataset));
  if (recovered) notify('Son sağlam kariyer kaydı açıldı.');
  if (saved) return restoreCareer(saved);
  return newCareer();
}

function save() {
  const serialized = JSON.stringify(career);
  const sequence = ++saveSequence;
  backUpLocalCareer(saveKey);
  try {
    if (serialized.length > 2000000) throw new RangeError('Large career');
    localStorage.setItem(saveKey, serialized);
    return Promise.resolve(true);
  } catch (error) {
    savingLarge = savingLarge.then(async () => {
      if (sequence !== saveSequence) return true;
      try {
        await writeLargeCareer(saveKey, serialized);
        if (sequence === saveSequence) localStorage.setItem(saveKey, JSON.stringify({ storage: 'indexedDB' }));
        return true;
      } catch {
        if (sequence === saveSequence) notify('Tarayıcı kariyer kaydını yazamadı.', true);
        return false;
      }
    });
    return savingLarge;
  }
}

function notify(message, error = false) {
  const box = $('#notice');
  box.textContent = message;
  box.classList.toggle('error', error);
}

function route() {
  const key = location.hash.slice(1);
  return ['home', 'scout', 'squad', 'clubs', 'leagues', 'office', 'federations', 'cups', 'news', 'help', 'loans', 'archive', 'awards', 'coaches', 'extras', 'favorites', 'editor', 'paper', 'draft', 'predictions', 'vip', 'online', 'agencies'].includes(key) ? key : 'home';
}

function renderStatus() {
  $('#status').innerHTML = `<span><small>Sezon</small><strong>${career.year} · Hafta ${career.week}</strong></span>
    <span><small>Ajans kasası</small><strong class="accent">${money(career.cash)}</strong></span>
    <span><small>Saygınlık</small><strong>${career.respect}</strong></span>`;
}

function render() {
  renderStatus();
  document.documentElement.dataset.palette = careerExtras(career).palette;
  const key = route();
  document.querySelectorAll('nav a').forEach(link => {
    if (link.hash === '#' + key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (key === 'home') return renderHome();
  if (key === 'help') return renderHelp();
  if (key === 'leagues') return renderLeagues();
  if (key === 'office') return void (view.innerHTML = officeView(world, career));
  if (key === 'agencies') {
    agencyRows = agencyRanking(world, career, agencyOrder);
    const selected = agencyRows.find(row => row.id === selectedAgency);
    view.innerHTML = selected ? agencyDetail(world, selected, career) : agenciesView(agencyRows, agencyOrder, agencyQuery);
    return;
  }
  if (key === 'federations') return void (view.innerHTML = federationView(world, career, selectedFederation));
  if (key === 'cups') return void (view.innerHTML = cupsView(career, cupYear ?? career.year, world));
  if (key === 'awards') return void (view.innerHTML = awardsView(career));
  if (key === 'archive') return void renderArchive();
  if (key === 'coaches') return void (view.innerHTML = coachesView(world, career, translations));
  if (key === 'news') return void (view.innerHTML = newsView(world, career, translations));
  if (key === 'extras') return void (view.innerHTML = extrasMenu());
  if (key === 'editor') return void (view.innerHTML = editorView(world, career, editorSubject, editorItem, editorQuery));
  if (key === 'paper') return void (view.innerHTML = paperView(world, career));
  if (key === 'draft') return void (view.innerHTML = draftView(world, career));
  if (key === 'predictions') {
    if (!career.systems.activeLeagues.includes(predictionLeague)) predictionLeague = career.systems.activeLeagues[0];
    return void (view.innerHTML = predictionsView(world, career, predictionLeague));
  }
  if (key === 'vip') return void (view.innerHTML = vipView(career));
  if (key === 'online') {
    const offline = Boolean(globalThis.footballAgentOffline);
    view.innerHTML = onlineView(world, offline);
    if (!offline) startOnlinePolling(render);
    return;
  }
  const headings = { scout: 'Oyuncu keşfi', squad: 'Portföyüm', clubs: 'Kulüpler', loans: 'Kiralık listesi', favorites: 'Favoriler' };
  const labels = { scout: 'Oyuncu, kulüp veya ülke ara', squad: 'Portföyde ara', clubs: 'Kulüp veya lig ara', loans: 'Kiralık oyuncu ara', favorites: 'Favorilerde ara' };
  view.innerHTML = `<h1>${headings[key]}</h1>
    ${key === 'scout' ? discoveryPanel(world, career) : ''}
    <div class="toolbar"><input id="filter" type="search" aria-label="${labels[key]}"
      placeholder="${labels[key]}" value="${escapeHtml(filter)}"></div>
    ${key === 'loans' ? '<p>Portföyündeki sözleşmeli oyuncuyu açıp kulübünden kiralık listeye alınmasını isteyebilirsin.</p>' : ''}<div id="results"></div>`;
  renderResults();
}

function renderHome() {
  const signed = Object.values(career.players).filter(player => player.signed).length;
  view.innerHTML = `<section class="hero">
    <div><p class="eyebrow">AJANS MERKEZİ</p><h1>Transfer masasının<br>başına geç.</h1>
    <p>Oyuncu keşfet, temsil sözleşmesi imzala ve kariyerlerini yönlendir.</p>
    <a class="primary" href="#scout">Oyuncu keşfine çık →</a></div>
    </section>
    <div class="dashboard">
      <section class="panel"><h2>Ajansın</h2>
      <dl><div><dt>Portföydeki oyuncular</dt><dd>${signed}</dd></div>
      <div><dt>Gözlemci ağı</dt><dd>Seviye ${career.scout}</dd></div></dl>
      <button data-action="scout-up">Gözlemci ağını geliştir · ${money(scoutCost(career.scout))}</button></section>
      <section class="panel"><h2>Kariyer günlüğü</h2>
      <ul class="log">${career.logs.slice(0, 7).map(entry => `<li>${entityText(world, career, entry)}</li>`).join('')}</ul></section>
    </div>`;
}

function renderHelp() {
  const keys = ['page1', 'page3', 'page3b', 'page4', 'page5', 'page6', 'page7', 'page8', 'page9', 'page10', 'tut4', 'pa_finans', 'pa_transfer', 'pa_tesis', 'pa_federasyon'];
  view.innerHTML = `<h1>Oyun rehberi</h1><section class="panel">
    <ul class="log">${keys.map(key => `<li>${escapeHtml((guideTranslations ?? translations)[key] || translations[key])}</li>`).join('')}</ul></section>`;
}

function renderLeagues() {
  const leagueIds = new Set(world.clubs.map(club => club.lig));
  const leagues = world.ligs.filter(league => leagueIds.has(league.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const season = leagueSeason(world, selectedLeague, career.year, career.week, career, true);
  const division = leagues.find(item => item.id === selectedLeague);
  const continental = division?.tip === 1 && division.seviye === 1 ? continentalRankings(career, division.kita) : [];
  const quotas = division?.tip === 1 && division.seviye === 1 ? continentalSlots(career, division, continental) : null;
  const simulations = career.systems.activeLeagues;
  const rank = new Set(season.standings.map(row => row.club.id));
  const recent = competitionState(career).lineups[selectedLeague] ?? [];
  const ledger = competitionState(career).leagueStats?.[selectedLeague];
  const scorers = careerPlayers(world, career).filter(player => ledger ? ledger[player.id] : rank.has(profile(career, player).club))
    .map(player => ({ player, stats: ledger ? ledger[player.id] : competitionState(career).stats[player.id] }))
    .filter(row => row.stats?.goals).sort((a, b) => b.stats.goals - a.stats.goals).slice(0, 5);

  view.innerHTML = `<h1>Ligler</h1><div class="toolbar">
    <select id="league-picker" aria-label="Lig seç">
    ${leagues.map(league => `<option value="${league.id}" ${league.id === selectedLeague ? 'selected' : ''}>
      ${escapeHtml(league.name)} · ${escapeHtml(league.ulke)}</option>`).join('')}</select>
    ${button('active-league', Object.hasOwn(career.systems.leagueModesNext ?? {}, selectedLeague) ? 'Sezon başı değişikliğini iptal et'
      : simulations.includes(selectedLeague) ? 'Gelecek sezon hafif simülasyona geç' : 'Gelecek sezon ayrıntılı simülasyona geç', { id: selectedLeague })}</div>
    <p class="count">${simulations.includes(selectedLeague) ? 'Ayrıntılı simülasyon' : 'Hafif simülasyon'}</p>
    <p class="count">${escapeHtml(season.format.name)}
    ${season.format.closed ? ' · Kapalı lig' : ` · ${season.format.direct} doğrudan kontenjan${season.format.playoff || season.format.crossPlayoff ? ' ve play-off' : ''}`}</p>
    ${quotas ? `<details class="management-details"><summary>Kıta sıralaması ve kontenjanlar</summary>
      <p>Bu lig · Üst kupa ${quotas[0]} · İkinci kupa ${quotas[1]} · Üçüncü kupa ${quotas[2]}</p>
      ${continental.length ? `<ol class="log">${continental.map(row =>
        `<li>${escapeHtml(world.nats.find(nation => nation.kisa === row.country)?.name ?? row.country)} · ${row.points.toLocaleString('tr-TR')} puan</li>`).join('')}</ol>`
        : '<p>İlk kıta puanları sezon kapanışında oluşur.</p>'}</details>` : ''}
    <div class="dashboard"><section class="panel standings"><h2>Puan durumu</h2>
    <table><thead><tr><th scope="col">Kulüp</th><th scope="col">O</th>
    <th scope="col">AV</th><th scope="col">P</th></tr></thead><tbody>
    ${season.standings.map(({ club, played, scored, conceded, points }) =>
      `<tr><th scope="row">${clubBadgeLink(club)}</th><td>${played}</td>
      <td>${scored - conceded}</td><td>${points}</td></tr>`).join('')}</tbody></table></section>
    <section class="panel"><h2>Maç sonuçları</h2>
    ${season.round ? `<p class="count">${season.round}. hafta</p>` : '<p>İlk maçlar için haftayı ilerlet.</p>'}
    <ul class="log">${season.matches.map(match => `<li>${clubBadgeLink(match.home)}
    <strong>${leagueScore(match)}</strong> ${clubBadgeLink(match.away)}
    ${match.winnerId ? ` · ${clubLink(clubFor(world, match.winnerId))} kazandı` : ''}
    ${recent.some(item => item.home === match.home.id && item.week === match.week)
      ? button('match', 'Maç detayı', { id: match.home.id }) : ''}</li>`).join('')}</ul></section>
    <section class="panel"><h2>Sonraki fikstür</h2><ul class="log">
    ${season.fixtures.map(match => `<li>${clubBadgeLink(match.home)} – ${clubBadgeLink(match.away)}
    ${simulations.includes(selectedLeague) ? button('live-match', isChair(career, match.home) || isChair(career, match.away) ? 'Maçı yönet' : 'Canlı izle', { id: match.home.id }) : ''}</li>`).join('') || '<li>Sezon fikstürü tamamlandı.</li>'}</ul></section>
    <section class="panel"><h2>Gol sıralaması</h2><ul class="log">
    ${scorers.map(row => `<li>${playerLink(row.player)} · ${row.stats.goals} gol
      ${row.stats.clubs ? `<small>${Object.entries(row.stats.clubs).filter(([, stats]) => stats.goals)
        .map(([id, stats]) => `${clubLink(clubFor(world, Number(id)))} · ${stats.goals}`).join(' / ')}</small>` : ''}</li>`).join('') || '<li>Henüz oyuncu istatistiği yok.</li>'}</ul></section></div>`;
}

function renderResults() {
  const key = route();
  const term = searchKey(filter.trim());
  const leagues = new Map(world.ligs.map(league => [league.id, league.name]));
  const results = key === 'clubs'
    ? world.clubs.filter(club => club.id > 0 && searchKey(`${club.name} ${leagues.get(divisionFor(career, club)) ?? ''}`).includes(term))
    : careerPlayers(world, career).filter(player => {
      if (key === 'squad' && !career.players[player.id]?.signed) return false;
      if (key === 'favorites' && !careerExtras(career).favorites.includes(player.id)) return false;
      if (key === 'loans' && !listedForLoan(career, player) && !career.players[player.id]?.loan) return false;
      const club = clubFor(world, profile(career, player).club);
      return searchKey(`${player.name} ${club?.name ?? player.nclub} ${player.nnat}`).includes(term);
    });
  visibleItems = results.length;
  const items = results.slice(page * pageSize, (page + 1) * pageSize);
  const articles = items.map(item => key === 'clubs' ? clubCard(item, leagues) : playerRow(item));
  const pagination = results.length > pageSize ? `<div class="pagination">
    <button data-action="previous" ${page === 0 ? 'disabled' : ''}>← Önceki</button>
    <span>${page + 1} / ${Math.ceil(results.length / pageSize)}</span>
    <button data-action="more" ${(page + 1) * pageSize >= results.length ? 'disabled' : ''}>Sonraki →</button></div>` : '';
  $('#results').innerHTML = `<p class="count">${results.length.toLocaleString('tr-TR')} kayıt</p>
    ${items.length ? `<div class="${key === 'clubs' ? 'club-grid' : 'rows'}">${articles.join('')}</div>` :
      '<p class="panel">Bu aramaya uygun kayıt bulunamadı.</p>'}${pagination}`;
}

function playerRow(player) {
  const state = profile(career, player);
  const club = clubFor(world, state.club);
  return `<article class="row">${clubCrest(club, player.name)}
    <div><strong>${playerLink(player)}</strong><small>${clubLink(club, club?.name ?? player.nclub)} ·
    ${escapeHtml(positions[player.poz] ?? 'Oyuncu')} · ${escapeHtml(ageAt(career, player))} yaş</small></div>
    <div class="rating"><strong>${escapeHtml(state.ability)}</strong><small>Genel</small></div>
    <button data-action="player" data-id="${player.id}">${state.signed ? 'Yönet' : 'Profil'}</button></article>`;
}

function clubCard(club, leagues) {
  const shares = career.holdings[club.id] ?? 0;
  const chairman = isChair(career, club);
  return `<article class="panel club"><div class="club-title">${clubCrest(club)}
    <div><h2>${clubLink(club)}</h2><small>${escapeHtml(leagues.get(divisionFor(career, club)) ?? 'Bağımsız')}</small></div></div>
    <p>Hisse %${shares / 100}${chairman ? ' · Kulüp başkanı' : ''}</p>
    ${button('club', 'Kulüp yönetimi', { id: club.id })}</article>`;
}

function openPlayer(player, message = '') {
  activePlayer = player;
  dialogType = 'player';
  const state = profile(career, player);
  const score = affinity(career, player);
  const club = clubFor(world, state.club);
  const pending = career.systems.pending[player.id];
  const candidates = !pending && !state.loan && state.signed && careerRules.canDiscussTransfer(score)
    ? (recommendedClub ? [negotiatedOffer(world, career, player, recommendedClub)].filter(Boolean)
      : offers(world, career, player).map(offer => negotiatedOffer(world, career, player, offer.club.id, offer))) : [];

  dialog.innerHTML = `<form method="dialog"><button class="close" aria-label="Kapat">×</button></form>
    <div class="club-title">${clubCrest(club, player.name)}<div>
    <h2 id="player-title">${escapeHtml(player.name)}</h2>
    <small>${clubLink(club, club?.name ?? player.nclub)} · ${escapeHtml(player.nnat)} · ${escapeHtml(ageAt(career, player))} yaş</small></div></div>
    <dl><div><dt>Genel</dt><dd>${escapeHtml(state.ability)}</dd></div>
    <div><dt>Piyasa değeri</dt><dd>${money(marketValue(career, player))}</dd></div>
    ${(competitionState(career).lightMinutes?.[player.id] ?? 0) > 0
      ? `<div><dt>Hafif lig süresi</dt><dd>${competitionState(career).lightMinutes[player.id]} dk</dd></div>` : ''}
    <div><dt>Sana Bakışı</dt><dd>${score}</dd></div></dl>
    ${state.registrationPending != null ? '<p>Kadro kaydı bekliyor. Kontenjan açılınca kulüp kadrosuna katılacak.</p>' : ''}
    <p class="dialog-status" role="status">${escapeHtml(message)}</p>
    <div class="actions">
      <button data-action="contact">İlişkiyi güçlendir · ${money(contactCost)}</button>
      ${button('favorite', careerExtras(career).favorites.includes(player.id) ? 'Favoriden çıkar' : 'Favoriye ekle')}
      ${state.retired ? '' : button('talk-player', state.introduced ? 'Oyuncuyla tekrar konuş' : 'Oyuncuyla konuş')}
      ${state.signed || state.retired ? '' : '<button class="primary" data-action="sign">Temsil sözleşmesi yap</button>'}
    </div>
    ${playerManagement(world, career, player, translations)}
    ${loanPanel(world, career, player)}
    ${state.signed && !pending && !state.loan ? `<h3>Transfer teklifleri</h3><p>${transferWindow(career.week) ? 'Transfer kayıt dönemi açık.' : 'Anlaşmalar sonraki kayıt dönemine kalır.'}</p>${candidates.length
      ? candidates.map(offer => `<div class="offer"><div><strong>${clubLink(offer.club)}</strong>
      <small>${money(offer.fee)} bonservis · ${money(offer.salary)}/yıl · ${money(offer.commission)} komisyon</small>
      ${offer.squadRole ? `<small>Tahmini rol · ${escapeHtml(offer.squadRole)}</small>` : ''}
      <div class="actions">
      ${offer.fee ? button('counter', 'Bonservisi artır', { id: offer.club.id, kind: 'fee', disabled: offer.countered }) : ''}
      ${button('counter', 'Maaşı artır', { id: offer.club.id, kind: 'salary', disabled: offer.countered })}
      </div></div>
      <button data-action="transfer" data-id="${offer.club.id}">Kabul et</button></div>`).join('')
      : `<p>${transferMedicalHold(career, player) ? 'Kulüpler yeni teklif için sakatlığın ilerleyişini bekliyor.'
        : !careerRules.canDiscussTransfer(score) ? 'Transfer görüşmesi için Sana Bakışı 100’ü geçmeli.' : 'Şu anda uygun teklif yok.'}</p>`}` : ''}`;
  if (!dialog.open) dialog.showModal();
}

function openClub(club, message = '') {
  activeClub = club;
  dialogType = 'club';
  dialog.innerHTML = `<form method="dialog"><button class="close" aria-label="Kapat">×</button></form>
    <div class="club-title">${clubCrest(club)}<h2 id="player-title">${escapeHtml(club.name)}</h2></div>
    <p class="dialog-status" role="status">${escapeHtml(message)}</p>${clubManagement(world, career, club, translations)}`;
  if (!dialog.open) dialog.showModal();
}

function stopPlayback() {
  clearInterval(matchTimer);
  matchTimer = undefined;
}

function followEntity(kind, entity, trigger) {
  if (!entity || (dialog.open && dialogType === kind && (kind === 'player' ? activePlayer : activeClub)?.id === entity.id)) return;
  if (dialog.open) {
    const running = Boolean(matchTimer);
    if (dialogType === 'managed') pauseManaged();
    else stopPlayback();
    dialogTrail.push({ nodes: [...dialog.childNodes], scroll: dialog.scrollTop, trigger, running,
      dialogType, activePlayer, activeClub, recommendedClub });
  }
  if (kind === 'player') {
    recommendedClub = undefined;
    openPlayer(entity);
  } else openClub(entity);
  dialog.scrollTop = 0;
  dialog.querySelector('.close')?.focus({ preventScroll: true });
}

function drawScore(markup) {
  const score = $('#live-score');
  if (score.dataset.markup === markup) return;
  score.dataset.markup = markup;
  score.innerHTML = markup;
}

function matchEventLink(event, home, away) {
  const team = event.side === 'home' ? home : event.side === 'away' ? away : null;
  if (event.id && event.player) return playerLink({ id: event.id, name: event.player });
  if (event.playerIds) return event.playerIds.map(id => playerLink(playerFor(world, career, id))).join(' → ');
  if (!event.player || event.player === team?.name) return clubLink(team);
  return entityText(world, career, event.player);
}

function updatePlayback() {
  if (!matchPlayback) return;
  const { minute, end, events, home, away, winner } = matchPlayback;
  const visible = events.filter(event => event.minute <= minute);
  const score = side => visible.filter(event => event.side === side && event.type === 'Gol').length;
  $('#live-clock').innerHTML = minute < end ? `${minute}′` : winner
    ? `${end}. dakikada durduruldu · ${clubLink(winner)} hükmen kazandı` : 'Maç bitti';
  drawScore(`${clubBadgeLink(home)} ${score('home')}–${score('away')} ${clubBadgeLink(away)}`);
  const feed = $('#live-events');
  if (feed.dataset.count !== String(visible.length)) {
    feed.dataset.count = visible.length;
    feed.innerHTML = visible.reverse().map(event => {
    const label = matchEventLink(event, home, away);
    return `<li>${event.minute}′ · <strong>${escapeHtml(event.type)}</strong>${label ? ` · ${label}` : ''}</li>`;
    }).join('');
  }
  if (minute >= end) {
    stopPlayback();
    $('#live-pause').disabled = true;
    $('#match-lineups').hidden = false;
  }
}

function startPlayback() {
  stopPlayback();
  if (!matchPlayback || matchPlayback.minute >= matchPlayback.end) return;
  $('#live-pause').textContent = 'Duraklat';
  matchTimer = setInterval(() => {
    matchPlayback.minute++;
    updatePlayback();
  }, 105);
}

function openMatch(match, live = false) {
  stopPlayback();
  dialogType = 'match';
  const home = clubFor(world, match.home);
  const away = clubFor(world, match.away);
  if (match.unplayed && !match.stoppedAt) {
    matchPlayback = null;
    const winner = clubFor(world, match.winnerId);
    dialog.innerHTML = `<form method="dialog"><button class="close" aria-label="Kapat">×</button></form>
      <h2 id="player-title">${clubLink(home)} · ${clubLink(away)}</h2>
      <p role="status">${winner ? `${clubLink(winner)} hükmen kazandı.` : 'Maç oynanmadı.'}</p>
      <p>${winner ? 'Rakip takım' : 'İki takım da'} sahaya en az yedi oyuncu çıkaramadı.</p>`;
    if (!dialog.open) dialog.showModal();
    return;
  }
  const lines = rows => rows.map(row => `<li><strong>${playerLink(row)}</strong>
    <small>${row.minutes == null ? '' : `${row.minutes} dk · `}
    ${row.positions ? `${[...new Set(row.positions.filter(([, from, to]) => to > from).map(([pos]) => positions[pos]))].filter(Boolean).join(' / ')} · ` : ''}
    Puan ${row.rating} · Gol ${row.goals} · Asist ${row.assists} · Sarı ${row.yellow} · Kırmızı ${row.red}</small></li>`).join('');
  const end = match.stoppedAt ?? 90;
  matchPlayback = { events: matchTimeline(match), minute: live ? 0 : end, end, home, away,
    winner: clubFor(world, match.winnerId) };
  dialog.innerHTML = `<form method="dialog"><button class="close" aria-label="Kapat">×</button></form>
    <div class="club-title"><h2 id="player-title">Maç yayını</h2></div>
    <p id="live-score" class="live-score"></p><p id="live-clock" class="accent"></p>
    <div class="actions">
      <button id="live-pause" data-action="pause-live">Duraklat</button>
      ${button('replay-match', 'Baştan izle')}${button('finish-match', 'Maç sonucunu göster')}
    </div>
    <ul class="log live-feed" id="live-events"></ul>
    ${match.matchStats ? `<details class="management-details"><summary>Takım istatistikleri</summary>${liveStats(match.matchStats.home, match.matchStats.away)}</details>` : ''}
    <div id="match-lineups" class="dashboard"${live ? ' hidden' : ''}><section><h3>${clubLink(home)} · ${match.formations[0]}</h3><ul class="log">${lines(match.homePlayers)}</ul></section>
    <section><h3>${clubLink(away)} · ${match.formations[1]}</h3><ul class="log">${lines(match.awayPlayers)}</ul></section></div>`;
  if (!dialog.open) dialog.showModal();
  updatePlayback();
  if (live) startPlayback();
}

function liveStats(home, away) {
  const values = {
    shots: 'Şut', onTarget: 'İsabetli şut', xg: 'Gol beklentisi', saves: 'Kurtarış',
    corners: 'Korner', passes: 'Pas', passesCompleted: 'İsabetli pas', offsides: 'Ofsayt',
  };
  return `<table class="game-table"><thead><tr><th>Ev</th><th>İstatistik</th><th>Dep.</th></tr></thead><tbody>
    ${Object.entries(values).map(([key, label]) => {
      const shown = team => key === 'xg' ? team[key].toFixed(2) : team[key];
      return `<tr><td>${shown(home)}</td><th scope="row">${label}</th><td>${shown(away)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function managedTeam() {
  return managed[managed.side + 'Team'];
}

function managedLineup() {
  const team = managedTeam();
  $('#managed-out').innerHTML = team.starters.map(player => option(player.id, player.name)).join('');
  $('#managed-in').innerHTML = team.bench.map(player => option(player.id, player.name)).join('');
  $('#managed-changes').textContent = `${5 - team.changes} oyuncu değişikliği kaldı`;
  $('#managed-change').disabled = team.changes >= 5 || !team.bench.length || !team.starters.length;
}

function managedFrame() {
  if (!managed || !dialog.open || dialogType !== 'managed') return;
  drawScore(`${clubBadgeLink(clubFor(world, managed.home))} ${managed.homeTeam.goals}–${managed.awayTeam.goals} ${clubBadgeLink(clubFor(world, managed.away))}`);
  $('#live-clock').textContent = `${managed.minute}′`;
  const feed = $('#live-events');
  if (feed.dataset.count !== String(managed.events.length)) {
    feed.dataset.count = managed.events.length;
    feed.innerHTML = managed.events.slice(-10).reverse().map(event => `<li>${event.minute}′ ·
      <strong>${escapeHtml(event.type)}</strong>${event.player ? ` · ${matchEventLink(event, managed.homeTeam, managed.awayTeam)}` : ''}</li>`).join('');
  }
  $('#managed-stats').innerHTML = liveStats(managed.homeTeam.stats, managed.awayTeam.stats);
}

function saveManaged() {
  try {
    localStorage.setItem(liveSaveKey, JSON.stringify({ seed: career.systems.seed, session: managed }));
  } catch {
    $('#managed-message').textContent = 'Tarayıcı maç ilerlemesini kaydedemedi.';
  }
}

function resumeManaged() {
  let checkpoint;
  try {
    checkpoint = JSON.parse(localStorage.getItem(liveSaveKey));
  } catch {
    return;
  }
  const session = checkpoint?.session;
  if (!session || checkpoint.seed !== career.systems.seed || session.year !== career.year
      || session.week !== career.week || !career.systems.activeLeagues.includes(session.league)
      || !session.homeTeam || !session.awayTeam || !Array.isArray(session.events)
      || !['home', 'away'].includes(session.side)) return;
  selectedLeague = session.league;
  openManaged(session, true);
}

function pauseManaged() {
  stopPlayback();
  $('#managed-pause').textContent = 'Devam et';
  saveManaged();
}

function finishManaged() {
  if (!managed) return;
  stopPlayback();
  const match = tickLiveMatch(managed, 90);
  managed = undefined;
  void playWeek(match.home, match);
}

function playManaged() {
  stopPlayback();
  $('#managed-pause').textContent = 'Duraklat';
  matchTimer = setInterval(() => {
    const team = managedTeam();
    const previousCount = team.starters.length;
    const previousChanges = team.changes;
    tickLiveMatch(managed);
    if (team.starters.length !== previousCount || team.changes !== previousChanges) managedLineup();
    managedFrame();
    saveManaged();
    if (managed.minute >= 90 || managed.stoppage) finishManaged();
  }, 250);
}

function openManaged(session, resumed = false) {
  stopPlayback();
  managed = session;
  dialogType = 'managed';
  const team = managedTeam();
  dialog.innerHTML = `<form method="dialog"><button class="close" aria-label="Kapat ve maçı tamamla">×</button></form>
    <div class="club-title"><h2 id="player-title">Maç yönetimi</h2></div>
    <p id="live-score" class="live-score"></p><p id="live-clock" class="accent"></p>
    <p>${clubLink(team)} kulübünü yönetiyorsun.</p>
    <div class="actions"><button id="managed-pause" data-action="managed-pause">Duraklat</button>
    ${button('managed-finish', 'Maçı tamamla')}</div>
    <div class="management-grid">
    <label>Diziliş<select id="managed-formation">${Object.keys(nationalFormations).map(value => option(value, value, team.formation === value)).join('')}</select></label>
    ${button('managed-decision', 'Dizilişi uygula', { kind: 'formation' })}
    <label>Taktik<select id="managed-tactic">${Object.entries(tactics).map(([key, [label]]) => option(key, label, key === team.tactic)).join('')}</select></label>
    ${button('managed-decision', 'Taktiği uygula', { kind: 'tactic' })}
    <div><label>Çıkacak oyuncu<select id="managed-out"></select></label>
      ${selectedEntityLink('player', 'managed-out', 'Çıkacak oyuncunun profili')}</div>
    <div><label>Girecek oyuncu<select id="managed-in"></select></label>
      ${selectedEntityLink('player', 'managed-in', 'Girecek oyuncunun profili')}</div>
    <button id="managed-change" data-action="managed-decision" data-kind="substitution">Oyuncu değiştir</button>
    <p id="managed-changes"></p></div>
    <p id="managed-message" class="dialog-status" role="status"></p><ul class="log live-feed" id="live-events"></ul>
    <div id="managed-stats"></div>`;
  if (!dialog.open) dialog.showModal();
  managedLineup();
  managedFrame();
  if (resumed) pauseManaged();
  else {
    saveManaged();
    playManaged();
  }
}

async function renderArchive() {
  const request = ++archiveRequest;
  const year = archiveYear ?? career.year;
  view.innerHTML = archiveView(world, career, year, archiveLeague);
  const target = $('#archive-results');
  let matches = [];
  let archiveUnavailable = false;
  try {
    matches = await readMatches(career, year, archiveLeague);
  } catch (error) {
    archiveUnavailable = true;
  }
  if (request !== archiveRequest || route() !== 'archive') return;
  const current = year === career.year ? competitionState(career).lineups[archiveLeague] ?? [] : [];
  const saved = year === career.year ? career.systems.results[archiveLeague]
    : competitionState(career).leagueHistory?.find(item => item.year === year)?.lightResults?.[archiveLeague];
  const light = Object.entries(saved ?? {}).flatMap(([week, matches]) => Object.entries(matches).flatMap(([home, row]) =>
    row[4] ? [{ home: Number(home), away: row[4], week: Number(week), homeGoals: row[0], awayGoals: row[1], light: true }] : []));
  const all = new Map([...light, ...matches, ...current].map(match => [`${match.week}:${match.home}`, match]));
  archiveRows = [...all.values()];
  target.innerHTML = archiveUnavailable && !archiveRows.length ? 'Tarayıcı maç arşivini açamadı.' : archiveMatches(world, archiveRows);
}

function openEventPrompt() {
  if (dialog.open || managed || eventDialog.open) return;
  const event = career.systems.events.find(item => item.id === career.systems.eventPrompt && !item.decided);
  if (!event) return;
  eventDialog.innerHTML = `<h2 id="event-title">Rastgele olay</h2>
    ${agencyEventView(world, career, translations, event)}
    <p id="event-error" class="dialog-status" role="status"></p>
    <button data-action="event-later" autofocus>Sonra karar ver</button>`;
  eventDialog.showModal();
}

async function handleEventDecision(action, id) {
  if (resolvingEvent || advancing) return;
  if (action === 'event-later') delete career.systems.eventPrompt;
  else {
    const error = decideEvent(world, career, id, action === 'event-yes');
    if (error) {
      if (eventDialog.open) $('#event-error').textContent = error;
      else notify(error, true);
      return;
    }
  }
  resolvingEvent = true;
  try {
    const saved = await save();
    if (eventDialog.open) eventDialog.close();
    notify(saved ? (action === 'event-later' ? 'Olayı Haberler’den yanıtlayabilirsin.' : 'Kararın kaydedildi.')
      : 'Tarayıcı olay kararını kaydedemedi.', !saved);
    render();
  } finally {
    resolvingEvent = false;
  }
}

async function playWeek(liveHome, completedMatch) {
  if (advancing || managed || resolvingEvent) return;
  advancing = true;
  $('#advance').disabled = true;
  try {
    const next = structuredClone(career);
    const income = advanceCareer(world, next, completedMatch);
    career = next;
    const saved = await save();
    let failure = false;
    try {
      await writeMatches(career, income.archive);
    } catch (error) {
      failure = true;
    }
    const match = liveHome ? income.archive.matches[completedMatch?.league ?? selectedLeague]?.find(item => item.home === liveHome) : null;
    notify(!saved ? 'Hafta tamamlandı. Tarayıcı kariyer kaydını yazamadı.'
      : failure ? 'Hafta tamamlandı. Tarayıcı ayrıntılı maç arşivini kaydedemedi.'
      : `Hafta tamamlandı. Temsil geliri ${money(income.salaryIncome)} · Net ${money(income.net)}.`
        + (income.discoveries ? ` Haberler’de ${income.discoveries} yeni futbolcu önerisi var.` : ''), failure || !saved);
    render();
    if (match) openMatch(match, !completedMatch);
    else openEventPrompt();
  } catch (error) {
    console.error(error);
    notify('Hafta ilerletilemedi. Son kaydı yeniden yükleyebilirsin.', true);
  } finally {
    $('#advance').disabled = false;
    advancing = false;
  }
}

function valueOf(id) { return document.getElementById(id)?.value; }

async function act(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || !world) return;
  const id = Number(button.dataset.id);
  const kind = button.dataset.kind;
  if (managed && dialogType !== 'managed' && !['player', 'club', 'selected-entity'].includes(button.dataset.action)) {
    const status = dialog.querySelector('.dialog-status');
    if (status) status.textContent = 'Bu işlemi maç tamamlandıktan sonra yapabilirsin.';
    return;
  }
  if (button.dataset.action.startsWith('online-')) {
    stopOnlinePolling();
    void onlineAction(button.dataset.action, { code: valueOf('online-code'), club: valueOf('online-club'),
      username: valueOf('online-name'), similar: $('#online-similar')?.checked, kind }, render);
    return;
  }
  let error = '';
  let refreshDialog = false;
  switch (button.dataset.action) {
    case 'selected-entity': {
      const selected = Number(valueOf(button.dataset.select));
      if (selected <= 0 || !Number.isSafeInteger(selected)) return;
      followEntity(kind, kind === 'club' ? clubFor(world, selected) : playerFor(world, career, selected), button);
      return;
    }
    case 'agency-open':
      selectedAgency = id;
      render();
      view.querySelector('h1')?.scrollIntoView({ block: 'nearest' });
      return;
    case 'agency-list':
      selectedAgency = undefined;
      render();
      return;
    case 'agency-mine': {
      agencyQuery = '';
      render();
      const own = $('#own-agency-row');
      own?.scrollIntoView({ block: 'center' });
      own?.querySelector('button')?.focus({ preventScroll: true });
      return;
    }
    case 'agency-rename':
      error = renameAgency(career, valueOf('agency-name-input') ?? '');
      break;
    case 'favorite':
      toggleFavorite(career, activePlayer.id);
      refreshDialog = true;
      break;
    case 'editor-search':
      editorQuery = valueOf('editor-query');
      editorItem = undefined;
      render();
      $('#editor-query')?.focus();
      return;
    case 'editor-apply': {
      const field = key => Number(valueOf('edit-' + key));
      error = editDatabase(originalWorld, career, editorSubject, id, {
        name: valueOf('edit-name'), ca: field('ca'), pa: field('pa'), rep: field('rep'),
        direct: field('direct'), playoff: field('playoff'), cham: field('cham'), uefa: field('uefa'), conf: field('conf'),
      });
      if (!error) {
        world = careerWorld(originalWorld, career);
        editorItem = id;
      }
      break;
    }
    case 'store-theme':
      error = storeAction(career, kind);
      break;
    case 'draft-start':
    case 'draft-pick':
    case 'draft-auto':
    case 'draft-complete':
      error = draftAction(world, career, button.dataset.action.slice(6), Number(valueOf('draft-player')));
      break;
    case 'prediction-submit':
      error = placeTicket(world, career, predictionLeague, Number(valueOf('prediction-match')),
        valueOf('prediction-pick'), Number(valueOf('prediction-stake')));
      break;
    case 'player': {
      const player = playerFor(world, career, id);
      followEntity('player', player, button);
      return;
    }
    case 'previous':
      if (page > 0) page -= 1;
      renderResults();
      return;
    case 'more':
      if ((page + 1) * pageSize < visibleItems) page += 1;
      renderResults();
      return;
    case 'talk-player':
      error = talkToPlayer(career, activePlayer);
      refreshDialog = true;
      break;
    case 'contact':
      error = contact(career, activePlayer);
      refreshDialog = true;
      break;
    case 'sign':
      error = sign(career, activePlayer);
      refreshDialog = true;
      break;
    case 'transfer':
      error = transfer(world, career, activePlayer, id);
      refreshDialog = true;
      break;
    case 'club':
      followEntity('club', clubFor(world, id), button);
      return;
    case 'nation':
      if (!world.nats.some(nation => nation.id === id)) return;
      selectedFederation = id;
      if (route() === 'federations') render();
      else location.hash = 'federations';
      return;
    case 'match': {
      const match = competitionState(career).lineups[selectedLeague]?.find(item => item.home === id);
      if (match) openMatch(match);
      return;
    }
    case 'archive-match': {
      const match = archiveRows.find(item => item.home === id && item.week === Number(kind));
      if (match) openMatch(match);
      return;
    }
    case 'live-match': {
      if (advancing || managed) return;
      const session = prepareLiveMatch(world, career, selectedLeague, id);
      if (!session) {
        void playWeek(id);
        return;
      }
      advancing = true;
      $('#advance').disabled = true;
      try {
        if (await save()) openManaged(session);
      } finally {
        advancing = false;
        $('#advance').disabled = false;
      }
      return;
    }
    case 'managed-decision': {
      if (!managed) return;
      const isSub = kind === 'substitution';
      const value = isSub ? Number(valueOf('managed-out')) : valueOf('managed-' + kind);
      const failure = liveDecision(managed, kind, value, Number(valueOf('managed-in')));
      $('#managed-message').textContent = failure || 'Karar uygulandı.';
      if (isSub && !failure) managedLineup();
      managedFrame();
      if (!failure) saveManaged();
      return;
    }
    case 'managed-pause':
      if (!managed) return;
      if (matchTimer) pauseManaged();
      else playManaged();
      return;
    case 'managed-finish':
      finishManaged();
      return;
    case 'pause-live':
      if (matchTimer) {
        stopPlayback();
        button.textContent = 'Devam et';
      } else startPlayback();
      return;
    case 'replay-match':
      matchPlayback.minute = 0;
      $('#live-pause').disabled = false;
      $('#match-lineups').hidden = true;
      updatePlayback();
      startPlayback();
      return;
    case 'finish-match':
      matchPlayback.minute = matchPlayback.end;
      updatePlayback();
      return;
    case 'active-league': {
      scheduleLeagueMode(career, id);
      break;
    }
    case 'loan-listing':
      error = loanListing(career, activePlayer);
      refreshDialog = true;
      break;
    case 'counter-loan':
      error = counterLoan(world, career, activePlayer, id, kind);
      refreshDialog = true;
      break;
    case 'accept-loan':
      error = acceptLoan(world, career, activePlayer, id);
      refreshDialog = true;
      break;
    case 'cancel-loan':
      delete career.systems.loanMarket[activePlayer.id].agreement;
      refreshDialog = true;
      break;
    case 'appoint-manager': {
      error = appointManager(world, career, activeClub, Number(valueOf('club-manager')), clubBudget(career, activeClub));
      refreshDialog = true;
      break;
    }
    case 'national-squad':
      error = nationalSelection(world, career, selectedFederation,
        [...document.querySelectorAll('input[name="national-pick"]:checked')].map(field => Number(field.value)));
      if (error) {
        notify(error, true);
        return;
      }
      break;
    case 'counter':
      error = counterOffer(world, career, activePlayer, id, kind);
      refreshDialog = true;
      break;
    case 'cancel-transfer':
      delete career.systems.pending[activePlayer.id];
      refreshDialog = true;
      break;
    case 'request-transfer-list':
      error = changeTransferListing(world, career, activePlayer, kind);
      refreshDialog = true;
      break;
    case 'club-transfer-list':
      error = changeTransferListing(world, career, playerFor(world, career, id), kind, activeClub);
      refreshDialog = true;
      break;
    case 'program':
      error = startProgram(career, activePlayer, kind);
      refreshDialog = true;
      break;
    case 'renew-contract':
      error = renewContract(world, career, activePlayer);
      refreshDialog = true;
      break;
    case 'nation-player':
      error = changeNation(world, career, activePlayer, Number(valueOf('player-nation')));
      refreshDialog = true;
      break;
    case 'sponsor':
    case 'sponsor-counter':
    case 'sponsor-end': {
      const [type, slot] = kind.split(':');
      const target = type === 'club' ? activeClub : type === 'federation' ? world.nats.find(item => item.id === selectedFederation) : activePlayer;
      const action = button.dataset.action === 'sponsor' ? 'accept' : button.dataset.action.slice(8);
      error = sponsorDeal(world, career, target, type, id, slot, action);
      refreshDialog = type !== 'federation';
      break;
    }
    case 'sponsor-office':
      error = sponsorOfficeAction(career, kind);
      break;
    case 'personal-asset':
      error = upgradePersonalAsset(career, kind);
      break;
    case 'retire-agency':
      error = passAgencyToHeir(career, valueOf('heir-name'), $('#confirm-heir')?.checked);
      break;
    case 'shares':
      error = buyShares(career, activeClub, shareQuote(career, activeClub, rosterIndex(world, career).get(id) ?? []));
      refreshDialog = true;
      break;
    case 'sell-shares':
      error = sellShares(career, activeClub, shareQuote(career, activeClub, rosterIndex(world, career).get(id) ?? []));
      refreshDialog = true;
      break;
    case 'club-presidency':
      error = setClubPresidency(career, activeClub, kind);
      refreshDialog = true;
      break;
    case 'donate':
      error = clubDonation(career, clubFor(world, id));
      refreshDialog = true;
      break;
    case 'delegate-transfer':
      error = delegateTransfer(world, career, activeClub);
      refreshDialog = true;
      break;
    case 'chair': {
      const raw = valueOf('club-' + kind);
      error = chairAction(world, career, activeClub, kind, ['formation', 'strategy'].includes(kind) ? raw : Number(raw));
      refreshDialog = true;
      break;
    }
    case 'academy':
      error = academyPlayer(world, career, activeClub);
      refreshDialog = true;
      break;
    case 'affiliate-loan': {
      const player = playerFor(world, career, Number(valueOf('club-loan')));
      if (player) error = loanAffiliate(world, career, activeClub, player);
      refreshDialog = true;
      break;
    }
    case 'recommend': {
      const player = playerFor(world, career, Number(valueOf('club-recommend')));
      if (!player) return;
      recommendedClub = id;
      openPlayer(player, careerRules.canDiscussTransfer(affinity(career, player))
        ? 'Kulübün kadro ve bütçe şartlarını karşılayan teklif burada görünür.'
        : 'Önce oyuncunun Sana Bakışı 100’ü geçmeli.');
      return;
    }
    case 'staff-hire':
    case 'staff-release':
      error = staffAction(world, career, kind, button.dataset.action === 'staff-hire', id);
      break;
    case 'scout-country':
      error = scoutNation(world, career, Number(valueOf('scout-nation')));
      break;
    case 'scout-hire':
    case 'scout-release':
      error = scoutAction(world, career, id, button.dataset.action === 'scout-hire' ? 'hire' : 'release');
      break;
    case 'scout-assign':
      error = assignScout(world, career, id, Number(valueOf('scout-country-' + id)));
      break;
    case 'company-create':
      error = companyAction(career, 0, valueOf('company-type'), 'create');
      break;
    case 'company-grow':
    case 'company-sell':
      error = companyAction(career, id, '', button.dataset.action === 'company-sell' ? 'sell' : 'grow');
      break;
    case 'company-offer':
      error = executeCompanyOffering(career, id, Number(valueOf('company-share-' + id)));
      break;
    case 'election':
      error = electionAction(world, career, kind, selectedFederation, valueOf('national-formation'));
      break;
    case 'event-yes':
    case 'event-no':
    case 'event-later':
      void handleEventDecision(button.dataset.action, id);
      return;
    case 'scout-up': {
      const cost = scoutCost(career.scout);
      if (career.cash < cost) {
        error = 'Gözlemci ağı için yeterli bütçe yok.';
        break;
      }
      career.cash -= cost;
      career.scout += 1;
      record(career, 'Gözlemci ağı geliştirildi.');
      break;
    }
    default:
      return;
  }
  if (!error || button.dataset.action === 'delegate-transfer') save();
  const message = error || 'İşlem tamamlandı.';
  if (refreshDialog) {
    const openDetails = [...dialog.querySelectorAll('details')].map(detail => detail.open);
    if (dialogType === 'club') openClub(activeClub, message);
    else openPlayer(activePlayer, message);
    dialog.querySelectorAll('details').forEach((detail, index) => {
      if (openDetails[index] != null) detail.open = openDetails[index];
    });
  } else notify(message, Boolean(error));
  render();
}

document.addEventListener('click', act);
document.addEventListener('error', event => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.closest('.crest')) return;
  const fallback = image.dataset.fallback;
  if (!fallback) {
    image.remove();
    return;
  }
  delete image.dataset.fallback;
  image.src = fallback;
}, true);
view.addEventListener('input', event => {
  if (event.target.id === 'agency-query') {
    agencyQuery = event.target.value;
    $('#agency-results').innerHTML = agencyBoard(agencyRows, agencyQuery);
    return;
  }
  if (event.target.id !== 'filter') return;
  filter = event.target.value;
  page = 0;
  renderResults();
});
view.addEventListener('change', event => {
  if (event.target.dataset.companyShare) {
    const id = Number(event.target.dataset.companyShare);
    const company = career.systems.companies.find(item => item.id === id);
    const quote = companyOffering(company, Number(event.target.value));
    $('#company-quote-' + id).innerHTML = offeringSummary(quote);
    view.querySelector(`[data-action="company-offer"][data-id="${id}"]`).disabled = !quote || quote.net <= 0;
  } else if (event.target.dataset.scoutCountry) {
    const id = Number(event.target.dataset.scoutCountry);
    const scout = employedScouts(world, career).find(item => item.id === id);
    $('#scout-terms-' + id).textContent = scoutAssignmentSummary(scoutAssignmentTerms(world, scout, Number(event.target.value)));
  } else if (event.target.id === 'agency-sort') {
    agencyOrder = event.target.value;
    render();
  } else if (event.target.id === 'league-picker') {
    selectedLeague = Number(event.target.value);
    renderLeagues();
  } else if (event.target.id === 'federation-nation') {
    selectedFederation = Number(event.target.value);
    render();
  } else if (event.target.id === 'editor-subject') {
    editorSubject = event.target.value;
    editorItem = undefined;
    editorQuery = '';
    render();
  } else if (event.target.id === 'editor-item') {
    editorItem = Number(event.target.value);
    render();
  } else if (event.target.id === 'prediction-league') {
    predictionLeague = Number(event.target.value);
    render();
  } else if (event.target.id === 'prediction-match') {
    const id = Number(event.target.value);
    const match = leagueSeason(world, predictionLeague, career.year, career.week, career, true)
      .fixtures.find(item => item.home.id === id);
    $('#prediction-odds').innerHTML = oddsFields(match);
  } else if (event.target.id === 'archive-year') {
    archiveYear = Number(event.target.value);
    void renderArchive();
  } else if (event.target.id === 'archive-league') {
    archiveLeague = Number(event.target.value);
    void renderArchive();
  } else if (event.target.id === 'cup-year') {
    cupYear = Number(event.target.value);
    render();
  } else return;
  document.getElementById(event.target.id)?.focus();
});
window.addEventListener('hashchange', () => {
  if (route() !== 'online') stopOnlinePolling();
  if (route() !== 'agencies') selectedAgency = undefined;
  filter = '';
  page = 0;
  if (world) render();
});
dialog.addEventListener('close', () => {
  stopPlayback();
  const previous = dialogTrail.pop();
  if (previous) {
    ({ dialogType, activePlayer, activeClub, recommendedClub } = previous);
    dialog.replaceChildren(...previous.nodes);
    dialog.showModal();
    dialog.scrollTop = previous.scroll;
    previous.trigger.focus({ preventScroll: true });
    if (previous.running && !document.hidden) {
      if (dialogType === 'managed') playManaged();
      if (dialogType === 'match') startPlayback();
    }
    return;
  }
  dialog.replaceChildren();
  if (managed) finishManaged();
  else if (!advancing) openEventPrompt();
});
eventDialog.addEventListener('cancel', event => {
  event.preventDefault();
  void handleEventDecision('event-later');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && managed && dialogType === 'managed') pauseManaged();
});
$('#advance').addEventListener('click', () => void playWeek());
$('#restart').addEventListener('click', () => {
  if (!world || advancing || !confirm('Mevcut kariyer kaydı değiştirilsin mi?')) return;
  career = newCareer($('#dataset').value, undefined, $('#career-difficulty').value);
  selectedAgency = undefined;
  agencyQuery = '';
  world = careerWorld(originalWorld, career);
  repairClubDivisions(world, career);
  repairClubDivisions(world, career);
  seedLeagueRosters(world, career);
  editorItem = undefined;
  editorQuery = '';
  archiveYear = undefined;
  cupYear = undefined;
  filter = '';
  page = 0;
  save();
  location.hash = 'home';
  render();
});

async function readJson(path) {
  if (globalThis.footballAgentOffline?.has(path)) return globalThis.footballAgentOffline.get(path)();
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${response.status} ${path}`);
  return response.json();
}

$('#guide-language').addEventListener('change', async event => {
  const language = event.target.value;
  try {
    const selected = language === 'tr' ? translations : await readJson(`./assets/locale/i18n_${language}.json`);
    if ($('#guide-language').value !== language) return;
    guideTranslations = selected;
    if (route() === 'help') renderHelp();
  } catch (error) {
    notify('Rehber dili yüklenemedi.', true);
  }
});

try {
  [originalWorld, translations] = await Promise.all([
    readJson('./world.json'), readJson('./assets/locale/i18n_tr.json'),
  ]);
  career = await load();
  world = careerWorld(originalWorld, career);
  seedLeagueRosters(world, career);
  $('#dataset').value = career.dataset;
  $('#career-difficulty').value = career.systems.difficulty ?? 'normal';
  $('#advance').disabled = false;
  render();
  resumeManaged();
  openEventPrompt();
} catch (error) {
  view.innerHTML = '<p class="panel">Oyun verileri yüklenemedi. Sayfayı yenileyip tekrar dene.</p>';
  console.error(error);
}
