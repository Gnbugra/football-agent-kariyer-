export const money = amount => new Intl.NumberFormat('tr-TR', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
}).format(amount);

export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function button(action, label, { id, kind, disabled = false } = {}) {
  const identity = id == null ? '' : ` data-id="${escapeHtml(id)}"`;
  const category = kind == null ? '' : ` data-kind="${escapeHtml(kind)}"`;
  return `<button data-action="${action}"${identity}${category}${disabled ? ' disabled' : ''}>${escapeHtml(label)}</button>`;
}

export const stat = (label, value) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
export const panel = (title, body) => `<section class="panel"><h2>${escapeHtml(title)}</h2>${body}</section>`;
export const option = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
