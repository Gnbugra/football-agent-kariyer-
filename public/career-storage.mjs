let openDatabase;
export const careerBackupKey = key => `${key}:previous`;

function parseSave(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}

function database() {
  openDatabase ??= new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open('football-agent-career', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('saves');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return openDatabase;
}

export async function readLargeCareer(key) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction('saves').objectStore('saves').get(key);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      try {
        if (request.result == null) throw new Error('Career save unavailable');
        resolve(JSON.parse(request.result));
      } catch (error) {
        reject(error);
      }
    };
  });
}

export async function writeLargeCareer(key, serialized) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('saves', 'readwrite');
    const store = transaction.objectStore('saves');
    const previous = store.get(key);
    previous.onsuccess = () => {
      if (parseSave(previous.result)?.version === 1) store.put(previous.result, careerBackupKey(key));
      store.put(serialized, key);
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function recoverCareer(key, valid) {
  const local = suffix => {
    try { return parseSave(localStorage.getItem(suffix)); } catch { return null; }
  };
  const indexed = async suffix => {
    try { return await readLargeCareer(suffix); } catch { return null; }
  };
  const primary = local(key);
  if (valid(primary)) return { saved: primary, recovered: false };
  const localBackup = local(careerBackupKey(key));
  if (primary?.storage !== 'indexedDB' && valid(localBackup)) return { saved: localBackup, recovered: true };
  const large = await indexed(key);
  if (valid(large)) return { saved: large, recovered: primary?.storage !== 'indexedDB' };
  for (const backup of [await indexed(careerBackupKey(key)), localBackup]) {
    if (valid(backup)) return { saved: backup, recovered: true };
  }
  return { saved: null, recovered: false };
}

export function backUpLocalCareer(key) {
  try {
    const previous = localStorage.getItem(key);
    if (parseSave(previous)?.version === 1) localStorage.setItem(careerBackupKey(key), previous);
  } catch {
    // Keep the primary save in place if storage rejects the backup.
  }
}
