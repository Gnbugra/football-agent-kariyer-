export function federationPresidentId(career) {
  const federations = career.systems.federations;
  const id = career.systems.federationOffice;
  if (Object.hasOwn(career.systems, 'federationOffice')) return federations[id]?.president ? id : null;
  return Number(Object.keys(federations).filter(id => federations[id].president)
    .sort((a, b) => (federations[b].since ?? 0) - (federations[a].since ?? 0) || a - b)[0]) || null;
}

export function normalizeFederationOffice(career) {
  const president = federationPresidentId(career);
  career.systems.federationOffice = president;
  for (const [id, state] of Object.entries(career.systems.federations)) {
    state.president = Number(id) === president;
    if (president) state.candidate = false;
  }
  return president;
}
