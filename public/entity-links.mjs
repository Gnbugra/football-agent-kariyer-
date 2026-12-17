import { escapeHtml } from './format.mjs';

function entityLink(kind, entity, label) {
  const name = label ?? entity?.name ?? '';
  if (!name || !Number.isSafeInteger(entity?.id) || entity.id <= 0) return escapeHtml(name);
  return `<button type="button" class="entity-link" data-action="${kind}" data-id="${entity.id}">${escapeHtml(name)}</button>`;
}

export const playerLink = (player, label) => entityLink('player', player, label);
export const clubLink = (club, label) => entityLink('club', club, label);
export const nationLink = (nation, label) => entityLink('nation', nation, label);

export function clubCrest(club, label, compact = false) {
  const uid = club?.uid;
  const external = !globalThis.footballAgentOffline && Number.isSafeInteger(uid) && uid > 0;
  const source = external ? `./assets/club_img_download/club/${uid}.png` : globalThis.footballAgentLogos?.[uid];
  const fallback = external ? ` data-fallback="./assets/images/club/${uid}.png"` : '';
  const initials = (club?.name || label || 'FA').slice(0, 2).toLocaleUpperCase('tr');
  return `<span class="crest${compact ? ' crest--inline' : ''}" aria-hidden="true">${escapeHtml(initials)}
    ${source ? `<img alt="" loading="lazy" decoding="async" src="${escapeHtml(source)}"${fallback}>` : ''}</span>`;
}

export const clubBadgeLink = (club, label) => club
  ? `<span class="club-badge-link">${clubCrest(club, label, true)}${clubLink(club, label)}</span>` : escapeHtml(label);

export function selectedEntityLink(kind, selectId, label = 'Seçilenin bilgisi') {
  return `<button type="button" class="entity-link" data-action="selected-entity" data-kind="${kind}"
    data-select="${selectId}">${escapeHtml(label)}</button>`;
}

const indexes = new WeakMap();
const wordCharacter = /[\p{L}\p{N}]/u;

function addNames(index, entities, kind) {
  for (const entity of entities) {
    const name = entity.name;
    if (!name || name.length < 4 || !(entity.id > 0)) continue;
    const previous = index.get(name);
    if (previous === null) continue;
    index.set(name, previous && (previous.id !== entity.id || previous.kind !== kind)
      ? null : { kind, id: entity.id });
  }
}

// Old logs and newspaper issues contain prose without IDs. Only link unique names.
export function entityText(world, career, value) {
  const text = String(value ?? '');
  if (!text || !world) return escapeHtml(text);
  let datasets = indexes.get(world);
  if (!datasets) indexes.set(world, datasets = new Map());
  let names = datasets.get(career.dataset);
  if (!names) {
    names = new Map();
    addNames(names, world.clubs, 'club');
    addNames(names, world[career.dataset] ?? [], 'player');
    datasets.set(career.dataset, names);
  }
  const youth = new Map();
  addNames(youth, career.systems.youth ?? [], 'player');
  const hits = [];
  for (const index of [names, youth]) {
    const other = index === names ? youth : names;
    for (const [name, entity] of index) {
      if (!entity || other.has(name)) continue;
      for (let start = text.indexOf(name); start !== -1; start = text.indexOf(name, start + name.length)) {
        const end = start + name.length;
        if (!wordCharacter.test(text[start - 1] ?? '') && !wordCharacter.test(text[end] ?? '')) {
          hits.push({ start, end, entity, name });
        }
      }
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  let result = '';
  let offset = 0;
  for (const hit of hits) {
    if (hit.start < offset) continue;
    result += escapeHtml(text.slice(offset, hit.start)) + entityLink(hit.entity.kind, hit.entity, hit.name);
    offset = hit.end;
  }
  return result + escapeHtml(text.slice(offset));
}
