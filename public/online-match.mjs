import { clubLink, selectedEntityLink } from './entity-links.mjs';
import { button, escapeHtml, option, panel } from './format.mjs';
import { tactics } from './live-match.mjs';

const key = 'football-agent-online';
const api = './api/matches';
let seat;
try {
  seat = JSON.parse(sessionStorage.getItem(key));
  if (!/^[A-Z2-9]{7}$/.test(seat?.code) || !/^[a-f0-9]{48}$/.test(seat?.token)) seat = null;
} catch {
  seat = null;
}

let snapshot;
let onlineMessage = '';
let submitting = false;
let polling = false;
let timer;
let profile;
let profileLoading = false;

async function request(path, body, token) {
  const headers = token ? { 'X-Game-Seat': token } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error ?? 'Bu web adresinde oda servisi çalışmıyor.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export function onlineView(world, offline) {
  if (offline) return '<h1>Çevrimiçi maç</h1><p>Davetli maçlar için sunucu bağlantılı web sürümünü aç.</p>';
  if (!seat || !snapshot) {
    const clubs = [...world.clubs].filter(club => club.id > 0 && club.rep >= 4)
      .sort((a, b) => b.rep - a.rep || a.name.localeCompare(b.name, 'tr'));
    const identity = profile?.signedIn ? (profile.username
      ? `<p>Oyuncu profili · <strong>${escapeHtml(profile.username)}</strong></p>${button('online-logout', 'Hesaptan çık')}`
      : `<label class="inline-field">Kalıcı kullanıcı adı <input id="online-name" autocomplete="username" minlength="3" maxlength="15" pattern="[A-Za-z0-9_]{3,15}"></label>
         <small>3–15 harf, rakam veya alt çizgi. Kullanıcı adı bir kez seçilir.</small>
         ${button('online-name', 'Kullanıcı adını kaydet')}`)
      : (profile?.providers ?? []).map(provider => `<a href="./api/auth/${provider}/start">${provider === 'apple' ? 'Apple' : 'Google'} ile giriş yap</a>`).join(' · ');
    return `<h1>Çevrimiçi maç</h1>${panel('Davetli maç',
      `${identity}
      <p>İki oyuncu aynı odada kulüp seçer. Her turda ikiniz de taktik verirsiniz. Sunucu 10 dakikalık bölümün sonucunu hesaplar.</p>
      ${seat ? '<p>Son maç durumu yükleniyor…</p>' : `<label class="inline-field">Kulüp <select id="online-club">${clubs.map(club => option(club.id, club.name)).join('')}</select></label>${selectedEntityLink('club', 'online-club')}
      <label class="inline-field"><input type="checkbox" id="online-similar"> Yalnızca benzer güçte takımlar</label>
      <div class="actions">${button('online-create', 'Oda oluştur', { disabled: submitting })}</div>
      <label class="inline-field">Davet kodu <input id="online-code" autocomplete="off" minlength="7" maxlength="7" placeholder="Oda kodu"></label>
      <div class="actions">${button('online-join', 'Odaya katıl', { disabled: submitting })}</div>`}
      <p class="dialog-status" role="status">${escapeHtml(onlineMessage)}</p>`)}`;
  }
  const { code, home, away, goals, ended, submitted, stage, results, you, forfeited } = snapshot;
  const status = forfeited ? (forfeited === you ? 'Maçtan ayrıldın.' : 'Rakip ayrıldı. Hükmen kazandın.')
    : !away ? 'Rakip bekleniyor.' : ended ? 'Maç sona erdi.'
    : submitted ? 'Kararın alındı. Rakibin taktiği bekleniyor.' : `${(stage - 1) * 10}′ · Taktik seç.`;
  return `<h1>Çevrimiçi maç</h1>${panel(`Oda ${code}`, `<p class="live-score">${clubLink(home)} ${goals[0]}–${goals[1]} ${clubLink(away, away?.name ?? 'Rakip')}</p>
    <p>${clubLink(you === 'home' ? home : away)} takımını yönetiyorsun.</p><p role="status">${status}</p>
    ${snapshot.homeUsername || snapshot.awayUsername ? `<p>${escapeHtml(snapshot.homeUsername ?? 'Misafir')} · ${escapeHtml(snapshot.awayUsername ?? 'Misafir')}</p>` : ''}
    <p class="dialog-status">${escapeHtml(onlineMessage)}</p>
    <div class="actions">${away && !ended && !submitted ? Object.entries(tactics).map(([id, [label]]) =>
      button('online-move', label, { kind: id, disabled: submitting })).join('') : ''}
    ${button('online-leave', ended ? 'Yeni oda aç' : 'Oturumu kapat', { disabled: submitting })}</div>
    ${results.length ? `<ul class="log">${[...results].reverse().map(result => `<li>${result.minute}′ · ${result.goals.join('–')}
      <small>${escapeHtml(tactics[result.tactics.home]?.[0])} / ${escapeHtml(tactics[result.tactics.away]?.[0])}</small></li>`).join('')}</ul>` : ''}`)}`;
}

function setSeat(value) {
  seat = value;
  try {
    if (seat) sessionStorage.setItem(key, JSON.stringify(seat));
    else sessionStorage.removeItem(key);
  } catch {
    // The active room still works with session storage disabled.
  }
}

export function stopOnlinePolling() {
  clearInterval(timer);
  timer = undefined;
}

export function startOnlinePolling(refresh) {
  if (!profile && !profileLoading) {
    profileLoading = true;
    request('./api/profile').then(result => {
      profile = result;
      if (location.hash === '#online') refresh();
    }).catch(() => { profile = {}; }).finally(() => { profileLoading = false; });
  }
  if (timer || !seat || snapshot?.ended) return;
  async function poll() {
    if (polling || submitting || !seat) return;
    polling = true;
    const current = seat;
    try {
      const result = await request(`${api}/${current.code}`, null, current.token);
      if (seat !== current || location.hash !== '#online') return;
      const changed = JSON.stringify(result) !== JSON.stringify(snapshot) || onlineMessage;
      snapshot = result;
      onlineMessage = '';
      if (changed) refresh();
      if (snapshot.ended) stopOnlinePolling();
    } catch (error) {
      if (seat !== current || location.hash !== '#online') return;
      onlineMessage = error.message;
      if (error.status === 404) {
        setSeat(null);
        snapshot = undefined;
        stopOnlinePolling();
      }
      refresh();
    } finally {
      polling = false;
    }
  }
  timer = setInterval(poll, 1600);
  void poll();
}

export async function onlineAction(action, values, refresh) {
  if (submitting) return;
  if (action === 'online-leave') {
    stopOnlinePolling();
    submitting = true;
    try {
      if (seat && !snapshot?.ended) await request(`${api}/${seat.code}/leave`, {}, seat.token);
      onlineMessage = '';
    } catch (error) {
      onlineMessage = error.message;
    } finally {
      setSeat(null);
      snapshot = undefined;
      submitting = false;
      if (location.hash === '#online') refresh();
    }
    return;
  }
  submitting = true;
  try {
    if (action === 'online-name') {
      const result = await request('./api/profile', { username: values.username?.trim() });
      profile = { ...profile, signedIn: true, username: result.username };
    } else if (action === 'online-logout') {
      await request('./api/profile/logout', {});
      profile = { ...profile, signedIn: false, username: null };
    } else if (action === 'online-move' && seat && snapshot) {
      snapshot = await request(`${api}/${seat.code}/move`, { tactic: values.kind, stage: snapshot.stage }, seat.token);
    } else {
      const joining = action === 'online-join';
      const code = (values.code ?? '').toUpperCase().trim();
      if (joining && !/^[A-Z2-9]{7}$/.test(code)) throw new Error('Davet kodu 7 karakter olmalı.');
      const result = await request(joining ? `${api}/${code}/join` : api, { club: Number(values.club), similar: values.similar });
      const { token, ...room } = result;
      setSeat({ code: room.code, token });
      snapshot = room;
    }
    onlineMessage = '';
  } catch (error) {
    onlineMessage = error.message;
  } finally {
    submitting = false;
    if (location.hash === '#online') {
      refresh();
      startOnlinePolling(refresh);
    }
  }
}
