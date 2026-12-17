import { marketPositionLabels } from './formats.mjs';
import { clubBadgeLink, clubLink, entityText, nationLink, playerLink, selectedEntityLink } from './entity-links.mjs';
import { careerRules } from './career-rules.mjs';
import {
  ageAt, affinity, annualSalary, awaitingRegistration, careerPlayers, clubBudget, clubFor, clubTransferPlan, divisionFor, leagueReputation, limits, playerAgency, playerFor,
  effectiveTraits, playerNation, profile, rivalAgencies, rosterIndex, scoutCost, shareWindow, signingTerms, transferStrategies, transferWindow, turn,
} from './engine.mjs';
import { clubFacilities, clubRoles, clubState, clubValue, facilityLevel, formations, isChair, maintenanceCost, shareQuote } from './clubs.mjs';
import { activeSponsor, clubSponsorSlots, companyTypes, eventEffects, injuryRisk, playerPrograms, playerSponsorLimit, playerSponsorSlots,
  sponsorOffers, sponsorTermination } from './agency.mjs';
import { officeCandidates, officePersonnel, staffRoles } from './agency-personnel.mjs';
import { careerDifficulty, personalAssets } from './agency-succession.mjs';
import { clubLineup, competitionState } from './competitions.mjs';
import { coachCareer } from './career-views.mjs';
import { managerCandidates, managerFor } from './coaches.mjs';
import { nationalLineup, nationalRoster } from './tournaments.mjs';
import { dressingRoom } from './dressing-room.mjs';
import { coachTraits, injuryReturnWeeks, playerAttributes } from './player-character.mjs';
import { federationPresidentId } from './federation-office.mjs';
import { representationThresholds } from './representation.mjs';
import { marketActivity } from './agency-ranking.mjs';
import { employedScouts, scoutAssignmentTerms, scoutCandidates, scoutRegions } from './scouting.mjs';
import { companyOffering, companyOwnership, companyStakeValue, offeringShares } from './company-finance.mjs';
import { button, escapeHtml, money, option, panel, stat } from './format.mjs';
import { cupScore } from './match-effects.mjs';

const linkedStat = (label, markup) => `<div><dt>${escapeHtml(label)}</dt><dd>${markup}</dd></div>`;

export const stage = kind => ({
  continental: 'Kıta Kulüpler Kupası', national: 'Milli Takımlar Kupası',
})[kind] ?? `${kind.slice(9)} · Ülke kupası`;

const list = (items, empty = 'Henüz kayıt yok.') => items.length
  ? `<ul class="log">${items.map(item => `<li>${item}</li>`).join('')}</ul>` : `<p>${empty}</p>`;
const controls = body => `<div class="actions">${body}</div>`;
const savings = sponsor => `${sponsor.name} · ${money(sponsor.weekly)}/hafta · ${sponsor.length} hafta
  ${sponsor.special ? ` · ${sponsor.special.name} · Peşin ${money(sponsor.upfront)}` : ''}`.trim();
const formationOptions = saved => option('auto', 'Otomatik', !formations.includes(saved))
  + formations.map(item => option(item, item, item === saved)).join('');

function playerHistory(career, player, careerStats) {
  const state = profile(career, player);
  const history = competitionState(career).pastStats.flatMap(season => {
    const saved = season.performance?.[player.id];
    const legacy = season.clients?.[player.id];
    if (!saved && !legacy && !season.clubCup?.[player.id] && !season.national?.[player.id]) return [];
    const [appearances, goals, assists, rating, ability] = saved ?? [legacy?.appearances ?? 0, legacy?.goals ?? 0, legacy?.assists ?? 0];
    const awards = [
      ['Yılın oyuncusu', season.awards?.player], ['Gol kralı', season.awards?.scoring],
      ['Asist kralı', season.awards?.assist], ['Yılın genç oyuncusu', season.awards?.young],
      ['Yılın 11’i', season.awards?.eleven?.find(item => item.id === player.id)],
    ].filter(([, entry]) => entry?.id === player.id).map(([label]) => label);
    return [{ year: season.year, appearances, goals, assists, rating, ability, awards,
      cup: season.clubCup?.[player.id], nation: season.national?.[player.id] }];
  });
  const scores = [...history].reverse().filter(row => Number.isFinite(row.ability));
  scores.push({ year: career.year, ability: state.ability });
  return `<details class="management-details"><summary>Sezon performansı ve gelişim</summary>
    <dl>${stat('Lig · maç / gol / asist', `${careerStats?.appearances ?? 0} / ${careerStats?.goals ?? 0} / ${careerStats?.assists ?? 0}`)}
    ${['clubCupStats', 'nationalStats'].map((key, index) => {
      const row = competitionState(career)[key]?.[player.id];
      return row ? stat(index ? 'Milli takım · maç / gol / asist' : 'Kulüp kupası · maç / gol / asist',
        `${row.appearances} / ${row.goals} / ${row.assists}`) : '';
    }).join('')}</dl>
    ${list(history.map(row => `${row.year} · ${row.appearances} maç · ${row.goals} gol · ${row.assists} asist
      ${row.rating ? ` · Puan ${(row.rating / 100).toFixed(2)}` : ''}${row.awards.length ? `<small>${row.awards.join(' · ')}</small>` : ''}
      ${row.cup ? `<small>Kupa · ${row.cup[0]} maç · ${row.cup[1]} gol · ${row.cup[2]} asist</small>` : ''}
      ${row.nation ? `<small>Milli · ${row.nation[0]} maç · ${row.nation[1]} gol · ${row.nation[2]} asist</small>` : ''}`),
      'Geçmiş sezon performansı henüz yok.')}
    <figure><figcaption>Genel puan gelişimi</figcaption><ul class="log">${scores.map(row =>
      `<li>${row.year} · <meter min="0" max="100" value="${Number(row.ability) || 0}" aria-label="${row.year} genel puanı"></meter>
        ${Number(row.ability) || 0}</li>`).join('')}</ul></figure></details>`;
}

function sponsorsSection(world, career, target, type, slot = type) {
  const active = activeSponsor(career, target, type, slot);
  const kind = `${type}:${slot}`;
  if (active) return `<p>${escapeHtml(active.name)} · ${money(active.weekly)}/hafta · ${active.end - turn(career)} hafta kaldı
    ${active.bonus ? `· Şampiyonluk primi ${money(active.bonus)}` : ''}</p>
    ${button('sponsor-end', `Feshet · ${money(sponsorTermination(career, active))}`, { kind })}`;
  const period = Math.floor(turn(career) / 4);
  return controls(sponsorOffers(world, career, target, type, slot).map(sponsor => {
    const saved = career.systems.sponsorNegotiations?.[`${type}:${target.id}:${slot}:${sponsor.index}`];
    const decision = saved?.period === period ? saved : undefined;
    if (decision?.rejected) return '';
    return button('sponsor', savings({ ...sponsor, weekly: decision?.weekly ?? sponsor.weekly }), { id: sponsor.index, kind })
      + button('sponsor-counter', `${sponsor.name} · Pazarlık`, { id: sponsor.index, kind, disabled: !!decision });
  }).join(''));
}

export function countryOptions(world, current, filter = () => true) {
  return world.nats.filter(item => item.id > 0 && filter(item))
    .map(item => option(item.id, item.name, item.id === current)).join('');
}

export function playerManagement(world, career, player, translations) {
  const state = profile(career, player);
  const attributes = playerAttributes(career, player);
  const stats = competitionState(career).stats[player.id];
  const pending = career.systems.pending[player.id];
  const role = playerAgency(career, player);
  const terms = signingTerms(career, player);
  const nation = world.nats.find(item => item.id === playerNation(career, player));
  const warning = state.signed ? state.representationWarning : null;
  const thresholds = warning ? representationThresholds(career, player) : null;
  const request = state.transferListRequest;
  const training = Object.entries(playerPrograms).map(([kind, [name, cost]]) => {
    const until = state.programs?.[kind] ?? 0;
    return button('program', until > turn(career) ? `${name} · ${until - turn(career)} hafta kaldı` : `${name} · ${money(cost)}`,
      { kind, disabled: until > turn(career) || (kind === 'treatment' && !(state.injuredUntil > turn(career))) });
  }).join('');
  return `<details class="management-details"><summary>Futbolcu bilgileri</summary><dl>
    ${stat('Mevki / Ayak', [({ 0: 'Kaleci', 1: 'Defans', 2: 'Orta saha', 3: 'Forvet' })[player.poz], ({ Right: 'Sağ', Left: 'Sol', Both: 'İki ayak' })[player.ayak] ?? player.ayak].filter(Boolean).join(' · '))}
    ${stat('Boy / Kilo', [player.boy && `${player.boy} cm`, player.kilo && `${player.kilo} kg`].filter(Boolean).join(' · ') || '—')}
    ${stat('Teknik / Zihinsel / Fiziksel / Hız', ['tec', 'men', 'phy', 'spe'].map(key => attributes[key]).join(' / '))}
    ${stat('Hücum / Savunma', [attributes.att, attributes.def].join(' / '))}
    ${stat('Karakter özellikleri', effectiveTraits(career, player).map(id => translations[`krd_${id}`] ?? id).join(' · ') || '—')}
    ${stat('Sakatlığa yatkınlık', injuryRisk(career, player) >= 0.038 ? 'Yüksek' : 'Düşük')}
    ${stat('Uyruk', nation?.name ?? player.nnat)}
    ${stat('Yıllık maaş', money(annualSalary(career, player)))}
    ${stat('Sözleşme bitişi', state.contract ?? player.sez_bit ?? '—')}
    ${stat('Durum', state.deceased ? 'Hayatını kaybetti' : state.retired ? 'Emekli' : state.injuredUntil > turn(career) ? `Sakat · ${state.injuredUntil - turn(career)} hafta`
      : state.suspendedUntil > turn(career) ? 'Cezalı' : injuryReturnWeeks(career, state) ? 'Sakatlıktan dönüş sürecinde'
        : state.listed ? 'Transfer listesinde' : 'Aktif')}
    ${stat('Form / Kondisyon', `${state.form ?? 70} / ${state.stamina ?? 100}`)}
    </dl></details>
    ${playerHistory(career, player, stats)}
    ${warning ? `<p class="dialog-status error" role="status"><strong>Temsil uyarısı</strong> · ${Math.max(0, warning.until - turn(career))} hafta kaldı.
      Sana Bakışı ${thresholds.risk} altındaysa rakip ajansa geçebilir. ${thresholds.release} altındaysa temsil sözleşmesini feshedebilir.</p>` : ''}
    ${state.signed && state.club && !state.loan ? `<dl>${stat('Bonservis listesi', state.listed ? 'Listede' : 'Listede değil')}
      ${request?.club === state.club && request.retryAt > turn(career)
        ? stat('Kulübün son kararı', request.accepted ? 'Talep kabul edildi' : 'Talep reddedildi') : ''}</dl>
      ${button('request-transfer-list', state.listed ? 'Transfer listesinden çıkarılmasını iste' : 'Transfer listesine alınmasını iste',
        { kind: state.listed ? 'unlist' : 'list', disabled: !!pending || !!career.systems.loanMarket?.[player.id]?.agreement
          || request?.club === state.club && request.retryAt > turn(career) })}` : ''}
    ${!state.signed && !state.retired ? `<p>Temsil için Sana Bakışı en az <strong>${terms.minimum}</strong> olmalı.
      ${role >= 0 ? `Mevcut ajans ${escapeHtml(rivalAgencies[role].name)}. Tazminat ${money(terms.compensation)}.` : ''}</p>` : ''}
    ${state.signed ? `<details class="management-details"><summary>Oyuncu gelişimi ve sözleşme</summary>
      ${controls(training)}
      ${careerRules.canChangeNationality(ageAt(career, player)) ? `<label class="inline-field">Yeni uyruk <select id="player-nation">${countryOptions(world, playerNation(career, player))}</select></label>
        ${button('nation-player', 'Uyruğu değiştir')}` : ''}
      ${button('renew-contract', 'Kulüp sözleşmesini yenile', { disabled: !state.club || (state.contract ?? player.sez_bit ?? 0) > career.year + 1 })}
      <dl>${stat('Maç / Gol / Asist', `${stats?.appearances ?? 0} / ${stats?.goals ?? 0} / ${stats?.assists ?? 0}`)}
      ${stat('Ortalama puan', stats?.appearances ? (stats.rating / stats.appearances).toFixed(2) : '—')}
      ${stat('Maç / gol / kupa bonusu', [state.matchBonus, state.goalBonus, state.cupBonus].map(value => money(value ?? 0)).join(' / '))}
      ${stat('Bu oyuncudan ajans kazancı', money(state.earnings ?? 0))}</dl>
      </details><details class="management-details"><summary>Sponsorluk</summary>
      ${playerSponsorSlots(career).map((slot, index) => playerSponsorLimit(career) === 1
        ? sponsorsSection(world, career, player, 'player', slot)
        : `<details class="management-details"><summary>Sponsor ${index + 1}</summary>
          ${sponsorsSection(world, career, player, 'player', slot)}</details>`).join('')}</details>` : ''}
    ${pending ? `<p><strong>Kayıt dönemi bekleniyor</strong> · ${clubLink(pending.club)} · ${money(pending.fee)}</p>
      ${button('cancel-transfer', 'Bekleyen transferi iptal et')}` : ''}`;
}

function clubSeasonReports(world, career, club) {
  const formatBudget = amount => Number.isFinite(amount) ? money(amount) : '—';
  const reports = (career.systems.clubSeasonHistory ?? []).flatMap(({ year, clubs }) => {
    const report = clubs[club.id];
    if (!report) return [];
    const loans = Object.values(report.loans).map(loan => {
      const outgoing = loan.from === club.id;
      return `${playerLink(playerFor(world, career, loan.pid))} · ${outgoing ? 'Giden' : 'Gelen'}
        · ${clubLink(clubFor(world, outgoing ? loan.to : loan.from))} · ${loan.minutes} dk`;
    });
    const graduates = report.graduates.map(id => playerLink(playerFor(world, career, id)));
    return [`<details class="management-details"><summary>${year} sezonu</summary>
      <dl>${stat('İlk kayıtlı bütçe', formatBudget(report.openingCash))}
      ${stat('Sezon sonu bütçesi', formatBudget(report.closingCash))}
      ${stat('Toplam maaş gideri', money(report.payroll))}
      ${stat('Son haftalık maaş yükü', money(report.weeklyPayroll ?? 0))}
      ${stat('Maaş kaydı', `${report.payrollWeeks} hafta`)}
      ${stat('Satışlar', `${report.sales} oyuncu · ${money(report.saleIncome)}`)}
      ${stat('Giden kiralıklar', `${report.outgoingLoans} yeni anlaşma · ${money(report.loanFeesReceived)} gelir`)}
      ${stat('Gelen kiralıklar', `${report.incomingLoans} yeni anlaşma · ${money(report.loanFeesPaid)} gider`)}</dl>
      ${report.settlements?.length ? `<h3>Tazminatlı ayrılıklar</h3>${list(report.settlements.map(deal =>
        `${playerLink(playerFor(world, career, deal.pid))} · ${money(deal.compensation)} toplam tazminat · ${money(deal.weeklySaving)} haftalık tasarruf`))}` : ''}
      <h3>Kiralık oyuncuların kulüp maçlarındaki süresi</h3>${list(loans, 'Bu sezon kiralık oyuncu kaydı yok.')}
      <h3>Altyapıdan çıkanlar</h3>${list(graduates, 'Bu sezon altyapıdan oyuncu çıkmadı.')}</details>`];
  });
  return `<details class="management-details"><summary>Kulüp sezon özeti</summary>
    ${reports.join('') || '<p>İlk özet sezon kapanışında oluşur.</p>'}</details>`;
}

function clubTransferPlanView(career, club, roster) {
  const plan = clubTransferPlan(career, club, roster);
  return `<details class="management-details"><summary>Kulübün transfer planı</summary>
    ${list(plan.positions.map(({ role, count, target, rotation }) => `<strong>${marketPositionLabels[role]}</strong>
      · ${count}/${target} oyuncu · ${count < target ? `${target - count} takviye ihtiyacı` : 'Kadro yeterli'}
      ${rotation.length ? `<small>Rotasyon · ${rotation.map(player => playerLink(player)).join(', ')}</small>` : ''}`))}
    <h3>Süreye ihtiyaç duyan gençler</h3>${list(plan.youth.map(player =>
      `${playerLink(player)} · ${profile(career, player).withoutMinutes} maçtır süre alamadı`), 'Süre bekleyen gelişime açık genç yok.')}</details>`;
}

export function clubManagement(world, career, club, labels) {
  const state = clubState(career, club);
  const roster = rosterIndex(world, career).get(club.id) ?? [];
  const { formation } = clubLineup(career, club, roster);
  const room = dressingRoom(career, club, roster);
  const league = world.ligs.find(item => item.id === divisionFor(career, club));
  const chair = isChair(career, club);
  const partners = world.clubs.filter(item => item.id !== club.id && item.ulke === club.ulke && item.rep < club.rep
    && divisionFor(career, item) !== divisionFor(career, club));
  const recommendations = careerPlayers(world, career).filter(player => career.players[player.id]?.signed
    && profile(career, player).club !== club.id && !career.systems.pending[player.id]);
  const loans = roster.filter(player => ageAt(career, player) < 24 && !profile(career, player).loan);
  const shares = career.holdings[club.id] ?? 0;
  const manager = managerFor(world, career, club);
  const candidates = chair ? managerCandidates(world, career, club) : [];
  const competitionIncome = state.competitionIncome ?? [];
  const competitions = competitionState(career);
  const titles = competitions.champions.filter(item => item.club === club.id);
  const original = world.fifa_clubs?.find(row => row.game_cid === club.id);
  const rival = original && world.fifa_clubs.find(row => row.id === original.rivalteamid);
  const seasons = (competitions.leagueHistory ?? []).flatMap(season => Object.entries(season.tables).flatMap(([id, rows]) => {
    const rank = rows.findIndex(row => row.id === club.id);
    return rank < 0 ? [] : [{ year: season.year, league: world.ligs.find(item => item.id === Number(id))?.name,
      rank: rank + 1, ...rows[rank] }];
  }));
  const purchase = careerRules.sharePurchasePrice(shareQuote(career, club, roster), Math.min(1000, 10000 - shares));
  const waiting = roster.filter(player => awaitingRegistration(career, player)).length;
  return `<dl>${stat('Lig', league?.name ?? '—')}${league ? stat('Lig itibarı', leagueReputation(career, league).toLocaleString('tr-TR')) : ''}
    ${stat('Kasa', money(clubBudget(career, club)))}
    ${stat('Kulüp değeri', money(clubValue(career, club, roster)))}
    ${stat('Haftalık maaş ve personel', money(state.weeklyPayroll ?? 0))}
    ${state.weeklyMedia != null ? stat('Haftalık yayın, üyelik ve ticari gelir',
      money(state.weeklyMedia + (state.weeklyMembers ?? 0) + (state.weeklyCommercial ?? 0))) : ''}
    ${state.recovery?.active ? stat('Mali toparlanma', state.recovery.weeklyGap > 0
      ? `Haftalık ${money(state.recovery.weeklyGap)} açık` : `Haftalık ${money(-state.recovery.weeklyGap)} fazla`) : ''}
    ${state.contractSettlementWeekly > 0 ? stat('Haftalık ayrılık tazminatı', money(state.contractSettlementWeekly)) : ''}
    ${state.lastGate != null ? stat('Son iç saha bilet geliri', money(state.lastGate)) : ''}
    ${stat('Kadro · yabancı sınırı', `${roster.length - waiting} kayıtlı · ${league?.ysinir || '—'}`)}
    ${waiting ? stat('Kadro kaydı bekleyen', waiting) : ''}
    ${stat('Diziliş', formation)}
    ${stat('Moral / Takım uyumu', `%${Math.round(room.morale)} / %${Math.round(room.cohesion)}`)}
    ${room.captain ? linkedStat('Kaptan', playerLink(room.captain)) : ''}
    ${stat('Taraftar · destek', `${(state.fans ?? club.fans ?? 0).toLocaleString('tr-TR')} · %${state.support ?? 65}`)}
    ${stat('Hisse · ilişki', `%${shares / 100} · ${state.relation ?? 0}`)}</dl>
    ${controls(button('shares', `%10’a kadar hisse al · ${money(purchase)}`, { id: club.id, disabled: shares === 10000 || !shareWindow(career.week) })
      + button('sell-shares', 'Hisse sat', { id: club.id, disabled: !shares || (chair && shares === limits.ownership) })
      + (chair ? button('club-presidency', 'Başkanlıktan istifa et', { kind: 'resign',
        disabled: state.chairSince != null && turn(career) - state.chairSince < 4 })
        : shares >= limits.ownership ? button('club-presidency', 'Başkanlığı üstlen', { kind: 'take' }) : '')
      + button('donate', 'Kasamdan %3 bağışla', { id: club.id }))}
    ${!shareWindow(career.week) ? '<p>Hisse alımı 2.–19. haftalarda, transfer dönemi dışında yapılabilir. Alım vergisi %3.</p>' : ''}
    ${careerRules.canRecommend(state.relation ?? 0) && recommendations.length ? `<label class="inline-field">Oyuncu öner <select id="club-recommend">
      ${recommendations.map(player => option(player.id, player.name)).join('')}</select></label> ${selectedEntityLink('player', 'club-recommend')}
      ${button('recommend', 'Kulüp teklifini gör', { id: club.id })}` : '<p>Oyuncu önermek için bu kulüple ilişki puanın en az 2 olmalı.</p>'}
    ${competitionIncome.length ? `<details class="management-details"><summary>Kupa ve sıralama gelirleri</summary>
      ${list(competitionIncome.slice(0, 12).map(row => `${row.year} · H${row.week} · ${escapeHtml(row.event)} · ${money(row.amount)}`))}</details>` : ''}
    <details class="management-details"><summary>${manager.caretaker ? 'Geçici teknik direktör' : 'Teknik direktör'} · ${escapeHtml(manager.name)}</summary>
      ${coachCareer(world, manager, labels, coachTraits(career, club))}
      ${state.lastDismissal ? `<p>Son görev değişikliği · ${state.lastDismissal.year} · H${state.lastDismissal.week}</p>` : ''}
      ${candidates.length ? `<label class="inline-field">Yeni teknik direktör<select id="club-manager">
        ${candidates.map(candidate => option(candidate.id, `${candidate.name} · ${candidate.ability} genel`)).join('')}</select></label>
        ${button('appoint-manager', 'Teknik direktörle anlaş', { id: club.id })}` : ''}</details>
    ${clubTransferPlanView(career, club, roster)}
    ${clubSeasonReports(world, career, club)}
    <details class="management-details"><summary>Kulüp sezon geçmişi</summary>
      ${list(seasons.map(item => `${item.year} · ${escapeHtml(item.league)} · ${item.rank}. sıra · ${item.points} puan
        <small>${item.played} maç · ${item.wins} galibiyet · ${item.draws} beraberlik · ${item.losses} mağlubiyet · ${item.scored}–${item.conceded} gol</small>`))}
      ${original ? `<h3>Başlangıç veritabanındaki geçmiş</h3><dl>
        ${stat('Lig şampiyonlukları', original.leaguetitles)}
        ${stat('Yerel kupalar', original.domesticcups)}
        ${linkedStat('Tarihî rakip', clubLink(rival, rival?.name ?? '—'))}</dl>` : ''}
      <h3>Kariyerde kazanılan kupalar</h3>${list(titles.map(item => `${item.year} · ${escapeHtml(item.title ?? item.type)}`))}</details>
    <details class="management-details"><summary>Kadro</summary>${list([...roster].sort((a, b) => profile(career, b).ability - profile(career, a).ability)
      .map(player => {
        const status = profile(career, player);
        const action = status.listed ? 'unlist' : 'list';
        return `${playerLink(player)} · ${status.ability}${status.listed ? ' · Transfer listesinde' : ''}
          ${awaitingRegistration(career, player) ? ' · Kadro kaydı bekliyor' : ''}
          ${chair && !status.loan ? button('club-transfer-list', status.listed ? 'Listeden çıkar' : 'Transfer listesine ekle',
            { id: player.id, kind: action, disabled: !!career.systems.pending[player.id] || !!career.systems.loanMarket?.[player.id]?.agreement }) : ''}`;
      }))}</details>
    ${chair ? `<details class="management-details" open><summary>Başkanlık kararları</summary>
      ${controls(Object.entries(clubFacilities).map(([kind, [name]]) =>
        button('chair', `${name} · Seviye ${facilityLevel(career, club, kind)} · Geliştir`, { id: club.id, kind })).join(''))}
      ${controls(button('chair', 'Teknik ekibi yenile · €30.000', { id: club.id, kind: 'coach' })
        + button('chair', 'Kamp düzenle · €22.000', { id: club.id, kind: 'camp' })
        + button('chair', `Bakım yap · ${money(maintenanceCost(career, club))}`, { id: club.id, kind: 'repair', disabled: !state.wear })
        + button('chair', state.autoMaintenance ? 'Otomatik tesis bakımını kapat' : 'Otomatik tesis bakımını aç', { id: club.id, kind: 'auto-maintenance' })
        + button('academy', 'Akademiden oyuncu çıkar · €7.000', { id: club.id, disabled: state.youthYear === career.year }))}
      ${state.autoMaintenance && state.wear && clubBudget(career, club) < maintenanceCost(career, club) ? '<p>Otomatik bakım bütçeyi bekliyor.</p>' : ''}
      ${state.lastMaintenance ? `<dl>${stat('Son tesis bakımı', `${state.lastMaintenance.year} · H${state.lastMaintenance.week} · ${money(state.lastMaintenance.cost)}`)}</dl>` : ''}
      ${controls(Object.entries(clubRoles).map(([kind, [label, hire]]) => button('chair',
        `${label} · ${state[kind] ?? 0} · İşe al ${money(hire)}`, { id: club.id, kind, disabled: (state[kind] ?? 0) >= (kind === 'coordinator' ? 1 : 5) })).join(''))}
      <label class="inline-field">Transfer stratejisi<select id="club-strategy">${Object.entries(transferStrategies)
        .map(([id, label]) => option(id, label, id === (state.strategy ?? 'normal'))).join('')}</select></label>
      ${controls(button('chair', 'Stratejiyi kaydet', { id: club.id, kind: 'strategy' })
        + (state.coordinator ? button('delegate-transfer', 'Koordinatöre transfer görevi ver', { id: club.id, disabled: !transferWindow(career.week) })
          + button('chair', state.automaticRecruitment ? 'Otomatik transferi kapat' : 'Otomatik transferi aç', { id: club.id, kind: 'coordinator-auto' }) : ''))}
      ${state.recruitmentAttempts ? `<dl>${stat('Koordinatör transfer başarısı', `%${Math.round((state.recruitmentSuccesses ?? 0) * 100 / state.recruitmentAttempts)}`)}</dl>` : ''}
      <div class="management-grid">
        ${roster.length ? `<label>Kaptan<select id="club-captain">${roster.map(player => option(player.id, player.name, room.captain?.id === player.id)).join('')}</select></label> ${selectedEntityLink('player', 'club-captain')}
        ${button('chair', 'Kaptanı seç', { id: club.id, kind: 'captain' })}` : ''}
        <label>Diziliş<select id="club-formation">${formationOptions(state.formation)}</select></label>
        ${button('chair', 'Dizilişi kaydet', { id: club.id, kind: 'formation' })}
        <label>Bilet fiyatı (€)<input id="club-ticket" type="number" min="5" max="150" value="${state.ticket ?? 20}"></label>
        ${button('chair', 'Fiyatı kaydet', { id: club.id, kind: 'ticket' })}
        <label>Galibiyet primi (€)<input id="club-premium" type="number" min="0" max="25000" value="${state.premium ?? 0}"></label>
        ${button('chair', 'Primi kaydet', { id: club.id, kind: 'premium' })}
        ${partners.length ? `<label>Alt takım<select id="club-affiliate">${partners.map(item => option(item.id, item.name, item.id === state.affiliate)).join('')}</select></label> ${selectedEntityLink('club', 'club-affiliate')}
          ${button('chair', 'Alt takım anlaşması · €15.000', { id: club.id, kind: 'affiliate' })}` : ''}
        ${state.affiliate && loans.length ? `<label>Kiralanacak genç oyuncu<select id="club-loan">${loans.map(player => option(player.id, player.name)).join('')}</select></label> ${selectedEntityLink('player', 'club-loan')}
          ${button('affiliate-loan', 'Alt takıma kirala', { id: club.id })}` : ''}
      </div></details><details class="management-details"><summary>Kulüp sponsorluğu</summary>
      ${Object.entries(clubSponsorSlots).map(([slot, label]) => `<details class="management-details"><summary>${label}</summary>
        ${sponsorsSection(world, career, club, 'club', slot)}</details>`).join('')}</details>` : ''}`;
}

export function offeringSummary(quote) {
  if (!quote) return '<p>Bu oranla halka arz yapılamıyor.</p>';
  return `<dl>${stat('Şirket değerlemesi', money(quote.valuation))}
    ${stat('Brüt sermaye', money(quote.gross))}${stat('Halka arz maliyeti', money(quote.fee))}
    ${stat('Ajans kasasına geçecek', money(quote.net))}${stat('Ajansın kalan hissesi', `%${quote.retained}`)}</dl>`;
}

function companyCard(company) {
  const ownership = companyOwnership(company);
  const ipo = company.offering;
  const quote = companyOffering(company, 20);
  return `<div><strong>${escapeHtml(company.name)}</strong>
    <small>Seviye ${company.level} · Değer ${money(company.valuation)}</small>
    <small>Ajansın payı %${ownership} · Hisse değeri ${money(companyStakeValue(company))}</small></div>
    ${controls(button('company-grow', 'Yatırımı artır', { id: company.id }) + button('company-sell', ownership === 100
      ? 'Şirketi sat' : 'Ajansın hisselerini sat', { id: company.id }))}
    ${ipo ? `<p>Halka açık %${ipo.share} · ${ipo.year} · H${ipo.week} · Toplanan net sermaye ${money(ipo.net)}</p>`
      : `<details class="management-details"><summary>Halka arz başvurusu</summary>
       <label class="inline-field">Halka arz edilecek hisse
         <select id="company-share-${company.id}" data-company-share="${company.id}">
           ${offeringShares.map(share => option(share, `%${share}`, share === 20)).join('')}</select>
       </label>
       <div id="company-quote-${company.id}">${offeringSummary(quote)}</div>
       ${button('company-offer', 'Onayla ve halka arz et', { id: company.id, disabled: !quote || quote.net <= 0 })}
       </details>`}`;
}

export function scoutAssignmentSummary(terms) {
  return terms ? `${terms.weeks} hafta · Görev gideri ${money(terms.fee)} · En çok ${terms.limit} oyuncu` : '';
}

function scoutOffice(world, career) {
  const scouts = employedScouts(world, career);
  const defaultNation = world.nats.find(item => item.kisa === 'TUR')?.id ?? world.nats.find(item => item.id > 0)?.id;
  const countryName = id => escapeHtml(world.nats.find(item => item.id === id)?.name);
  const team = list(scouts.map(scout => {
    const preferred = world.nats.find(item => item.kita === scout.region && item.id > 0)?.id ?? defaultNation;
    const terms = scoutAssignmentTerms(world, scout, preferred);
    return `<strong>${escapeHtml(scout.name)}</strong>
      <small>Kalite ${scout.quality} · ${scoutRegions[scout.region]} · ${money(scout.weekly)}/hafta</small>
      ${scout.task ? `<p>${countryName(scout.task.nation)} · ${Math.max(0, scout.task.due - turn(career))} hafta kaldı</p>`
        : `<label class="inline-field">Görev ülkesi<select data-scout-country="${scout.id}" id="scout-country-${scout.id}">${countryOptions(world, preferred)}</select></label>
          <small id="scout-terms-${scout.id}">${scoutAssignmentSummary(terms)}</small>`}
      ${controls(button('scout-assign', 'Göreve gönder', { id: scout.id, disabled: !!scout.task })
        + button('scout-release', 'Görevden çıkar', { id: scout.id, disabled: !!scout.task }))}`;
  }), 'Henüz işe alınmış gözlemci yok.');
  const candidates = list(scoutCandidates(world, career).map(scout =>
    `<strong>${escapeHtml(scout.name)}</strong>
    <small>Kalite ${scout.quality} · ${scoutRegions[scout.region]} · ${money(scout.weekly)}/hafta</small>
    ${button('scout-hire', `İşe al · ${money(scout.fee)}`, { id: scout.id, disabled: scouts.length >= career.scout || career.cash < scout.fee })}`),
    'Yeni adaylar dört haftalık dönemin başında gelir.');
  const reports = list((career.systems.scoutReports ?? []).map(report =>
    `<details class="management-details"><summary>${escapeHtml(report.scout)} · ${countryName(report.nation)} · ${report.year} H${report.week}</summary>
      ${list(report.results.flatMap(result => {
        const player = playerFor(world, career, result.id);
        return player ? [`${playerLink(player)} · Tahmini potansiyel ${result.low}–${result.high}
          ${button('player', 'Profili aç', { id: player.id })}`] : [];
      }), 'Bu görevde uygun oyuncu bulunamadı.')}</details>`), 'Henüz tamamlanmış gözlemci raporu yok.');
  const legacy = list(Object.entries(career.systems.scouting).map(([id, task]) =>
    `<strong>${countryName(Number(id))}</strong> · ${task.completedAt != null || task.ids?.length ? 'Rapor hazır' : 'Rapor hazırlanıyor'}
       ${controls((task.ids ?? []).map(pid => {
         const player = playerFor(world, career, pid);
         return player ? button('player', player.name, { id: pid }) : '';
       }).join(''))}`), 'Henüz ağ raporu yok.');
  return `<dl>${stat('Personel kapasitesi', `${scouts.length} / ${career.scout}`)}</dl>
    ${button('scout-up', `Gözlemci ağını geliştir · ${money(scoutCost(career.scout))}`)}
    <h3>Gözlemcilerim</h3>${team}
    <details class="management-details" ${scouts.length === 0 ? 'open' : ''}><summary>Gözlemci adayları</summary>${candidates}</details>
    <details class="management-details"><summary>Gözlemci raporları</summary>${reports}</details>
    <details class="management-details"><summary>Genel ülke taraması</summary>
      <label class="inline-field">Ülke<select id="scout-nation">${countryOptions(world, defaultNation)}</select></label>
      ${button('scout-country', 'Ülkeyi tara · €3.200')}${legacy}</details>`;
}

export function officeView(world, career) {
  const accounts = career.systems.accounts.slice(0, 10);
  const assets = Object.entries(career.holdings).reduce((total, [id, shares]) => {
    const club = clubFor(world, Number(id));
    return total + (club ? clubBudget(career, club) * shares / 10000 : 0);
  }, 0);
  const employees = officePersonnel(world, career);
  const applicants = officeCandidates(world, career);
  const staff = Object.entries(staffRoles).map(([kind, [label, hire, weekly]]) => {
    const team = employees.filter(person => person.role === kind);
    const candidates = applicants.filter(person => person.role === kind);
    return `<details class="management-details"${team.length ? ' open' : ''}><summary>${label} · ${team.length}</summary>
      ${list(team.map(person => `<strong>${escapeHtml(person.name)}</strong> · ${money(weekly)}/hafta
        ${button('staff-release', 'Görevden çıkar', { kind, id: person.id })}`), 'Bu görevde personel yok.')}
      <h3>Adaylar</h3>${list(candidates.map(person => `<strong>${escapeHtml(person.name)}</strong> · ${career.year - person.born} yaş
        ${button('staff-hire', `İşe al · ${money(hire)}`, { kind, id: person.id, disabled: career.cash < hire })}`),
        'Yeni adaylar sonraki dört haftalık dönemde gelir.')}
      </details>`;
  }).join('');
  const companies = list(career.systems.companies.map(companyCard), 'Ajansına kayıtlı şirket yok.');
  const difficulty = careerDifficulty(career);
  const level = career.systems.officeLevel ?? 0;
  const inherited = list((career.systems.successions ?? []).map(transition =>
    `${transition.year} · H${transition.week} · ${escapeHtml(transition.from)} → ${escapeHtml(transition.to)}`));
  return `<h1>Ajans yönetimi</h1><div class="dashboard">
    ${panel('Finans', `<dl>${stat('Kasa', money(career.cash))}${stat('Hisselerin tahmini nakit payı', money(assets))}</dl>`
    + list(accounts.map(row => `${row.year} · H${row.week} · Net ${money(row.closing - row.opening)}
      <small>Temsil ${money(row.salaryIncome)} · Sponsor ${money(row.sponsorIncome)} · Şirket ${money(row.companyIncome)} · Personel ${money(row.staffExpense)}</small>`)))}
    ${panel('Personel', staff)}
    ${panel('Ofis ve oyuncu sponsorluğu', `<dl>${stat('Ofis seviyesi', level)}
      ${stat('Oyuncu başına sponsor sınırı', playerSponsorLimit(career))}</dl>
      ${controls(button('sponsor-office', `Ofisi geliştir · ${money((level + 1) * 28000)}`, { kind: 'expand', disabled: level >= 5 })
        + button('sponsor-office', career.systems.autoPlayerSponsors ? 'Otomatik sponsorluğu kapat' : 'Otomatik sponsorluğu aç',
          { kind: 'auto', disabled: !career.systems.staff.negotiator }))}`)}
    ${panel('Menajer ve miras', `<dl>${stat('Aktif menajer', career.systems.agentName ?? 'Kurucu menajer')}
      ${stat('Kariyer zorluğu', difficulty.label)}</dl>
      ${controls(Object.entries(personalAssets).map(([key, [label, cost]]) => {
        const level = career.systems.personalAssets?.[key] ?? 0;
        return button('personal-asset', `${label} · Seviye ${level} · Geliştir ${money((level + 1) * cost)}`, { kind: key, disabled: level >= 5 });
      }).join(''))}
      <details class="management-details"><summary>Emekli ol ve ajansı devret</summary>
        <p>Mirasçı kasanın %${Math.round(difficulty.cash * 100)}’ini ve saygınlığın %${Math.round(difficulty.respect * 100)}’ini alır.
        Oyuncu yakınlığı ve kişisel seviyeler düşer. Başkanlıklar sona erer ve şirket hisseleri devrin dışında kalır.</p>
        <label class="inline-field">Mirasçının adı <input id="heir-name" type="text" minlength="2" maxlength="40"></label>
        <label class="inline-field"><input type="checkbox" id="confirm-heir"> Kariyeri mirasçıyla sürdür</label>
        ${button('retire-agency', 'Ajansı mirasçıya devret')}
      </details>${career.systems.successions?.length ? inherited : ''}`)}
    ${panel('Şirketler', `<label class="inline-field">Sektör<select id="company-type">${Object.entries(companyTypes)
      .map(([kind, [label, cost]]) => option(kind, `${label} · ${money(cost)}`)).join('')}</select></label>
      ${button('company-create', 'Şirket kur')}${companies}`)}
    ${panel('Gözlemci ağı', scoutOffice(world, career))}
    ${panel('Ajans sıralaması', `<p>${rivalAgencies.length} rakip ajans</p><a class="primary" href="#agencies">Ajansları karşılaştır →</a>`)}
    </div>`;
}

export function federationView(world, career, nationId) {
  const nation = world.nats.find(item => item.id === nationId);
  const state = career.systems.federations[nationId] ?? {};
  const president = federationPresidentId(career);
  const chair = president === nationId;
  const other = world.nats.find(item => item.id === president && !chair);
  const candidateElsewhere = Object.entries(career.systems.federations).some(([id, entry]) => Number(id) !== nationId && entry.candidate);
  const roster = nationalRoster(world, career, nationId);
  const { formation } = nationalLineup(roster, career, nationId);
  const shortlist = careerPlayers(world, career)
    .filter(player => playerNation(career, player) === nationId && !profile(career, player).retired)
    .sort((a, b) => profile(career, b).ability - profile(career, a).ability);
  const selected = new Set(state.squad ?? roster.map(player => player.id));
  const history = (competitionState(career).leagueHistory ?? []).flatMap(season => {
    const index = season.countries.findIndex(([id]) => Number(id) === nationId);
    return index < 0 ? [] : [{ year: season.year, position: index + 1, points: season.countries[index][1] }];
  });
  const points = competitionState(career).nationalPoints ?? {};
  const rankings = Object.entries(points).sort((a, b) => b[1] - a[1]).slice(0, 15);
  return `<h1>Federasyonlar</h1><label class="inline-field">Ülke
    <select id="federation-nation">${countryOptions(world, nationId)}</select></label>
    <div class="dashboard">
    ${panel(nation?.name ?? 'Federasyon', `<dl>${stat('Durum', chair ? 'Başkan' : state.candidate ? 'Aday' : 'Üye')}
      ${stat('Seçim nüfuzu', career.systems.influence)}${stat('Milli takım gelişim seviyesi', state.development ?? 0)}
      ${stat('Milli takım dizilişi', formation)}${stat('Ülke ligleri itibar artışı', `+${(state.reputation ?? 0).toLocaleString('tr-TR')}`)}</dl>
      <p>Seçimler 24. ve 48. haftalarda yapılır.</p>
      ${other ? `<p>${escapeHtml(other.name)} federasyonundaki görevin sürüyor.</p>` : ''}
      ${controls(button('election', '5 saygınlıkla nüfuz kazan', { kind: 'influence' })
      + (chair ? button('election', 'Federasyon başkanlığından istifa et', { kind: 'resign' })
        : state.candidate ? button('election', 'Adaylıktan çekil', { kind: 'withdraw' })
          : button('election', 'Başkanlığa aday ol', { kind: 'stand', disabled: !!other || candidateElsewhere }))
      + button('election', 'Milli takıma yatırım yap', { kind: 'develop', disabled: !chair })
      + button('election', 'Milli teknik ekibi yenile · €25.000', { kind: 'coach', disabled: !chair }))}
      ${chair ? `<label class="inline-field">Milli takım dizilişi<select id="national-formation">
      ${formationOptions(state.formation)}</select></label>
      ${button('election', 'Milli dizilişi kaydet', { kind: 'formation' })}` : ''}`)}
    ${panel('Seçim geçmişi', list(career.systems.elections.slice(0, 10).map(item =>
      `${item.year} · ${escapeHtml(item.nation)} · %${item.votes} · ${item.won ? 'Kazanıldı' : 'Kaybedildi'}`)))}
    ${chair ? panel('Federasyon sponsorluğu', sponsorsSection(world, career, nation, 'federation')) : ''}
    ${panel('Milli takım kadrosu', chair
      ? `<p>En az bir kaleci içeren 11–23 futbolcu seç.</p><div class="squad-options">
      ${shortlist.map(player => `<div class="national-pick"><input type="checkbox" aria-label="${escapeHtml(player.name)} seç" name="national-pick" value="${player.id}" ${selected.has(player.id) ? 'checked' : ''}>
        ${playerLink(player)} · ${['KL', 'DF', 'OS', 'FV'][player.poz] ?? '—'} · ${profile(career, player).ability}</div>`).join('')}
      </div>${button('national-squad', 'Milli kadroyu kaydet')}`
      : list(roster.map(player => `${playerLink(player)} · ${profile(career, player).ability}`)))}
    ${panel('Ülke sıralama geçmişi', list(history.map(item => `${item.year} · ${item.position}. sıra · ${item.points} puan`)))}
    ${panel('Milli takım sıralaması', list(rankings.map(([id, score]) =>
      `${nationLink(world.nats.find(item => item.id === Number(id)))} · ${score} puan`)))}
    </div>`;
}

export function discoveryPanel(world, career) {
  const options = (career.systems.playerDiscoveries ?? []).flatMap(discovery => {
    const player = playerFor(world, career, discovery.id);
    if (!player) return [];
    const state = profile(career, player);
    if (state.retired || state.signed) return [];
    const agency = playerAgency(career, player);
    const club = clubFor(world, state.club);
    return [`<strong>${playerLink(player)}</strong> · ${ageAt(career, player)} yaş · Tahmini potansiyel ${discovery.low}–${discovery.high}
      <small>${escapeHtml(discovery.source)} · ${discovery.year} H${discovery.week} · ${clubLink(club, club?.name ?? 'Serbest')} ·
      ${agency < 0 ? 'Ajanssız' : escapeHtml(rivalAgencies[agency].name)}</small>${button('player', 'Profili aç', { id: player.id })}`];
  }).slice(0, 6);
  return panel('Gelen futbolcu önerileri', list(options, 'Ajans ağı her dört haftada bir uygun genç oyuncuları değerlendirir.'));
}

export function agencyEventView(world, career, translations, event) {
  const player = event.player && ![12, 13, 15].includes(event.kind) && playerFor(world, career, event.player);
  const state = player && profile(career, player);
  const text = translations[`aks_m${event.kind}`] ?? 'Ajansa yeni bir karar ulaştı.';
  const signed = (amount, format = String) => (amount < 0 ? '−' : '+') + format(Math.abs(amount));
  const choice = (accept, label) => {
    const effects = eventEffects(career, event, accept);
    if (!effects) return '';
    const lines = [
      effects.cash && `Para · ${signed(effects.cash, money)}`,
      effects.respect && `Saygınlık · ${signed(effects.respect)}`,
      effects.trust && player && `Sana Bakışı · ${signed(effects.trust)} (${affinity(career, player)} → ${affinity(career, player) + effects.trust})`,
      effects.ability && state && `Gelişme · ${signed(effects.ability)} (${state.ability} → ${state.ability + effects.ability})`,
    ].filter(Boolean);
    const unaffordable = effects.cash < 0 && career.cash + effects.cash < 0;
    return `<button class="event-choice ${accept ? 'event-accept' : ''}" data-action="event-${accept ? 'yes' : 'no'}"
      data-id="${event.id}" ${unaffordable ? 'disabled' : ''}><strong>${label}</strong>
      ${lines.map(line => `<small>${line}</small>`).join('')}
      ${unaffordable ? '<small>Yetersiz bütçe</small>' : ''}</button>`;
  };
  const initials = player && player.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('tr');
  return `${player && !event.decided ? `<div class="event-player" aria-hidden="true">${escapeHtml(initials)}</div>` : ''}
    <p class="event-description">${player ? `<strong>${playerLink(player)}</strong>, ` : ''}${escapeHtml(text)}</p>`
    + (event.decided ? `<small>${escapeHtml(event.decided)}</small>` : `<div class="event-choices">
      ${choice(true, ({ 0: 'Evet, devam edelim', 6: 'Elimden geleni yapacağım' })[event.kind] ?? 'Kabul et')}
      ${choice(false, ({ 0: 'Böyle bir şey olmaz', 6: 'Bir şey olmaz' })[event.kind] ?? 'Reddet')}</div>`);
}

export function newsView(world, career, translations) {
  const events = career.systems.events.map(event => agencyEventView(world, career, translations, event));
  const sales = career.systems.transfers.map(deal => ({ ...deal, kind: 'Transfer' }));
  const loans = (career.systems.clubLoanNews ?? []).map(deal => ({ ...deal, kind: 'Kiralık' }));
  const transfers = [...sales, ...loans].sort((a, b) => b.year - a.year || b.week - a.week).slice(0, 20).map(deal => {
    const reason = deal.reason;
    return `${deal.year} · H${deal.week} · ${deal.kind} · <strong>${playerLink(playerFor(world, career, deal.pid))}</strong>
      <small>${clubLink(clubFor(world, deal.from), clubFor(world, deal.from)?.name ?? 'Boşta')} → ${clubLink(clubFor(world, deal.to))}
      · ${money(deal.fee)}${deal.weeks ? ` · ${deal.weeks} hafta` : ''}</small>
      ${reason ? `<small>${reason.wageRelief ? 'Önceki kulübü maaş yükünü azaltıyordu. ' : ''}${reason.withoutMinutes ? `Önceki kulübünde ${reason.withoutMinutes} maçtır süre alamıyordu. ` : ''}
      ${marketPositionLabels[reason.role] ?? 'Mevki'} · ${reason.vacancy ? 'Yeni kulüpte ilk 11 açığı vardı.' : `Yeni kulüpte ${reason.squadRole.toLocaleLowerCase('tr-TR')} olarak değerlendirildi.`}</small>` : ''}`;
  });
  const agencyMoves = marketActivity(world, career);
  const warnings = careerPlayers(world, career).filter(player => {
    const state = career.players[player.id];
    return state?.signed && state.representationWarning;
  }).map(player => `${playerLink(player)} · ${Math.max(0, profile(career, player).representationWarning.until - turn(career))} hafta kaldı
    ${button('player', 'İlişkiyi kontrol et', { id: player.id })}`);
  return `<h1>Haberler</h1><div class="dashboard">${discoveryPanel(world, career)}${panel('Karar bekleyen olaylar', list(events))}
    ${warnings.length ? panel('Temsil uyarıları', list(warnings)) : ''}
    ${panel('Son transferler', list(transfers))}${panel('Ajans piyasası', list(agencyMoves))}
    ${panel('Kariyer günlüğü', list(career.logs.slice(0, 20).map(log => entityText(world, career, log))))}</div>`;
}

export function cupsView(career, year = career.year, world) {
  const competitions = competitionState(career);
  const seasons = [...new Set([career.year, ...((competitions.cupHistory ?? []).map(item => item.year))])];
  const saved = (competitions.cupHistory ?? []).find(item => item.year === year);
  const source = year === career.year ? competitions.cups : saved?.cups ?? {};
  const names = new Map(world ? careerPlayers(world, career).map(player => [player.id, player.name]) : []);
  const teamLink = (national, id, label) => national
    ? nationLink(world?.nats.find(nation => nation.id === id), label)
    : clubBadgeLink(world && clubFor(world, id), label);
  const matchPlayers = (match, national) => !match.players ? '' : `<details class="management-details"><summary>Kadrolar ve maç istatistikleri</summary>
    ${match.players.map((rows, side) => `<h4>${teamLink(national, side ? match.away : match.home, side ? match.b : match.a)} · ${escapeHtml(match.formations?.[side])}</h4>
      ${list(rows.map(([id, rating, goals, assists, yellow, red, minutes, position]) => `${playerLink(names.has(id) ? { id, name: names.get(id) } : null, names.get(id) ?? 'Oyuncu')}
        <small>${minutes == null ? '' : `${minutes} dk · ${['KL', 'DF', 'OS', 'FV'][position] ?? '—'} · `}
        Puan ${(rating / 10).toFixed(1)} · Gol ${goals} · Asist ${assists} · Sarı ${yellow} · Kırmızı ${red}</small>`))}`).join('')}</details>`;
  const cups = Object.entries(source).map(([kind, cup]) => {
    const national = world?.ligs.some(item => item.tip === 3 && kind === `cup-${item.id}`);
    const winnerId = cup.rounds.at(-1)?.matches.find(match => match.winner === cup.winner)?.winnerId;
    return panel(cup.title ?? stage(kind), `${cup.winner ? `<p class="cup-celebration"><strong>🏆 Kupa töreni</strong> · ${teamLink(national, winnerId, cup.winner)}</p>` : ''}
    ${cup.tables?.length ? `<details class="management-details"><summary>Grup puan durumları</summary>
      ${cup.tables.map((rows, index) => `<h3>Grup ${String.fromCharCode(65 + index)}</h3>
      ${list(rows.map(row => `${teamLink(national, row.id, row.name)} · ${row.played} maç · ${row.points} puan`))}`).join('')}</details>` : ''}
    ${[...cup.rounds].reverse().map(round => `<details class="management-details"><summary>${round.week}. hafta${round.stage ? ` · ${escapeHtml(round.stage)}` : ''}</summary>
      ${list(round.matches.map(match => `${teamLink(national, match.a ? match.home : match.away, match.a || match.b)} <strong>${cupScore(match)}</strong> ${match.a ? teamLink(national, match.away, match.b) : ''}
        ${match.unplayed === 'walkover' ? ` · ${teamLink(national, match.winnerId, match.winner)} kazandı` : ''}
        ${match.penalties ? ` · Penaltılar ${match.shootout?.join('–') ?? ''} · ${teamLink(national, match.winnerId, match.winner)}` : ''}
        ${matchPlayers(match, national)}`), 'Takımlar bu aşamaya doğrudan katıldı.')}</details>`).join('')}`);
  });
  return `<h1>Kupalar ve sezon arşivi</h1>
    <label class="inline-field">Kupa sezonu<select id="cup-year">${seasons.map(season => option(season, season, season === year)).join('')}</select></label>
    <div class="dashboard">
    ${cups.length ? cups.join('') : panel('Fikstür', '<p>Kıtasal elemeler 7. haftada başlar.</p>')}
    ${panel('Son şampiyonlar', list(competitions.champions.map(item => `${item.year} · ${escapeHtml(item.title ?? stage(item.type))} · ${item.club
      ? teamLink(false, item.club, item.name) : nationLink(world?.nats.find(nation => nation.name === item.name), item.name)}`)))}
    </div>`;
}

export function awardsView(career) {
  const history = competitionState(career).pastStats;
  return `<h1>Sezon ödülleri</h1><div class="dashboard">${history.length ? history.map(season => {
    const awards = season.awards;
    if (!awards) return panel(`${season.year} sezonu`, list(season.best.map(item => `${playerLink(item)} · ${item.goals} gol`)));
    return panel(`${season.year} sezonu`, `<dl>${linkedStat('Yılın oyuncusu', playerLink(awards.player, awards.player?.name ?? '—'))}
      ${linkedStat('Gol kralı', awards.scoring ? `${playerLink(awards.scoring)} · ${awards.scoring.goals} gol` : '—')}
      ${linkedStat('Asist kralı', awards.assist ? `${playerLink(awards.assist)} · ${awards.assist.assists} asist` : '—')}
      ${linkedStat('Yılın genç oyuncusu', playerLink(awards.young, awards.young?.name ?? '—'))}${stat('Yılın teknik direktörü', awards.manager ?? '—')}</dl>
      <h3>Yılın 11’i</h3>${list(awards.eleven.map(player => `${['KL', 'DF', 'OS', 'FV'][player.position]} · ${playerLink(player)} · ${player.rating}`))}`);
  }).join('') : panel('Sezon arşivi', '<p>Ödüller sezon kapanışında açıklanır.</p>')}</div>`;
}
