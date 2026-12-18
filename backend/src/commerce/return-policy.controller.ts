import { Types } from 'mongoose';
import { BadRequestException, Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Connection } from 'mongoose';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { StaffActor } from '../auth/owner-confirmation.service';
import { MarketService } from './market.service';
import { marketCode, markets } from './markets';
import { faultyReasons, refundQuote, returnDeadline, returnPolicy, returnReasons, type ReturnReason } from './return-policy';
import { customerRefund } from './customer-order-timeline';

const steps = ['requested', 'authorised', 'received', 'inspected', 'refund_approved', 'refunded'];
const finished = ['settled', 'sandbox_refund_recorded'];

@Controller()
export class ReturnPolicyController {
  constructor(@InjectConnection() private readonly db: Connection, private readonly markets: MarketService) {}

  @Get('return-policy/:market')
  async publicPolicy(@Param('market') market: string) {
    const { windowDays, restockingPercent, returnShippingPence, waiveForFaulty, notes } = await returnPolicy(this.db, marketCode(market));
    return { windowDays, restockingPercent, returnShippingPence, waiveForFaulty, notes, currency: markets[marketCode(market)].currency, reasons: returnReasons, faultyReasons };
  }

  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get('admin/markets/:market/return-policy')
  async adminPolicy(@Req() req: { user: StaffActor }, @Param('market') market: string) {
    const code = marketCode(market);
    await this.markets.authorize(req.user, code, 'returns.manage');
    return { ...(await returnPolicy(this.db, code)), currency: markets[code].currency };
  }

  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post('admin/markets/:market/return-policy')
  async savePolicy(@Req() req: { user: StaffActor }, @Param('market') market: string, @Body() body: Record<string, unknown>) {
    const code = marketCode(market);
    await this.markets.authorize(req.user, code, 'returns.manage');
    const number = (value: unknown, label: string, min: number, max: number) => {
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new BadRequestException(`Enter ${label} between ${min} and ${max}.`);
      return parsed;
    };
    const notes = Array.isArray(body?.notes) ? body.notes.map(note => String(note ?? '').trim()).filter(Boolean) : [];
    if (notes.length > 8 || notes.some(note => note.length > 240)) throw new BadRequestException('Use up to 8 short policy points (240 characters each).');
    const policy = {
      windowDays: number(body?.windowDays, 'the return period in days', 1, 365),
      restockingPercent: number(body?.restockingPercent, 'a restocking fee percentage', 0, 50),
      returnShippingPence: number(body?.returnShippingPence, 'a return delivery charge', 0, 10_000_00),
      waiveForFaulty: body?.waiveForFaulty !== false,
      notes,
    };
    await this.db.collection('return_policies').updateOne({ marketCode: code },
      { $set: { ...policy, marketCode: code, updatedAt: new Date(), updatedBy: req.user.sub } }, { upsert: true });
    await this.db.collection('audit_logs').insertOne({ kind: 'return_policy', marketCode: code, actor: req.user.sub, action: 'return_policy_updated', createdAt: new Date(), ...policy });
    return { ...policy, marketCode: code, currency: markets[code].currency };
  }

  /** Everything the customer's Returns & refunds page needs. */
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get('account/returns')
  async customerReturns(@Req() req: { user: { sub: string } }) {
    const orders = await this.db.collection('orders').find({ customerId: req.user.sub, status: { $in: ['dispatched', 'delivered', 'fulfilled'] } },
      { projection: { reference: 1, marketCode: 1, country: 1, currency: 1, lines: 1, deliveredAt: 1, dispatchedAt: 1, updatedAt: 1, createdAt: 1, status: 1, sandbox: 1, paymentMethod: 1,
        refundVerified: 1, refundedPence: 1, refundPence: 1, sandboxRefundedPence: 1, totalPence: 1 } })
      .sort({ createdAt: -1 }).limit(50).toArray();
    const cases = await this.db.collection('order_returns').find({ customerId: req.user.sub, type: 'return' }).sort({ createdAt: -1 }).limit(100).toArray();
    const policies = new Map<string, Awaited<ReturnType<typeof returnPolicy>>>();
    for (const order of orders) {
      const code = marketCode(String(order.marketCode ?? order.country ?? 'GB'));
      if (!policies.has(code)) policies.set(code, await returnPolicy(this.db, code));
    }
    const now = Date.now();
    const eligible = orders.filter(order => ['delivered', 'fulfilled'].includes(order.status)).map(order => {
      const code = marketCode(String(order.marketCode ?? order.country ?? 'GB'));
      const policy = policies.get(code)!;
      const deadline = returnDeadline(order, policy);
      const lines = (order.lines ?? []).map((line: { productId: string; name: string; qty: number; pricePence?: number; image?: string }) => {
        const requested = cases.filter(item => item.orderId === String(order._id) && item.productId === (line as {productId:string}).productId && item.status !== 'declined')
          .reduce((sum, item) => sum + Number(item.quantity ?? 0), 0);
        return { productId: line.productId, name: line.name, image: line.image, unitPence: line.pricePence ?? 0, ordered: line.qty, remaining: Math.max(0, line.qty - requested) };
      });
      return { orderId: String(order._id), reference: order.reference, marketCode: code, currency: order.currency ?? markets[code].currency,
        deliveredAt: order.deliveredAt ?? order.dispatchedAt, returnBy: deadline, open: !!deadline && deadline.getTime() >= now && lines.some((line: { remaining: number }) => line.remaining > 0),
        sandbox: order.sandbox === true, lines };
    });
    const orderById = new Map(orders.map(order => [String(order._id), order]));
    const missing = [...new Set(cases.map(item => String(item.orderId)))].filter(id => !orderById.has(id) && Types.ObjectId.isValid(id));
    if (missing.length) for (const order of await this.db.collection('orders').find({ _id: { $in: missing.map(id => new Types.ObjectId(id)) }, customerId: req.user.sub },
      { projection: { currency: 1, sandbox: 1, paymentMethod: 1, refundVerified: 1, refundedPence: 1, refundPence: 1, sandboxRefundedPence: 1, totalPence: 1 } }).toArray())
      orderById.set(String(order._id), order);
    return {
      reasons: returnReasons, faultyReasons,
      policies: Object.fromEntries([...policies].map(([code, policy]) => [code, { windowDays: policy.windowDays, restockingPercent: policy.restockingPercent,
        returnShippingPence: policy.returnShippingPence, waiveForFaulty: policy.waiveForFaulty, notes: policy.notes, currency: markets[code as 'GB'].currency }])),
      eligible,
      cases: cases.map(item => {
        const order = orderById.get(item.orderId);
        const status = finished.includes(item.status) ? 'refunded' : item.status;
        return { _id: String(item._id), reference: item.reference, productName: item.productName, quantity: item.quantity, status,
          step: steps.indexOf(status), declined: item.status === 'declined', closed: item.status === 'closed',
          reasonCode: item.reasonCode, reason: item.reason, attachments: item.attachments ?? [], quote: item.quote,
          refundPence: item.refundPence, currency: item.currency, createdAt: item.createdAt, updatedAt: item.updatedAt,
          refund: order ? customerRefund(order) : undefined,
          disposition: item.disposition, refundMethod: order?.paymentMethod === 'card' ? 'card' : order?.paymentMethod,
          testOrder: order?.sandbox === true, refundSending: item.status === 'refund_approved' && !!item.refundProcessingStatus,
          refundFailed: item.refundProcessingStatus === 'failed', refundedAt: item.settledAt,
          timeline: ((item.timeline ?? []) as Record<string, unknown>[]).map(entry => ({ status: finished.includes(String(entry.status)) ? 'refunded' : entry.status,
            at: entry.at, note: entry.note, disposition: entry.disposition, refundPence: entry.refundPence })) };
      }),
    };
  }
}
export { faultyReasons, refundQuote, returnReasons, type ReturnReason };
