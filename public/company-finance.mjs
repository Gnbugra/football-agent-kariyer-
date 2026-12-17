import { record } from './engine.mjs';

export const offeringShares = [10, 20, 30, 40, 49];
export const companyOwnership = company => company.ownership ?? 100;
export const companyStakeValue = company => Math.round((Number(company.valuation) || 0) * companyOwnership(company) / 100);

export function companyOffering(company, share) {
  if (!company || !Number.isFinite(company.valuation) || company.valuation <= 0
      || company.offering || !offeringShares.includes(share) || companyOwnership(company) - share < 51) return null;
  const gross = Math.round(company.valuation * share / 100);
  const fee = 1000 + Math.round(gross * 0.06);
  return { share, valuation: company.valuation, gross, fee, net: gross - fee, retained: companyOwnership(company) - share };
}

export function executeCompanyOffering(career, id, share) {
  const company = career.systems.companies.find(item => item.id === id);
  if (!company) return 'Şirket bulunamadı.';
  if (company.offering) return 'Şirketin hisseleri zaten halka açık.';
  const quote = companyOffering(company, share);
  if (!quote || quote.net <= 0) return 'Bu hisse oranıyla net sermaye toplanamıyor.';
  company.ownership = quote.retained;
  company.offering = { ...quote, year: career.year, week: career.week };
  career.cash += quote.net;
  record(career, `${company.name} hisselerinin %${share}’i halka arz edildi. Ajans kasasına ${quote.net.toLocaleString('tr-TR')} € geçti.`);
  return '';
}
