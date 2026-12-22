import { Connection } from 'mongoose';

export function customerRefund(order:Record<string,unknown>) {
  const sandbox=order.sandbox===true;
  const amount=sandbox?order.sandboxRefundedPence:order.refundVerified===true?order.refundedPence??order.refundPence:undefined;
  if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<1||!['GBP','BDT'].includes(String(order.currency)))return undefined;
  return {amount,currency:String(order.currency),full:typeof order.totalPence==='number'&&amount>=order.totalPence,sandbox};
}

const orderStatuses: Record<string, string> = {
  order_processing: 'preparing', order_packed:'packed', order_dispatched: 'handed_to_courier',
  order_delivered: 'delivered', order_cancelled: 'cancelled', payment_hold_expired: 'cancelled',
  verified_provider_payment_paid: 'payment_confirmed', sandbox_cod_collection_recorded: 'payment_confirmed',
  verified_provider_payment_failed:'payment_failed', payment_after_stock_hold_review_required:'payment_review',
  card_attempt_failed:'payment_failed',shipping_information_updated:'shipping_information',
  bank_transfer_confirmed:'payment_confirmed',
};
const carrierStatuses = new Set(['in_transit','out_for_delivery','attempted','failed','lost','damaged','delayed','refused','returned_to_sender','delivered']);

export async function customerOrderEvents(db: Connection, orders: Record<string, any>[]) {
  const ids = orders.map(order => String(order._id));
  const rows = ids.length ? await db.collection('order_events').find({
    orderId: { $in: ids },
    action: { $in: [...Object.keys(orderStatuses), ...Array.from(carrierStatuses, status => 'delivery_'+status)] },
  }, { projection: { orderId:1, action:1, createdAt:1, occurredAt:1, shipment:1 } }).sort({createdAt:1,_id:1}).toArray() : [];
  const timelines = new Map<string, {status:string;time:Date;location?:string}[]>();
  for (const order of orders) {
    const events = order.createdAt ? [{status:'placed', time:order.createdAt as Date}] : [];
    if (order.createdAt && order.paymentMethod === 'CASH_ON_DELIVERY') events.push({status:'payment_on_delivery',time:order.createdAt});
    if (order.createdAt && order.sandbox === true && order.paymentMethod === 'sandbox' && order.paymentStatus === 'sandbox_confirmed') {
      events.push({status:'payment_confirmed',time:order.createdAt});
    }
    timelines.set(String(order._id), events);
  }
  for (const row of rows) {
    const events = timelines.get(row.orderId);
    if (!events || !row.createdAt) continue;
    // The store's own deliveries go straight out for delivery, with no courier handover.
    const status = row.action==='order_dispatched'&&row.shipment?.status==='out_for_delivery' ? 'out_for_delivery' : orderStatuses[row.action] ?? row.action.slice('delivery_'.length);
    const location = row.shipment?.location;
    events.push({ status, time:row.occurredAt??row.createdAt, ...(typeof location === 'string' && location ? {location} : {}) });
  }
  for(const items of timelines.values())items.sort((a,b)=>+a.time-+b.time);
  return timelines;
}
