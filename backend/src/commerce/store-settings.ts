import { businessIdentity } from './markets';
import { BadRequestException } from '@nestjs/common';

export const sections = ['business', 'delivery', 'payment', 'checkout', 'inventory', 'tax', 'returns', 'notifications'] as const;
export type Section = typeof sections[number];
export const notificationEvents = ['placed', 'paymentConfirmed', 'dispatched', 'trackingUpdated', 'delivered', 'cancelled', 'returnUpdated', 'refundCompleted'] as const;
export const bankSettingsCollection = 'market_bank_settings';
export function fields(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(key => !keys.includes(key))) throw new BadRequestException('Review the fields for this section.');
  return input as Record<string, unknown>;
}
export function line(input: unknown, label: string, max = 200, required = false) {
  if (typeof input !== 'string' || input.length > max || (required && !input.trim())) {
    throw new BadRequestException('Enter a valid ' + label + '.');
  }
  return input.trim();
}
export function whole(input: unknown, label: string, minimum = 0) {
  if (!Number.isSafeInteger(input) || Number(input) < minimum || Number(input) > 100_000_000) {
    throw new BadRequestException('Enter a valid ' + label + '.');
  }
  return Number(input);
}
export function toggle(input: unknown) {
  if (typeof input !== 'boolean') throw new BadRequestException('Review the on or off setting.');
  return input;
}
export function choice<T extends string>(input: unknown, values: readonly T[], label: string): T {
  if (typeof input !== 'string' || !values.includes(input as T)) throw new BadRequestException('Choose a valid ' + label + '.');
  return input as T;
}
function list<T>(input: unknown, label: string, parse: (entry: unknown) => T): T[] {
  if (!Array.isArray(input) || input.length > 50) throw new BadRequestException('Check the ' + label + ' list.');
  return input.map(parse);
}
function key(input: unknown) {
  const value = line(input, 'record ID', 64, true);
  if (!/^[a-zA-Z0-9-]+$/.test(value) || ['constructor','prototype'].includes(value)) throw new BadRequestException('This record ID contains unsupported characters.');
  return value;
}
function country(input: unknown) { return choice(input, ['GB', 'BD'] as const, 'country'); }

export function trackingLink(template: string, reference: string) {
  if (!template) return '';
  if (!template.includes('{tracking}')) throw new BadRequestException('Include {tracking} in the courier link.');
  try {
    const url = new URL(template.replaceAll('{tracking}', encodeURIComponent(reference)));
    if (url.protocol === 'https:' && !url.username && !url.password && !template.slice(8).split(/[/?#]/,1)[0].includes('{tracking}')) return url.href;
  } catch { /* Report a validation message below. */ }
  throw new BadRequestException('Enter a valid HTTPS courier link.');
}

function unique<T extends { id: string }>(items: T[]) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw new BadRequestException('Each saved row needs a unique ID.');
  return items;
}
function delivery(input: unknown) {
  const value = fields(input, ['countries', 'services', 'couriers']);
  const countries = [...new Set(list(value.countries, 'countries', country))];
  const couriers = unique(list(value.couriers, 'couriers', input => {
    const item = fields(input, ['id', 'name', 'service', 'countries', 'trackingTemplate', 'instructions', 'active']);
    const trackingTemplate = line(item.trackingTemplate, 'tracking link', 1000);
    trackingLink(trackingTemplate, 'reference');
    return {
      id: key(item.id), name: line(item.name, 'courier name', 120, true), service: line(item.service, 'courier service', 120),
      countries: [...new Set(list(item.countries, 'courier countries', country))], active: toggle(item.active),
      trackingTemplate, instructions: line(item.instructions, 'dispatch instructions', 2000),
    };
  }));
  const services = unique(list(value.services, 'shipping services', input => {
    const item = fields(input, ['id', 'name', 'country', 'active', 'estimate', 'rate', 'fee', 'min', 'max', 'freeOver', 'prefixes', 'minGrams', 'maxGrams']);
    const min = whole(item.min, 'minimum basket value');
    const max = item.max === null ? null : whole(item.max, 'maximum basket value');
    if (max !== null && max < min) throw new BadRequestException('The maximum basket value must be at least the minimum.');
    const minGrams = item.minGrams == null ? null : whole(item.minGrams, 'minimum package weight');
    const maxGrams = item.maxGrams == null ? null : whole(item.maxGrams, 'maximum package weight', 1);
    if (minGrams !== null && maxGrams !== null && maxGrams < minGrams) throw new BadRequestException('The maximum weight must be at least the minimum.');
    const prefixes = [...new Set(list(item.prefixes, 'postal code prefixes', entry => {
      const prefix = line(entry, 'postal code prefix', 12, true).replace(/\s/g, '').toUpperCase();
      if (!/^[A-Z0-9]+$/.test(prefix)) throw new BadRequestException('Use letters and numbers in postal code prefixes.');
      return prefix;
    }))];
    return {
      id: key(item.id), name: line(item.name, 'service name', 120, true), country: country(item.country),
      active: toggle(item.active), estimate: line(item.estimate, 'delivery estimate', 180),
      rate: whole(item.rate, 'delivery charge'), fee: whole(item.fee, 'delivery fee'),
      min, max, minGrams, maxGrams, freeOver: item.freeOver === null ? null : whole(item.freeOver, 'free-delivery threshold', 1),
      prefixes,
    };
  }));
  if (countries.some(code => !services.some(service => service.active && service.country === code))) {
    throw new BadRequestException('Add an active delivery service for each enabled country.');
  }
  return { countries, services, couriers };
}

export function publicHttps(input: unknown) {
  const value = line(input, 'public website URL', 500);
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port
      && /\.[a-z]{2,}$/i.test(url.hostname) && !/\.(?:localhost|local|internal|test|invalid|example)$/i.test(url.hostname)) return url.href;
  } catch { /* Return an actionable validation error below. */ }
  throw new BadRequestException('Enter a public HTTPS website address.');
}

export const defaults = {
  business: { ...businessIdentity, address: '', website: '', supportEmail: '', supportPhone: '', supportPublic:false, termsDraft: '', privacyDraft: '', shippingDraft: '' },
  delivery: { countries: [], services: [], couriers: [] },
  payment: { sandboxCard: true, codEnabled: false, countries: [], fee: 0, minimum: 0, maximum: null, defaultMethod: 'card', displayFirst:'card', bankInstructions: '' },
  checkout: { requirePhone: false, orderNotes: false, discounts: true, separateBilling: false, guestCheckout: false, accountCheckout: true, requireTerms:false },
  inventory: { lowStock: 5, locations: [] },
  tax: { vatStatus: 'unconfirmed', prices: 'unconfirmed', gbRateBasisPoints: null, shippingTax: 'unconfirmed', duties: '', invoiceDetails: '' },
  returns: { policyDraft: '', instructions: '', approvalReference: '' },
  notifications: { events: [], replyTo: '', senderName: '', senderEmail: '' },
};
export type DeliverySettings = ReturnType<typeof delivery>;
const parsers = {
  business(input: unknown) {
    const item = fields(input, Object.keys(defaults.business));
    const supportEmail=businessEmail(item.supportEmail),supportPhone=line(item.supportPhone ?? '', 'support telephone', 40);
    const supportPublic=toggle(item.supportPublic??false);
    if(supportPhone&&!/^\+?[0-9 ().-]{7,40}$/.test(supportPhone))throw new BadRequestException('Enter a valid support telephone number.');
    if(supportPublic&&!supportEmail&&!supportPhone)throw new BadRequestException('Add an approved email or phone number before showing customer support details.');
    return { legalName: line(item.legalName, 'business name'), tradingName: line(item.tradingName ?? businessIdentity.tradingName, 'trading name'), companyNumber: line(item.companyNumber ?? businessIdentity.companyNumber, 'company number'), registrationCountry: line(item.registrationCountry ?? businessIdentity.registrationCountry, 'registration country'), address: line(item.address, 'business address', 1500), website: publicHttps(item.website ?? ''), supportEmail,supportPhone,supportPublic, termsDraft: line(item.termsDraft, 'terms', 12000), privacyDraft: line(item.privacyDraft, 'privacy policy', 12000), shippingDraft:line(item.shippingDraft??'', 'shipping policy',12000) };
  },
  delivery,
  payment(input: unknown) {
    const item = fields(input, Object.keys(defaults.payment));
    const minimum = whole(item.minimum, 'minimum COD basket value');
    const maximum = item.maximum === null ? null : whole(item.maximum, 'maximum COD basket value');
    const countries = [...new Set(list(item.countries, 'payment destinations', country))];
    const codEnabled = toggle(item.codEnabled);
    const sandboxCard = toggle(item.sandboxCard);
    const defaultMethod = choice(item.defaultMethod, ['card', 'cod'] as const, 'default payment method');
    if (maximum !== null && maximum < minimum) throw new BadRequestException('The maximum COD basket value must be at least the minimum.');
    if (codEnabled && !countries.length) throw new BadRequestException('Choose a COD country first.');
    if (defaultMethod === 'cod' && !codEnabled && sandboxCard) throw new BadRequestException('Choose an enabled default payment method.');
    if (defaultMethod === 'card' && !sandboxCard && codEnabled) throw new BadRequestException('Choose Cash on Delivery as the default method.');
    const displayFirst=choice(item.displayFirst??'card',['card','cod'] as const,'payment display order');
    return { sandboxCard, codEnabled, countries, fee: whole(item.fee, 'COD fee'), minimum, maximum, defaultMethod, displayFirst, bankInstructions: line(item.bankInstructions, 'bank transfer instructions', 3000) };
  },
  checkout(input: unknown) {
    const item = fields(input, Object.keys(defaults.checkout));
    return { requirePhone: toggle(item.requirePhone), orderNotes: toggle(item.orderNotes), discounts: toggle(item.discounts), separateBilling: toggle(item.separateBilling),
      guestCheckout: item.guestCheckout === undefined ? false : toggle(item.guestCheckout),
      accountCheckout: item.accountCheckout === undefined ? true : toggle(item.accountCheckout),
      requireTerms: item.requireTerms === undefined ? false : toggle(item.requireTerms) };
  },
  inventory(input: unknown) {
    const item = fields(input, Object.keys(defaults.inventory));
    return { lowStock: whole(item.lowStock, 'low-stock threshold'), locations: unique(list(item.locations, 'dispatch locations', input => {
      const location = fields(input, ['id', 'name', 'countries', 'active']);
      return { id: key(location.id), name: line(location.name, 'location name', 120, true), countries: [...new Set(list(location.countries, 'dispatch countries', country))], active: toggle(location.active) };
    })) };
  },
  tax(input: unknown) {
    const item = fields(input, Object.keys(defaults.tax));
    const gbRateBasisPoints = item.gbRateBasisPoints === null ? null : whole(item.gbRateBasisPoints, 'tax rate');
    if (gbRateBasisPoints !== null && gbRateBasisPoints > 10_000) throw new BadRequestException('Enter a tax rate from 0 to 100%.');
    return { vatStatus: choice(item.vatStatus, ['unconfirmed', 'registered', 'not_registered'], 'VAT status'), prices: choice(item.prices, ['unconfirmed', 'inclusive', 'exclusive'], 'price treatment'),
      gbRateBasisPoints, shippingTax: choice(item.shippingTax, ['unconfirmed', 'taxable', 'not_taxable'], 'shipping tax treatment'),
      duties: line(item.duties, 'duties note', 3000), invoiceDetails: line(item.invoiceDetails, 'invoice details', 3000) };
  },
  returns(input: unknown) {
    const item = fields(input, Object.keys(defaults.returns));
    return { policyDraft: line(item.policyDraft, 'returns policy', 12000), instructions: line(item.instructions, 'return instructions', 3000), approvalReference: line(item.approvalReference, 'approval reference', 160) };
  },
  notifications(input: unknown) {
    const item = fields(input, Object.keys(defaults.notifications));
    return { events: [...new Set(list(item.events, 'notification events', event => choice(event, notificationEvents, 'notification event')))], replyTo: businessEmail(item.replyTo), senderName: line(item.senderName ?? '', 'sender display name', 120), senderEmail: businessEmail(item.senderEmail ?? '') };
  },
};
export function businessEmail(input: unknown) {
  const address = line(input, 'email address', 254);
  if (address && (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(address) || /\.(?:invalid|test|localhost)$/i.test(address))) throw new BadRequestException('Enter a valid business email address.');
  return address;
}
export type Settings = { [K in Section]: ReturnType<typeof parsers[K]> };
export function parseSetting<K extends Section>(section: K, value: unknown): Settings[K] {
  return parsers[section](value) as Settings[K];
}
