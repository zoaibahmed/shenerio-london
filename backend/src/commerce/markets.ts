import { BadRequestException } from '@nestjs/common';
import { hostedTestWorkspace } from '../hosted-test';

export const markets = {
  GB: { name: 'United Kingdom', currency: 'GBP', timeZone: 'Europe/London', requested: ['Credit and debit cards', 'Online payment gateway', 'Bank transfer'] },
  BD: { name: 'Bangladesh', currency: 'BDT', timeZone: 'Asia/Dhaka', requested: ['Cash on delivery', 'Cards', 'Local online payment methods'] },
} as const;
export type Market = keyof typeof markets;
export function sandboxCheckoutEnabled(databaseHost: string) {
  if (hostedTestWorkspace()) return true;
  return process.env.NODE_ENV !== 'production' && process.env.ENABLE_SANDBOX_CHECKOUT === 'true' &&
    process.env.QA_DATASET === 'true' && ['127.0.0.1','localhost'].includes(databaseHost);
}
export function validPostalCode(code: Market, value: string) {
  const compact = value.trim().replace(/\s/g,'').toUpperCase();
  return code === 'BD' ? /^[0-9]{4}$/.test(compact) : /^(?:GIR0AA|[A-Z]{1,2}[0-9][0-9A-Z]?[0-9][A-Z]{2})$/.test(compact);
}
export function marketMidnight(date: Date, code: Market) {
  const offset = new Intl.DateTimeFormat('en-GB', { timeZone: markets[code].timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(date).find(part => part.type === 'timeZoneName')?.value;
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(offset || '');
  const minutes = match ? (Number(match[2]) * 60 + Number(match[3] || 0)) * (match[1] === '-' ? -1 : 1) : 0;
  return new Date(+date - minutes * 60_000);
}
/** The courier named with the single UK delivery price, before delivery companies are added. */
export const simpleCourierId = 'market-courier';
export const marketCodes = Object.keys(markets) as Market[];
export function marketCode(value: unknown): Market {
  if (value !== 'GB' && value !== 'BD') throw new BadRequestException('Choose the United Kingdom or Bangladesh.');
  return value;
}
export function marketOrderFilter(code: Market) {
  return { $or: [{ marketCode: code }, { marketCode: { $exists: false }, country: { $in: code === 'GB' ? ['GB', 'UK'] : ['BD'] } }] };
}
export const marketRoles = ['operations', 'inventory', 'products', 'orders', 'returns', 'support', 'marketing', 'finance', 'developer'] as const;
export type MarketRole = typeof marketRoles[number];
export const opening = {
  'lumiclear-target-serum': { price: 2490, planned: 1500, expiry: '2029-05-14' },
  'lumiclear-radiance-cream': { price: 2990, planned: 2500, expiry: '2029-05-13' },
} as const;
export function openingProduct(slug: string) {
  return Object.prototype.hasOwnProperty.call(opening, slug) ? opening[slug as keyof typeof opening] : undefined;
}
export const businessIdentity = { legalName: 'SHENERIO LIMITED', tradingName: 'SHENERIO', companyNumber: '15736136', registrationCountry: 'United Kingdom' };
export const launchDependencies = [
  'Approved VAT, tax and duty rules', 'Reviewed terms, returns and cancellation policies',
  'Official support contacts and registered office address', 'Production order email and SMS sender',
  'Official brand assets and remaining publication approvals',
];
