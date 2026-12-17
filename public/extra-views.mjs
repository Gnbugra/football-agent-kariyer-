import { clubLink, entityText, nationLink, playerLink, selectedEntityLink } from './entity-links.mjs';
import { clubFor, leagueSeason } from './engine.mjs';
import { leagueFormat } from './formats.mjs';
import { isChair } from './clubs.mjs';
import { careerExtras, projectedOdds, themes, vipTier } from './career-extras.mjs';
import { button, escapeHtml, money, option, panel } from './format.mjs';

const sections = [
  ['favorites', 'Favoriler'], ['editor', 'Veritabanı editörü'], ['paper', 'Futbol gazetesi'],
  ['draft', 'Draft'], ['predictions', 'Sanal bahis'], ['vip', 'VIP ve mağaza'],
  ['online', 'Çevrimiçi maç'],
];
const picks = { home: 'Ev sahibi', draw: 'Beraberlik', away: 'Deplasman' };
const ticketState = { pending: 'Bekliyor', won: 'Kazandı', lost: 'Kaybetti', void: 'İade edildi' };
const rows = items => `<ul class="log">${items.map(item => `<li>${item}</li>`).join('')}</ul>`;

export function extrasMenu() {
  return `<h1>Diğer bölümler</h1><div class="club-grid">${sections.map(([key, title]) =>
    `<a class="panel section-tile" href="#${key}">${title} <span aria-hidden="true">→</span></a>`).join('')}</div>`;
}

export function editorView(world, career, subject, selected, query = '') {
  const sources = {
    players: world[career.dataset], clubs: world.clubs, leagues: world.ligs.filter(item => item.tip === 1),
  };
  const key = query.trim().toLocaleLowerCase('tr');
  const source = sources[subject];
  const result = source.filter(item => !key || item.name?.toLocaleLowerCase('tr').includes(key)).slice(0, 40);
  const item = source.find(row => row.id === selected) ?? result[0];
  const field = (label, name, value, type = 'number', limits = '') =>
    `<label>${label}<input required id="edit-${name}" type="${type}" value="${escapeHtml(value ?? '')}" ${limits}></label>`;
  const group = Object.entries({ players: 'Oyuncular', clubs: 'Kulüpler', leagues: 'Ligler' })
    .map(([id, label]) => option(id, label, id === subject)).join('');
  const fields = !item ? '' : field('Ad', 'name', item.name, 'text', 'maxlength="64"')
    + (subject === 'players' ? field('Genel', 'ca', item.ca, 'number', 'min="1" max="99"')
      + field('Potansiyel', 'pa', Math.max(item.ca, item.pa ?? item.ca), 'number', 'min="1" max="99"')
      : subject === 'clubs' ? field('Saygınlık', 'rep', item.rep, 'number', 'min="1" max="10"')
      : field('Doğrudan düşme ve yükselme', 'direct', leagueFormat(item).direct, 'number', 'min="0" max="6"')
        + field('Yükselme play-off kontenjanı', 'playoff', leagueFormat(item).playoff, 'number', 'min="0" max="2"')
        + field('Üst kıta kupası', 'cham', item.cham, 'number', 'min="0" max="12"')
        + field('İkinci kıta kupası', 'uefa', item.uefa, 'number', 'min="0" max="12"')
        + field('Üçüncü kıta kupası', 'conf', item.conf, 'number', 'min="0" max="12"'));
  return `<h1>Veritabanı editörü</h1><section class="panel">
    <p>Değişiklikler yalnızca bu kariyerin kayıt dosyasına işlenir. Lig kontenjanlarını sezon kapanmadan önce düzenleyebilirsin.</p>
    <div class="actions"><label>Kayıt türü <select id="editor-subject">${group}</select></label>
    <label>Adla ara <input type="search" id="editor-query" value="${escapeHtml(query)}"></label>
    ${button('editor-search', 'Ara')}</div>
    ${item ? `<label class="inline-field">Kayıt <select id="editor-item">${(result.includes(item) ? result : [item, ...result]).map(row =>
      option(row.id, row.name, row.id === item.id)).join('')}</select></label>
      ${subject === 'leagues' ? '' : selectedEntityLink(subject === 'players' ? 'player' : 'club', 'editor-item')}
      <div class="management-grid">${fields}</div><div class="actions">${button('editor-apply', 'Değişiklikleri kaydet', { id: item.id })}</div>`
      : '<p>Aramaya uyan kayıt bulunamadı.</p>'}
    </section>`;
}

export function paperView(world, career) {
  const papers = careerExtras(career).papers;
  return `<h1>Futbol gazetesi</h1>
    ${papers.length ? papers.map((issue, index) => `<details class="panel management-details"${index === 0 ? ' open' : ''}>
      <summary>${issue.year} · ${issue.week === 52 ? 'Sezon özel sayısı' : `Hafta ${issue.week}`}</summary>
      ${issue.award ? `<h2>Yılın oyuncusu · ${issue.awardId ? playerLink({ id: issue.awardId, name: issue.award }) : entityText(world, career, issue.award)}</h2>` : ''}
      ${issue.headlines.length ? `<h3>Haftanın maçları</h3>${rows((issue.headlineMatches ?? issue.headlines).map(match => typeof match === 'string'
        ? entityText(world, career, match) : `${clubLink(clubFor(world, match.home))} ${escapeHtml(match.score)} ${clubLink(clubFor(world, match.away))}`))}` : ''}
      ${issue.champions.length ? `<h3>Şampiyonlar</h3>${rows(issue.champions.map(item =>
        `${escapeHtml(item.title)} · <strong>${item.club ? clubLink(clubFor(world, item.club), item.name)
          : nationLink(world.nats.find(nation => nation.name === item.name), item.name)}</strong>`))}` : ''}
      ${issue.movements.length ? `<h3>Yükselenler ve düşenler</h3>${rows(issue.movements.map(item =>
        `Yükselenler · ${item.up.map(id => clubLink(clubFor(world, id))).join(', ') || '—'}
        <small>Düşenler · ${item.down.map(id => clubLink(clubFor(world, id))).join(', ') || '—'}</small>`))}` : ''}
      ${issue.transfers.length ? `<h3>Transfer haberleri</h3>${rows(issue.transfers.map(item =>
        `${item.playerId ? playerLink({ id: item.playerId, name: item.name }) : entityText(world, career, item.name)} →
        ${item.clubId ? clubLink(clubFor(world, item.clubId), item.club) : entityText(world, career, item.club)} · ${money(item.fee)}`))}` : ''}
    </details>`).join('') : panel('İlk sayı', '<p>Gazete altıncı haftanın sonunda yayımlanır. Sezon kapanışında özel sayı çıkar.</p>')}`;
}

export function draftView(world, career) {
  const draft = careerExtras(career).draft;
  const current = draft?.year === career.year ? draft : null;
  const team = current && clubFor(world, current.order[current.cursor]);
  const active = team && isChair(career, team);
  return `<h1>Draft</h1><div class="dashboard">
    ${panel('MLS genç oyuncu seçimi', !current
      ? `<p>Sezonun ilk üç haftasında açılır. Kulüpler önceki sezonun ters sırasıyla iki tur seçim yapar.</p>
        ${button('draft-start', 'Draftı aç', { disabled: career.week > 3 })}`
      : `${team ? `<p>Sıradaki kulüp <strong>${clubLink(team)}</strong> · ${1 + Math.floor(current.cursor / current.teamCount)}. tur</p>`
        : '<p>Draft tamamlandı.</p>'}
        ${team ? `<div class="actions">${button('draft-auto', active ? 'Kulübüm için otomatik seç' : 'Sıradaki seçimi yap')}
        ${button('draft-complete', 'Otomatik seçimleri tamamla', { disabled: active })}</div>` : ''}
        ${active ? `<label class="inline-field">Aday <select id="draft-player">${current.pool.map(player =>
          option(player.id, `${player.name} · ${career.year - player.born} yaş · ${player.ca} genel`)).join('')}</select></label>
          ${button('draft-pick', 'Bu oyuncuyu seç')}` : ''}`)}
    ${panel('Seçimler', current?.picks.length ? rows(current.picks.map((pick, index) =>
      `${index + 1}. ${pick.playerId ? playerLink({ id: pick.playerId, name: pick.name }) : entityText(world, career, pick.name)}
      · ${pick.clubId ? clubLink(clubFor(world, pick.clubId), pick.club) : entityText(world, career, pick.club)} · Tur ${pick.round}`))
      : '<p>Henüz oyuncu seçilmedi.</p>')}
    </div>`;
}

export function predictionsView(world, career, selectedLeague) {
  const state = careerExtras(career).bets;
  const leagueOptions = career.systems.activeLeagues.map(id => option(id,
    world.ligs.find(league => league.id === id)?.name ?? id, id === selectedLeague));
  const fixtures = leagueSeason(world, selectedLeague, career.year, career.week, career, true)
    .fixtures.filter(match => !isChair(career, match.home) && !isChair(career, match.away));
  return `<h1>Sanal bahis</h1><p>Bakiye <strong>${state.balance.toLocaleString('tr-TR')}</strong> tahmin puanı. Kuponlar yalnızca oyun puanı kullanır.</p>
    <div class="dashboard">
    ${panel('Maç tahmini', `<label class="inline-field">Lig <select id="prediction-league">${leagueOptions.join('')}</select></label>
    ${fixtures.length ? `<label class="inline-field">Maç <select id="prediction-match">${fixtures.map(match =>
      option(match.home.id, `${match.home.name} – ${match.away.name}`)).join('')}</select></label>
      <div id="prediction-odds">${oddsFields(fixtures[0])}</div>
      <label class="inline-field">Puan<input id="prediction-stake" type="number" min="10" max="500" step="1" value="50"></label>
      ${button('prediction-submit', 'Kuponu kaydet')}` : '<p>Bu hafta açık maç yok.</p>'}`)}
    ${panel('Kupon geçmişi', state.tickets.length ? rows(state.tickets.map(ticket =>
      `${entityText(world, career, ticket.title)} · ${picks[ticket.pick]} · ${ticket.stake} puan
      <small>${ticket.year} · H${ticket.week} · ${ticketState[ticket.state]} ${ticket.payout ? `· +${ticket.payout} puan` : ''}</small>`))
      : '<p>Henüz kupon yok.</p>')}
    </div>`;
}

export function oddsFields(match) {
  if (!match) return '';
  const odds = projectedOdds(match.home, match.away);
  return `<p>${clubLink(match.home)} – ${clubLink(match.away)}</p><label class="inline-field">Tahmin <select id="prediction-pick">${Object.entries(picks)
    .map(([key, label]) => option(key, `${label} · ${odds[key].toFixed(2)}`)).join('')}</select></label>`;
}

export function vipView(career) {
  const state = careerExtras(career);
  const progress = state.credits + state.spent;
  const tier = vipTier(career);
  return `<h1>VIP ve mağaza</h1><div class="dashboard">
    ${panel('Kariyer üyeliği', `<h3>${tier}</h3><p>Kariyer puanı <strong>${state.credits}</strong> · Toplam kazanılan ${progress}</p>
    <p>Haftaları tamamlayarak puan kazanırsın. Bronz 30, Gümüş 100, Altın 225 toplam puanda açılır.</p>`)}
    ${panel('Tema mağazası', rows(Object.entries(themes).map(([id, [label, cost]]) => {
      const owned = id === 'classic' || state.items.includes(id);
      return `<div class="offer"><div><strong>${label}</strong><small>${owned ? 'Koleksiyonunda' : `${cost} kariyer puanı`}</small></div>
        ${button('store-theme', state.palette === id ? 'Kullanılıyor' : owned ? 'Temayı uygula' : 'Puanla aç ve uygula', { kind: id, disabled: state.palette === id })}</div>`;
    })))}
    </div>`;
}
