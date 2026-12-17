import { chance } from './engine.mjs';
import { matchCeremony } from './live-match.mjs';

let archiveDatabase;

function connectArchive() {
  archiveDatabase ??= new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open('football-agent-archive', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('matches');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return archiveDatabase;
}

const careerKey = career => `${career.dataset}:${career.systems.seed}`;

export async function writeMatches(career, entry) {
  const matchDays = Object.entries(entry.matches);
  if (!matchDays.length) return;
  const db = await connectArchive();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('matches', 'readwrite');
    const storage = transaction.objectStore('matches');
    for (const [league, matches] of matchDays) {
      storage.put(matches, [careerKey(career), entry.year, Number(league), entry.week]);
    }
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readMatches(career, year, league) {
  const db = await connectArchive();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('matches');
    const range = IDBKeyRange.bound([careerKey(career), year, league, 1], [careerKey(career), year, league, 52]);
    const request = transaction.objectStore('matches').getAll(range);
    request.onsuccess = () => resolve(request.result.flat());
    request.onerror = () => reject(request.error);
  });
}

export function matchTimeline(match) {
  if (match.timeline) return match.timeline;
  if (match.unplayed) return [];
  const events = matchCeremony('Ev sahibi', 'Deplasman');
  const seed = match.week * 180 + match.home * 51 + match.away * 13;
  for (const [side, rows, goals] of [['home', match.homePlayers, match.homeGoals], ['away', match.awayPlayers, match.awayGoals]]) {
    let listedGoals = 0;
    for (const [index, player] of rows.entries()) {
      const minute = offset => 1 + Math.floor(chance(seed + player.id * 1.17 + index + offset) * 90);
      for (let goal = 0; goal < player.goals; goal++) {
        events.push({ minute: minute(goal), side, type: 'Gol', player: player.name, id: player.id });
        listedGoals++;
      }
      if (player.yellow) events.push({ minute: minute(17), side, type: 'Sarı kart', player: player.name, id: player.id });
      if (player.red) events.push({ minute: minute(29), side, type: 'Kırmızı kart', player: player.name, id: player.id });
    }
    while (listedGoals < goals) {
      events.push({ minute: 1 + Math.floor(chance(seed + listedGoals * 7 + (side === 'away' ? 100 : 0)) * 90),
        side, type: 'Gol' });
      listedGoals++;
    }
    if (rows.length && chance(seed + goals * 12 + rows[0].id) < 0.32) {
      events.push({ minute: 10 + Math.floor(chance(seed + rows[0].id) * 70), side, type: 'Çizgiden kurtarış' });
    }
  }
  const reviewedGoal = events.find(event => event.type === 'Gol' && chance(seed + event.minute) < 0.18);
  if (reviewedGoal) {
    events.splice(events.indexOf(reviewedGoal), 0, {
      minute: reviewedGoal.minute, side: reviewedGoal.side, type: 'VAR incelemesi',
    });
  }
  events.push({ minute: 90, type: 'Maç sonu' });
  return events.sort((a, b) => a.minute - b.minute);
}
