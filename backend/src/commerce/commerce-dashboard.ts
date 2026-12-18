import { BadRequestException } from '@nestjs/common';
import type { Connection } from 'mongoose';
import type { Capability } from '../auth/market-permissions';
import { marketMidnight, marketOrderFilter, markets, type Market } from './markets';
import { confirmedPaymentFilter, confirmedPaymentTime, dashboardPaymentProblem, transactionMethods, transactionPaymentStates } from './transaction-filters';

export const activeReturnStates = ['requested', 'authorised', 'received', 'inspected', 'refund_approved'];

const dayLength = 86_400_000;
const orderStates = [
  { key: 'new', states: ['pending'] },
  { key: 'processing', states: ['processing'] },
  { key: 'sent', states: ['dispatched'] },
  { key: 'delivered', states: ['delivered', 'fulfilled'] },
  { key: 'cancelled', states: ['cancelled'] },
];
const refundAmount = {
  $cond: [{ $eq: ['$refundVerified', true] }, { $max: [0, { $ifNull: ['$refundedPence', '$refundPence', 0] }] }, 0],
};

export async function commerceDashboard(
  db: Connection, code: Market, requestedDays: string | undefined, rights: Capability[], owner: boolean,
  readStock: () => Promise<{ products: { canSell: boolean; low?: boolean; available: number }[] }>,
  test = false,
) {
  const days = requestedDays === undefined ? 30 : Number(requestedDays);
  if (![7, 30, 90].includes(days)) throw new BadRequestException('Choose a 7, 30 or 90 day range.');
  const can = (capability: Capability) => owner || rights.includes(capability);
  const finance = can('finance.read');
  const orderWork = finance || can('orders.update') || can('orders.pack');
  const returns = can('returns.manage') || can('refund.approve');
  const { currency, timeZone } = markets[code];
  const end = new Date();
  const localToday = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(end);
  const firstDay = +new Date(localToday + 'T00:00:00Z') - (days - 1) * dayLength;
  const dates = Array.from({ length: days }, (_, index) => new Date(firstDay + index * dayLength).toISOString().slice(0, 10));
  const start = marketMidnight(new Date(firstDay), code);
  const withinPeriod = { $gte: start, $lte: end };
  const localDay = (date: string) => ({ $dateToString: { date, format: '%Y-%m-%d', timezone: timeZone } });
  // Business figures exclude test orders. A test store can ask for its test orders instead (never mixed).
  const scope = { ...marketOrderFilter(code), currency, sandbox: test ? true : { $ne: true } };
  const paymentFilter = test ? { sandbox: true, totalPence: { $type: 'number', $gte: 0 },
    paymentStatus: { $in: ['paid', 'sandbox_confirmed', 'sandbox_collected', 'refunded'] } } : confirmedPaymentFilter;
  const paymentTime = test ? { $ifNull: [confirmedPaymentTime, '$createdAt'] } : confirmedPaymentTime;
  const refund = test ? { $max: [0, { $ifNull: ['$sandboxRefundedPence', { $cond: [{ $eq: ['$refundVerified', true] }, { $ifNull: ['$refundedPence', '$refundPence', 0] }, 0] }] }] } : refundAmount;
  const orders = db.collection('orders');
  const [orderPeriod, paymentPeriod, paymentProblems, pendingReturns, stock] = await Promise.all([
    orderWork ? orders.aggregate([
      { $match: { ...scope, createdAt: withinPeriod } },
      { $facet: {
        daily: [{ $group: { _id: localDay('$createdAt'), count: { $sum: 1 } } }],
        states: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        recent: [{ $sort: { createdAt: -1, _id: -1 } }, { $limit: 5 },
          { $project: { reference: 1, createdAt: 1, status: 1 } }],
      } },
    ]).next() : null,
    finance ? orders.aggregate([
      { $match: { ...scope, ...paymentFilter } },
      { $set: {
        confirmedAt: paymentTime,
        refund,
      } },
      { $match: { confirmedAt: withinPeriod } },
      { $set: { net: { $subtract: ['$totalPence', '$refund'] } } },
      { $facet: {
        daily: [{ $group: { _id: localDay('$confirmedAt'), net: { $sum: '$net' }, count: { $sum: 1 }, refunded: { $sum: '$refund' } } }],
        recent: [{ $sort: { confirmedAt: -1, _id: -1 } }, { $limit: 5 },
          { $project: { reference: 1, confirmedAt: 1, totalPence: 1, refund: 1 } }],
        products: [
          { $match: { status: { $ne: 'cancelled' }, $expr: { $lt: ['$refund', '$totalPence'] } } },
          { $set: { orderId: { $toString: '$_id' } } },
          { $lookup: { from: 'order_returns', localField: 'orderId', foreignField: 'orderId',
            pipeline: [{ $match: test ? { marketCode: code, currency, sandbox: true, type: 'return', status: { $in: ['sandbox_refund_recorded', 'settled'] } }
              : { marketCode: code, currency, sandbox: false, type: 'return', status: 'settled', refundProcessingStatus: 'confirmed' } },
              { $project: { productId: 1, quantity: 1 } }], as: 'settledReturns' } },
          { $unwind: '$lines' },
          { $match: { 'lines.productId': { $type: 'string' }, 'lines.qty': { $type: 'number', $gt: 0 } } },
          { $group: { _id: { orderId: '$orderId', productId: '$lines.productId' },
            name: { $last: '$lines.name' }, quantity: { $sum: '$lines.qty' }, returns: { $first: '$settledReturns' } } },
          { $set: { units: { $max: [0, { $subtract: ['$quantity', { $sum: { $map: {
            input: '$returns', as: 'item',
            in: { $cond: [{ $eq: ['$$item.productId', '$_id.productId'] }, { $ifNull: ['$$item.quantity', 0] }, 0] },
          } } }] }] } } },
          { $group: { _id: '$_id.productId', name: { $last: '$name' }, quantity: { $sum: '$units' } } },
          { $match: { quantity: { $gt: 0 } } },
          { $sort: { quantity: -1, _id: 1 } }, { $limit: 5 },
        ],
      } },
    ]).next() : null,
    finance ? orders.countDocuments({ ...scope, paymentMethod: { $in: transactionMethods },
      paymentStatus: { $in: transactionPaymentStates }, ...dashboardPaymentProblem }) : null,
    returns ? db.collection('order_returns').countDocuments({ marketCode: code, currency, sandbox: test ? true : { $ne: true },
      type: 'return', status: { $in: activeReturnStates } }) : null,
    can('stock.read') ? readStock() : null,
  ]);
  const dailyOrders = new Map<string, number>(orderPeriod?.daily.map((day: { _id: string; count: number }) => [day._id, day.count]));
  const dailyPayments = new Map<string, { net: number; count: number; refunded: number }>(
    paymentPeriod?.daily.map((day: { _id: string; net: number; count: number; refunded: number }) => [day._id, day]),
  );
  const states = new Map<string, number>(orderPeriod?.states.map((state: { _id: string; count: number }) => [state._id, state.count]));
  const totalOrders = [...dailyOrders.values()].reduce((total, quantity) => total + quantity, 0);
  const categorized = orderStates.map(({ key, states: keys }) => ({ key, count: keys.reduce((total, key) => total + (states.get(key) ?? 0), 0) }));
  const other = totalOrders - categorized.reduce((total, row) => total + row.count, 0);
  if (other > 0) categorized.push({ key: 'other', count: other });
  const refundTotal = [...dailyPayments.values()].reduce((total, amount) => total + amount.refunded, 0);
  const netTotal = [...dailyPayments.values()].reduce((total, amount) => total + amount.net, 0);
  const paidOrders = [...dailyPayments.values()].reduce((total, amount) => total + amount.count, 0);

  return {
    code, currency, timeZone, days, from: dates[0], to: localToday, asOf: end, dataset: test ? 'test' : 'business',
    orders: orderWork ? { count: totalOrders, byStatus: categorized, recent: orderPeriod?.recent ?? [] } : null,
    finance: finance ? { netTotal, paidOrders, refundTotal, paymentProblems, products: paymentPeriod?.products ?? [], recent: paymentPeriod?.recent ?? [] } : null,
    series: dates.map(date => ({ date, ...(orderWork ? { orders: dailyOrders.get(date) ?? 0 } : {}),
      ...(finance ? { net: dailyPayments.get(date)?.net ?? 0 } : {}) })),
    stock: stock ? { products: stock.products.length, low: stock.products.filter(item => item.canSell && (item.low || item.available <= 0)).length } : null,
    pendingReturns,
  };
}
