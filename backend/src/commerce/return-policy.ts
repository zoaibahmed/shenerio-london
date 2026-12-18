import type { Connection } from 'mongoose';
import type { Market } from './markets';

export type ReturnPolicy = {
  marketCode: Market; windowDays: number; restockingPercent: number; returnShippingPence: number;
  waiveForFaulty: boolean; notes: string[]; updatedAt?: Date;
};
export const returnReasons = {
  changed_mind: 'Changed my mind',
  not_suitable: 'Not suitable for my skin',
  damaged: 'Arrived damaged or broken',
  wrong_item: 'Wrong item sent',
  not_as_described: 'Not as described',
  other: 'Other reason',
} as const;
export type ReturnReason = keyof typeof returnReasons;
/** Reasons that are the store's fault: fees can be waived and a photo is required for damage. */
export const faultyReasons: ReturnReason[] = ['damaged', 'wrong_item', 'not_as_described'];

const defaults = (marketCode: Market): ReturnPolicy => ({
  marketCode, windowDays: 14, restockingPercent: 0, returnShippingPence: 0, waiveForFaulty: true,
  notes: [
    'Return unopened items in their original packaging.',
    'Opened items can only be returned if they arrived damaged, wrong or faulty.',
    'Please include your order number in the parcel.',
  ],
});

export async function returnPolicy(db: Connection, marketCode: Market): Promise<ReturnPolicy> {
  const saved = await db.collection('return_policies').findOne({ marketCode });
  return saved ? { ...defaults(marketCode), ...(saved as unknown as Partial<ReturnPolicy>), marketCode } : defaults(marketCode);
}

/** What the customer gets back for one return line, after the store's fees. */
export function refundQuote(policy: ReturnPolicy, unitPence: number, quantity: number, reason: ReturnReason | undefined) {
  const itemsPence = Math.max(0, Math.round(unitPence * quantity));
  const waived = policy.waiveForFaulty && reason !== undefined && faultyReasons.includes(reason);
  const restockingPence = waived ? 0 : Math.round(itemsPence * policy.restockingPercent / 100);
  const shippingPence = waived ? 0 : Math.min(policy.returnShippingPence, Math.max(0, itemsPence - restockingPence));
  return { itemsPence, restockingPence, shippingPence, refundPence: Math.max(0, itemsPence - restockingPence - shippingPence), waived };
}

export function returnDeadline(order: Record<string, unknown>, policy: ReturnPolicy) {
  const from = (order.deliveredAt ?? order.dispatchedAt ?? order.updatedAt) as Date | string | undefined;
  if (!from) return undefined;
  return new Date(new Date(from).getTime() + policy.windowDays * 86_400_000);
}
