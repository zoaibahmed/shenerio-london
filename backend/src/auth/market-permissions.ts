import { BadRequestException } from '@nestjs/common';

export const capabilities = {
  operations: ['orders.read','orders.update','orders.pack','orders.dispatch','orders.address','returns.manage','stock.read','stock.adjust','stock.receive','warehouse.write','shipping.read','support.read'],
  inventory: ['orders.read','orders.pack','stock.read','stock.adjust','stock.receive','shipping.read'],
  products: ['catalog.read','catalog.write','prices.write','stock.read','stock.receive','stock.adjust'],
  orders: ['orders.read','orders.update','orders.pack','orders.dispatch','orders.address','returns.request','shipping.read','transaction.order'],
  returns: ['orders.read','returns.manage','transaction.returns'],
  support: ['customers.masked','orders.read','support.read','support.write'],
  finance: ['orders.read','finance.read','finance.collect','refund.approve','payments.read'],
  marketing: ['promotions.read','promotions.write'],
  developer: ['market.status'],
} as const;
export type MarketRole = keyof typeof capabilities;
export type Capability = typeof capabilities[MarketRole][number];
export type Market = 'GB' | 'BD';
export type Assignments = Partial<Record<Market, MarketRole[]>>;
export const roles = Object.keys(capabilities) as MarketRole[];
export const codes = ['GB','BD'] as const;
export function parseAssignments(value: unknown): Assignments {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Choose valid market assignments.');
  const result: Assignments = {};
  for (const [code, selections] of Object.entries(value)) {
    if ((code !== 'GB' && code !== 'BD') || !Array.isArray(selections) || selections.length > roles.length || new Set(selections).size !== selections.length || selections.some(role => !roles.includes(role))) {
      throw new BadRequestException('Choose valid roles for each market.');
    }
    result[code] = selections;
  }
  return result;
}
export function effective(assignment: MarketRole[] = []) {
  return [...new Set(assignment.flatMap(role => [...(capabilities[role] || [])]))] as Capability[];
}
