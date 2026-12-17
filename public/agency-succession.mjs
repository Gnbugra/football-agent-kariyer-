import { record } from './engine.mjs';

export const difficultyLevels = {
  normal: { label: 'Normal', cash: 0.65, respect: 0.65, trust: 0.83, assets: 1 },
  hard: { label: 'Zor', cash: 0.40, respect: 0.40, trust: 0.70, assets: 2 },
};

export const personalAssets = {
  home: ['Ev', 24000], car: ['Araba', 14000], education: ['Eğitim', 18000],
};

export const careerDifficulty = career => difficultyLevels[career.systems.difficulty] ?? difficultyLevels.normal;

export function upgradePersonalAsset(career, type) {
  if (!Object.hasOwn(personalAssets, type)) return 'Geçersiz kişisel yatırım.';
  const [label, base] = personalAssets[type];
  const assets = career.systems.personalAssets ??= {};
  const level = assets[type] ?? 0;
  if (level >= 5) return 'En yüksek seviyeye ulaştın.';
  const cost = (level + 1) * base;
  if (career.cash < cost) return 'Bu yatırım için ajans kasası yetersiz.';
  career.cash -= cost;
  assets[type] = level + 1;
  if (type !== 'education') career.respect++;
  record(career, `${label} seviyesi ${level + 1} oldu.`);
  return '';
}

export function passAgencyToHeir(career, enteredName, confirmed) {
  const name = enteredName?.trim();
  if (!name || name.length < 2 || name.length > 40 || /[\u0000-\u001F]/.test(name)) {
    return 'Mirasçının adı 2–40 karakter olmalı.';
  }
  if (!confirmed) return 'Devir koşullarını onayla.';
  const rules = careerDifficulty(career);
  const history = career.systems.successions ??= [];
  history.unshift({ from: career.systems.agentName ?? 'Kurucu menajer', to: name,
    year: career.year, week: career.week, cash: career.cash, respect: career.respect });
  career.systems.agentName = name;
  career.cash = career.cash < 0 ? career.cash : Math.floor(career.cash * rules.cash);
  career.respect = Math.floor(career.respect * rules.respect);
  career.systems.influence = Math.floor(career.systems.influence * rules.respect);
  for (const type of Object.keys(personalAssets)) {
    const assets = career.systems.personalAssets ??= {};
    assets[type] = Math.max(0, (assets[type] ?? 0) - rules.assets);
  }
  for (const state of Object.values(career.players)) {
    if (state.signed && !state.retired) state.trust = Math.floor((state.trust ?? 50) * rules.trust);
  }
  for (const [id, shares] of Object.entries(career.holdings)) {
    if (shares >= 5100) {
      career.holdings[id] = 5000;
      const state = career.systems.clubRecords[id] ??= {};
      state.chairResigned = true;
      delete state.chairSince;
      state.automaticRecruitment = false;
    }
  }
  career.systems.chairClub = null;
  career.systems.federationOffice = null;
  for (const state of Object.values(career.systems.federations)) {
    state.president = false;
    state.candidate = false;
  }
  career.systems.companies = [];
  record(career, `Ajans ${name} yönetiminde kariyerine devam ediyor.`);
  return '';
}
