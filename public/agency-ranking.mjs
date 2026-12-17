import { clubLink, playerLink } from './entity-links.mjs';
import {
  careerPlayers, clubFor, marketValue, playerAgency, playerFor, profile, rivalFunds, rosterIndex,
} from './engine.mjs';
import { defaultAgencyName, rivalAgencies } from './agency-catalog.mjs';
import { clubValue } from './clubs.mjs';
import { companyStakeValue } from './company-finance.mjs';
import { button, escapeHtml, money, option, panel, stat } from './format.mjs';
import { officePersonnel, rivalPersonnel, staffRoles } from './agency-personnel.mjs';

export const agencyColumns = {
  average: 'Ort. puan',
  cash: 'Para',
  count: 'Oyuncu',
  value: 'Değer',
  name: 'Ajans adı',
};

const flags = {
  ENG: '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}',
  MEX: '🇲🇽', GER: '🇩🇪', BRA: '🇧🇷', ARG: '🇦🇷', ESP: '🇪🇸', JPN: '🇯🇵',
  POR: '🇵🇹', ITA: '🇮🇹', NED: '🇳🇱', BEL: '🇧🇪', FRA: '🇫🇷', TUR: '🇹🇷',
};

function withPortfolio(row) {
  return { ...row, players: [], totalAbility: 0, portfolioValue: 0 };
}

export function agencyRanking(world, career, order = 'average') {
  const teams = rivalPersonnel(world, career);
  const firms = rivalAgencies.map(agency =>
    withPortfolio({ ...agency, ...teams[agency.id], cash: rivalFunds(career, agency.id), assets: 0 }));
  const owned = Object.entries(career.holdings).filter(([, shares]) => shares > 0);
  const rosters = owned.length ? rosterIndex(world, career) : new Map();
  const clubAssets = owned.reduce((sum, [id, shares]) => {
    const club = clubFor(world, Number(id));
    return sum + (club ? clubValue(career, club, rosters.get(club.id) ?? []) * shares / 10000 : 0);
  }, 0);
  const companyAssets = career.systems.companies.reduce((sum, company) => sum + companyStakeValue(company), 0);
  const own = withPortfolio({
    id: -1, country: 'TUR', name: career.systems.agencyName || defaultAgencyName,
    cash: career.cash, assets: Math.round(clubAssets + companyAssets),
    employees: officePersonnel(world, career),
  });
  for (const player of careerPlayers(world, career)) {
    const state = profile(career, player);
    if (state.retired) continue;
    const firm = state.signed ? own : firms[playerAgency(career, player)];
    if (!firm) continue;
    const ability = Number(state.ability) || 0;
    firm.players.push({ id: player.id, name: player.name, club: state.club, ability });
    firm.totalAbility += ability;
    firm.portfolioValue += marketValue(career, player);
  }
  const rows = [...firms, own].map(row => {
    const count = row.players.length;
    return {
      ...row, count, average: count ? row.totalAbility / count : 0,
      value: row.cash + row.assets + row.portfolioValue,
    };
  });
  const byName = (a, b) => a.name.localeCompare(b.name, 'tr');
  rows.sort((a, b) => order === 'name' ? byName(a, b)
    : (b[order] ?? b.average) - (a[order] ?? a.average) || b.value - a.value || byName(a, b));
  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

export function renameAgency(career, input) {
  const newName = input.trim();
  if (newName.length < 2 || newName.length > 40) return 'Ajans adı 2–40 karakter arasında olmalı.';
  career.systems.agencyName = newName;
  return '';
}

const compactNumber = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
function compactMoney(value) {
  const absolute = Math.abs(value);
  if (absolute < 1000) return money(value);
  const [factor, suffix] = absolute >= 1000000000 ? [1000000000, 'Mr'] : absolute >= 1000000 ? [1000000, 'Mn'] : [1000, 'B'];
  return `${value < 0 ? '−' : ''}€${compactNumber.format(absolute / factor)}${suffix}`;
}

export function agencyBoard(rows, query = '') {
  const term = query.trim().toLocaleLowerCase('tr');
  const results = rows.filter(row => [row.name, row.president?.name, ...row.employees.map(person => person.name)]
    .some(name => name?.toLocaleLowerCase('tr').includes(term)));
  if (!results.length) return '<p class="panel">Bu adla eşleşen ajans veya personel yok.</p>';
  return `<div class="agency-table-wrap"><table class="agency-table">
    <thead><tr><th scope="col" aria-label="Sıra">#</th><th scope="col">Ajans</th>
    <th scope="col">Para</th><th scope="col" aria-label="Ortalama oyuncu puanı">Ort.</th>
    <th scope="col" aria-label="Oyuncu sayısı">Top.</th><th scope="col">Değer</th></tr></thead>
    <tbody>${results.map(row => `<tr${row.id === -1 ? ' id="own-agency-row" class="own-agency"' : ''}>
      <td>${row.rank}</td>
      <th scope="row"><button class="agency-name" data-action="agency-open" data-id="${row.id}">
        <span aria-hidden="true">${flags[row.country] ?? ''}</span> <span>${escapeHtml(row.name)}${row.id === -1 ? ' <small>Sen</small>' : ''}</span>
      </button></th>
      <td title="${escapeHtml(money(row.cash))}">${compactMoney(row.cash)}</td>
      <td>${row.count ? Math.round(row.average) : '—'}</td><td>${row.count}</td>
      <td title="${escapeHtml(money(row.value))}">${compactMoney(row.value)}</td></tr>`).join('')}</tbody></table></div>`;
}

export function agenciesView(rows, order, query) {
  const own = rows.find(row => row.id === -1);
  return `<h1>Ajanslar</h1>
    <p>${rows.length} ajans · ${rows.filter(row => row.president).length} rakip başkan · ${escapeHtml(own.name)} <strong>${own.rank}. sırada</strong></p>
    <div class="toolbar agency-tools">
      <label>Ajans veya personel ara<input id="agency-query" type="search" value="${escapeHtml(query)}"></label>
      <label>Sırala<select id="agency-sort">${Object.entries(agencyColumns).map(([key, label]) => option(key, label, order === key)).join('')}</select></label>
      ${button('agency-mine', 'Ajansımı bul')}</div>
    <p class="count">Ort. oyuncuların ortalama genel puanı, Top. portföydeki oyuncu sayısı. Değere kasa, portföy ve varsa yatırımlar dahil.</p>
    <div id="agency-results">${agencyBoard(rows, query)}</div>`;
}

export function marketActivity(world, career, id, limit = 12) {
  const name = agency => agency === 'own' ? career.systems.agencyName || defaultAgencyName : rivalAgencies[agency]?.name ?? 'Ajanssız';
  return (career.systems.agencyMoves ?? []).filter(move => id == null || move.from === id || move.to === id)
    .slice(0, limit).map(move => {
      const player = playerFor(world, career, move.player);
      return `${move.year} · H${move.week} · ${playerLink(player)}
        <small>${escapeHtml(name(move.from))} → ${escapeHtml(name(move.to))}
        ${move.fee ? ` · Temsil tazminatı ${money(move.fee)}` : ''}
        ${move.payment ? ` · Alıcı ajansın toplam gideri ${money(move.payment)}` : ''}</small>
        ${player ? button('player', 'Oyuncuyu aç', { id: player.id }) : ''}`;
    });
}

export function agencyDetail(world, row, career) {
  const players = [...row.players].sort((a, b) => b.ability - a.ability || a.name.localeCompare(b.name, 'tr'));
  const market = career ? marketActivity(world, career, row.id === -1 ? 'own' : row.id) : [];
  const personnel = [row.president, ...row.employees].filter(Boolean);
  return `<div class="actions">${button('agency-list', '← Ajans sıralaması')}</div>
    <h1>${escapeHtml(row.name)}</h1>
    <div class="dashboard">
    ${panel('Ajans bilgileri', `<dl>${stat('Sıralama', row.rank)}${stat('Kasa', money(row.cash))}
       ${stat('Ajans değeri', money(row.value))}${stat('Oyuncu sayısı', row.count)}
       ${stat('Ortalama genel puan', row.count ? compactNumber.format(row.average) : '—')}</dl>
       ${row.id === -1 ? `<label class="inline-field">Ajans adı
         <input id="agency-name-input" minlength="2" maxlength="40" value="${escapeHtml(row.name)}"></label>
         ${button('agency-rename', 'Adı kaydet')}` : ''}`)}
    ${panel('Başkan ve personel', personnel.length ? `<ul class="log">${personnel.map(person =>
      `<li><strong>${escapeHtml(person.name)}</strong> · ${staffRoles[person.role]?.[0] ?? 'Ajans başkanı'}
      <small>${flags[person.country] ?? ''} ${escapeHtml(person.country)}
      ${career ? ` · ${career.year - person.born} yaş` : ''} · ${person.since} yılından beri görevde</small></li>`).join('')}</ul>`
      : '<p>İşe aldığın personel burada görünür.</p>')}
    ${market.length ? panel('Temsil hareketleri', `<ul class="log">${market.map(item => `<li>${item}</li>`).join('')}</ul>`) : ''}
    ${panel('Temsil edilen oyuncular', players.length ? `<ol class="log agency-players">${players.map(player =>
       `<li><strong>${playerLink(player)}</strong> · ${player.ability}
       <small>${clubLink(clubFor(world, player.club), clubFor(world, player.club)?.name ?? 'Serbest')}</small>
       ${button('player', 'Profil', { id: player.id })}</li>`).join('')}</ol>` : '<p>Portföyde oyuncu yok.</p>')}
    </div>`;
}
