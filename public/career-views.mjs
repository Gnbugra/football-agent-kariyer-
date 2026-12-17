import { clubBadgeLink, clubLink } from './entity-links.mjs';
import { clubFor, turn } from './engine.mjs';
import { button, escapeHtml, money, option, panel } from './format.mjs';
import { loanOffers, listedForLoan } from './loans.mjs';
import { cupScore, leagueScore } from './match-effects.mjs';

export const leagueName = (world, id) => world.ligs.find(league => league.id === Number(id))?.name ?? 'Lig';

export function loanPanel(world, career, player) {
  const state = career.players[player.id];
  const listing = career.systems.loanMarket?.[player.id];
  if (!state?.signed) return listing?.automatic
    ? '<p>Kulübü oyuncuyu kiralamaya açık. Teklifleri görüşmek için temsil sözleşmesi yap.</p>' : '';
  const pending = listing?.agreement;
  const offers = loanOffers(world, career, player);
  if (state.loan) return `<section class="panel"><h3>Kiralık sözleşmesi</h3><p>Ana kulüp ${clubLink(clubFor(world, state.loan.club))}
    · Maaş payı %${state.loan.wageShare ?? 100} · ${state.loan.untilTurn ? `${Math.max(0, state.loan.untilTurn - turn(career))} hafta kaldı` : `${state.loan.until} sezonuna kadar`}</p></section>`;
  return `<details class="management-details" ${listing ? 'open' : ''}><summary>Kiralık pazarı</summary>
    ${pending ? `<p>${clubLink(clubFor(world, pending.club))} · ${pending.weeks} hafta · Kayıt dönemi bekleniyor</p>
      ${button('cancel-loan', 'Kiralık anlaşmasını iptal et')}`
      : button('loan-listing', listing?.automatic ? 'Kiralık görüşmelerini üstlen' : listedForLoan(career, player) ? 'Kiralık listesinden çıkar' : 'Kulüpten kiralık listesine alınmasını iste')}
    ${offers.map(offer => `<div class="offer"><div><strong>${clubLink(offer.club)}</strong>
      <small>${money(offer.fee)} bedel · Maaşın %${offer.wageShare}’ini karşılar · ${offer.weeks} hafta</small>
      <div class="actions">
      ${button('counter-loan', 'Bedeli artır', { id: offer.club.id, kind: 'fee', disabled: offer.countered })}
      ${button('counter-loan', 'Maaş payını artır', { id: offer.club.id, kind: 'wage', disabled: offer.countered })}
      ${button('counter-loan', '13 hafta öner', { id: offer.club.id, kind: 'duration', disabled: offer.countered })}
      </div></div>${button('accept-loan', 'Kiralık teklifi kabul et', { id: offer.club.id })}</div>`).join('')}
    ${listing && !pending && !offers.length ? '<p>Şu anda kadro ve bütçeye uyan teklif yok.</p>' : ''}
    </details>`;
}

export function archiveView(world, career, year, league) {
  const years = [...new Set([career.year, ...(career.systems.competitions?.leagueHistory ?? []).map(item => item.year)])];
  const options = world.ligs.filter(item => item.tip === 1 && world.clubs.some(club => club.lig === item.id));
  const history = career.systems.competitions?.leagueHistory?.find(item => item.year === year);
  const table = history?.tables?.[league];
  const playoffs = Object.entries(history?.playoffs ?? {}).filter(([name]) => name.startsWith(leagueName(world, league) + ' ·'));
  return `<h1>Maç arşivi</h1>
    <div class="actions">
      <label>Sezon <select id="archive-year">${years.map(item => option(item, item, item === year)).join('')}</select></label>
      <label>Lig <select id="archive-league">${options.map(item => option(item.id, item.name, item.id === league)).join('')}</select></label>
    </div><div class="dashboard">
    ${panel('Maçlar', '<div id="archive-results" aria-live="polite">Maç arşivi yükleniyor…</div>')}
    ${panel('Sezon sonu sıralaması', table ? `${history.incompleteLeagues?.includes(league) ? '<p>Sezonun tamamlanmayan fikstürü için yalnızca simüle edilen maçlar gösteriliyor.</p>' : ''}
      <ol>${table.map(row =>
      `<li>${clubLink(clubFor(world, row.id))} · ${row.points} puan</li>`).join('')}</ol>` : '<p>Bu sezon ve lig için kapanış tablosu yok.</p>')}
    ${playoffs.map(([title, games]) => panel(title, `<ul class="log">${games.map(match => `<li>${escapeHtml(match.stage)} · ${clubLink(clubFor(world, match.home), match.a)}
      <strong>${cupScore(match)}</strong> ${clubLink(clubFor(world, match.away), match.b)}${match.winner ? ` · ${clubLink(clubFor(world, match.winnerId), match.winner)}` : ''}</li>`).join('')}</ul>`)).join('')}
    </div>`;
}

export function archiveMatches(world, matches) {
  if (!matches.length) return '<p>Bu lig ve sezon için kaydedilmiş ayrıntılı maç bulunamadı.</p>';
  const weeks = Map.groupBy ? Map.groupBy(matches, match => match.week)
    : matches.reduce((map, match) => map.set(match.week, [...(map.get(match.week) ?? []), match]), new Map());
  return [...weeks].sort((a, b) => b[0] - a[0]).map(([week, rows], index) =>
    `<details class="management-details"${index === 0 ? ' open' : ''}><summary>${week}. hafta · ${rows.length} maç</summary>
    <ul class="log">${rows.map(match => `<li>${clubBadgeLink(clubFor(world, match.home))} <strong>${leagueScore(match)}</strong>
    ${clubBadgeLink(clubFor(world, match.away))}${match.winnerId ? ` · ${clubLink(clubFor(world, match.winnerId))} kazandı` : ''}
    ${match.light ? '' : button('archive-match', 'Maç detayı', { id: match.home, kind: week })}</li>`).join('')}</ul></details>`).join('');
}

export function coachCareer(world, coach, labels = {}, traits = coach.traits ?? []) {
  const descriptions = traits.map(trait => labels[`krd_${trait}`]).filter(Boolean);
  return `<p>${coach.ability} genel · ${coach.games} maç · ${coach.wins} galibiyet · ${coach.draws} beraberlik · ${coach.losses} yenilgi</p>
    ${descriptions.length ? `<ul class="log">${descriptions.map(description => `<li>${escapeHtml(description)}</li>`).join('')}</ul>` : ''}
    <details class="management-details"><summary>Görev geçmişi</summary><ul class="log">${coach.jobs.map(job =>
      `<li>${clubLink(clubFor(world, job.club))} · ${job.start}–${job.end ?? 'devam ediyor'}
       ${job.reason ? ` · ${escapeHtml(job.reason)}` : ''}</li>`).join('')}</ul></details>
    <details class="management-details"><summary>Kupalar ve şampiyonluklar</summary><ul class="log">${coach.titles.map(title =>
      `<li>${title.year} · ${escapeHtml(title.title)}</li>`).join('') || '<li>Henüz şampiyonluk yok.</li>'}</ul></details>`;
}

export function coachesView(world, career, labels) {
  const coaches = Object.values(career.systems.managers ?? {}).sort((a, b) =>
    b.titles.length - a.titles.length || b.wins - a.wins || b.ability - a.ability);
  return `<h1>Teknik direktör kariyerleri</h1><div class="club-grid">${coaches.length
    ? coaches.map(coach => panel(coach.name, `<p>${clubLink(clubFor(world, coach.club), clubFor(world, coach.club)?.name ?? 'Serbest')}</p>${coachCareer(world, coach, labels)}`)).join('')
    : panel('Kariyer arşivi', '<p>Ayrıntılı simülasyon açık liglerde ilk maçlar oynandığında teknik direktör kayıtları oluşur.</p>')}</div>`;
}
