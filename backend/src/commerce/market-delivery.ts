import { BadRequestException } from '@nestjs/common';
import { businessEmail, fields, line, publicHttps, trackingLink, whole } from './store-settings';

export type MarketCourier = { id: string; name: string; trackingTemplate: string; active: boolean; contact?:string;
  serviceType?:string; contactPerson?:string; phone?:string; email?:string; website?:string };
export type MarketServiceRate = {
  id: string; name: string; courierId: string; warehouseId: string;
  rate: number; estimate: string; prefixes: string[]; active: boolean;
  returnService?:boolean; codContracted?:boolean; maxGrams?:number|null; dimensionNotes?:string;
};
export type MarketCod = {
  enabled: boolean; courierId: string; partner: string; reconciliation: string;
  terms: string; prefixes: string[]; fee: number; minimum: number; maximum: number;
};
export type MarketDeliveryPolicy = {
  couriers: MarketCourier[];
  services: MarketServiceRate[];
  cod: MarketCod | null;
  freeDelivery: { threshold: number; basis: 'subtotal' | 'after_discount'; serviceIds: string[] } | null;
};

export const postalKey = (value = '') => value.replace(/\s/g, '').toUpperCase();
export const servesArea = (prefixes: string[], postal: string) => !prefixes.length || prefixes.some(prefix => postal.startsWith(prefix));

export function parseMarketDelivery(input: unknown, code: string, warehouseIds: string[]): MarketDeliveryPolicy {
  const data = fields(input, ['couriers', 'services', 'cod', 'freeDelivery']);
  const active = (value: unknown) => {
    if (typeof value !== 'boolean') throw new BadRequestException('Choose an enabled or disabled state.');
    return value;
  };
  const key = (value: unknown) => {
    const id = line(value, 'reference', 80, true);
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new BadRequestException('Use letters, numbers, underscores or hyphens in a reference.');
    return id;
  };
  const list = <T>(value: unknown, parse: (row: unknown) => T): T[] => {
    if (!Array.isArray(value) || value.length > 30) throw new BadRequestException('Enter up to 30 entries per list.');
    return value.map(parse);
  };
  const prefixes = (value: unknown) => [...new Set(list(value, row => {
    const prefix = postalKey(line(row, 'postal prefix', 10, true));
    if (!/^[A-Z0-9]{1,10}$/.test(prefix)) throw new BadRequestException('Use letters or numbers for postal prefixes.');
    return prefix;
  }))];
  const couriers = list(data.couriers, row => {
    const item = fields(row, ['id', 'name', 'active', 'trackingTemplate','contact','serviceType','contactPerson','phone','email','website']);
    const trackingTemplate = line(item.trackingTemplate, 'tracking URL template', 500);
    trackingLink(trackingTemplate, 'example');
    const phone=line(item.phone??'','courier phone',40);
    if(phone&&!/^\+?[0-9 ()-]{7,39}$/.test(phone))throw new BadRequestException('Enter a valid courier phone number.');
    return { id: key(item.id), name: line(item.name, 'courier name', 100, true), trackingTemplate, active: active(item.active),contact:line(item.contact??'','courier contact',160),
      serviceType:line(item.serviceType??'','service type',100),contactPerson:line(item.contactPerson??'','contact person',100),
      phone,email:businessEmail(item.email??''),website:publicHttps(item.website??'') };
  });
  const services = list(data.services, row => {
    const item = fields(row, ['id', 'name', 'courierId', 'warehouseId', 'rate', 'estimate', 'prefixes', 'active','returnService','codContracted','maxGrams','dimensionNotes']);
    const courierId = key(item.courierId), warehouseId = key(item.warehouseId);
    if (!couriers.some(courier => courier.id === courierId) || !warehouseIds.includes(warehouseId)) throw new BadRequestException('Assign each service a courier and a dispatch location in this market.');
    return { id: key(item.id), name: line(item.name, 'service name', 100, true), courierId, warehouseId,
      rate: whole(item.rate, 'delivery charge'), estimate: line(item.estimate, 'delivery estimate', 120, true),
      prefixes: prefixes(item.prefixes), active: active(item.active),
      ...(item.codContracted===undefined?{}:{codContracted:active(item.codContracted)}),
      returnService:active(item.returnService??false),maxGrams:item.maxGrams==null?null:whole(item.maxGrams,'maximum parcel weight',1),
      dimensionNotes:line(item.dimensionNotes??'','parcel dimensions',160) };
  });
  for (const records of [couriers, services]) {
    if (new Set(records.map(row => row.id)).size !== records.length) throw new BadRequestException('Each entry needs its own reference.');
  }
  let cod: MarketCod | null = null;
  if (data.cod !== null) {
    const item = fields(data.cod, ['enabled', 'courierId', 'partner', 'reconciliation', 'terms', 'prefixes', 'fee', 'minimum', 'maximum']);
    const courierId = key(item.courierId);
    if (!couriers.some(courier => courier.id === courierId)) throw new BadRequestException('Choose a COD courier in this market.');
    const minimum = whole(item.minimum, 'minimum order amount'), maximum = whole(item.maximum, 'maximum order amount', 1);
    if (maximum < minimum) throw new BadRequestException('The maximum COD amount must be at least the minimum.');
    cod = { enabled: active(item.enabled), courierId, minimum, maximum, fee: whole(item.fee, 'COD fee'),
      partner: line(item.partner, 'collection partner', 120, true), reconciliation: line(item.reconciliation, 'reconciliation policy and responsible team', 500, true),
      terms: line(item.terms, 'customer COD terms', 500, true), prefixes: prefixes(item.prefixes) };
  }
  let freeDelivery: MarketDeliveryPolicy['freeDelivery'] = null;
  if (data.freeDelivery !== null) {
    const item = fields(data.freeDelivery, ['threshold', 'basis', 'serviceIds']);
    const serviceIds = [...new Set(list(item.serviceIds, key))];
    if (code !== 'GB' || (item.basis !== 'subtotal' && item.basis !== 'after_discount') ||
        !serviceIds.length || serviceIds.some(id => !services.some(row => row.id === id))) {
      throw new BadRequestException('Choose a UK threshold basis and the eligible delivery services.');
    }
    freeDelivery = { threshold: whole(item.threshold, 'free delivery threshold', 1), basis: item.basis, serviceIds };
  }
  return { couriers, services, cod, freeDelivery };
}
