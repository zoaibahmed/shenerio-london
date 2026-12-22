import { Market, marketCode, marketOrderFilter, markets } from './markets';
import { MarketService } from './market.service';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, HttpCode, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiBearerAuth } from '@nestjs/swagger';
import { ClientSession, Connection, Types } from 'mongoose';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OwnerConfirmation, owners, StaffActor } from '../auth/owner-confirmation.service';
import { choice, fields, line, whole } from './store-settings';
import { OrderNotifications } from './order-notifications.service';
import { effective } from '../auth/market-permissions';
import { matchesGuestAccess } from './guest-orders';
import { customerOrderEvents, customerRefund } from './customer-order-timeline';
import { publicBankTransfer } from './finance.service';
import { ProviderPaymentEvents } from './payments.service';
import { activeReturnStates } from './commerce-dashboard';
import { faultyReasons, refundQuote, returnDeadline, returnPolicy, returnReasons, type ReturnReason } from './return-policy';

const transitions: Record<string, string[]> = {
  requested: ['authorise', 'decline'],
  authorised: ['receive', 'decline'],
  received: ['inspect'],
  inspected: ['approveRefund', 'close'],
  refund_approved: ['recordTestRefund'],
};
const queues: Record<string,string[]> = {
  new:['requested'], awaiting_return:['authorised'], inspection:['received'],
  pending:activeReturnStates, in_progress:activeReturnStates.filter(state=>state!=='requested'),
  refund:['inspected','refund_approved'], refund_approval:['inspected'], refund_settlement:['refund_approved'],
  completed:['settled','sandbox_refund_recorded','closed','declined'],
};
function queueFilter(queue?:string) {
  if(!queue)return {};
  if(!Object.hasOwn(queues,queue))throw new BadRequestException('Choose a valid return queue.');
  return {status:{$in:queues[queue]},...(queue==='pending'?{type:'return'}:{})};
}
type Request = { user: StaffActor };
const oid = (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid record reference.');
  return new Types.ObjectId(id);
};

@ApiBearerAuth()
@Controller()
export class ReturnsController {
  constructor(@InjectConnection() private readonly db: Connection, private readonly owner: OwnerConfirmation, private readonly markets: MarketService, private readonly notifications: OrderNotifications,private readonly payments:ProviderPaymentEvents) {}

  private permit(req: Request) {
    if (![...owners, 'STORE_MANAGER', 'ORDER_MANAGER'].includes(req.user.role)) throw new ForbiddenException();
  }

  @Get('admin/returns')
  @UseGuards(JwtAuthGuard)
  async list(@Req() req: Request, @Query('dataset') dataset: string, @Query('page') page: string,@Query('queue') queue?:string) {
    this.permit(req);
    const filter = {...(dataset === 'sandbox' && this.markets.reviewWorkspace() ? { sandbox: true } : { sandbox: { $ne: true } }),...queueFilter(queue)};
    const index = Math.min(10000, Math.max(1, Math.trunc(Number(page)) || 1));
    const returns = this.db.collection('order_returns');
    const [items, total] = await Promise.all([
      returns.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((index - 1) * 25).limit(25).toArray(),
      returns.countDocuments(filter),
    ]);
    return { items, total, page: index };
  }

  @Get('admin/markets/:market/returns')
  @UseGuards(JwtAuthGuard)
  async localReturns(@Req() req: Request, @Param('market') market: string, @Query('dataset') dataset?: string, @Query('page') page?: string,@Query('queue') queue?:string,@Query('caseId') caseId?:string) {
    const code = marketCode(market);
    const access = await this.markets.permissions(req.user);
    const financial = req.user.role === 'SUPER_ADMIN' || access[code]?.includes('finance');
    if (!financial) await this.markets.authorize(req.user, code, 'returns.manage');
    this.owner.requireFresh(req.user);
    if(caseId&&!Types.ObjectId.isValid(caseId))throw new BadRequestException('Choose a valid return.');
    const filter = { marketCode:code, ...(!this.markets.reviewWorkspace() || dataset === 'production' ? {sandbox:{$ne:true}} : dataset === 'sandbox' ? {sandbox:true} : {}),...queueFilter(queue),...(caseId?{_id:new Types.ObjectId(caseId)}:{}) };
    const index = Math.min(10000, Math.max(1, Math.trunc(Number(page) || 1)));
    const rows = this.db.collection('order_returns');
    const projection = { reference:1, orderId:1, productName:1,productId:1,warehouseId:1, quantity:1, status:1, currency:1, sandbox:1, createdAt:1, updatedAt:1, type:1, reason:1, reasonCode:1, attachments:1, quote:1, disposition:1,
      ...(financial ? {refundPence:1,settlementReference:1,refundSubmittedAt:1,refundProcessingStatus:1} : {}) };
    const [items,total] = await Promise.all([
      rows.aggregate([
        {$match:filter},{$sort:{updatedAt:-1,_id:-1}},{$skip:(index-1)*25},{$limit:25},{$project:projection},
        {$set:{orderObjectId:{$convert:{input:'$orderId',to:'objectId',onError:null,onNull:null}}}},
        {$lookup:{from:'orders',localField:'orderObjectId',foreignField:'_id',pipeline:[
          {$match:{...marketOrderFilter(code),currency:markets[code].currency}},
          {$project:{sandbox:1,customer:{$ifNull:['$deliveryAddress.name','$customerName',null]}}},
        ],as:'customerOrder'}},
        {$set:{customerName:{$first:{$map:{input:{$filter:{input:'$customerOrder',as:'order',cond:{$eq:[
          {$eq:['$$order.sandbox',true]},{$eq:['$sandbox',true]},
        ]}}},as:'order',in:'$$order.customer'}}}}},{$unset:['customerOrder','orderObjectId']},
      ]).toArray(), rows.countDocuments(filter),
    ]);
    return {items,total,page:index};
  }
  @Post('admin/markets/:market/returns/:id/submit-refund')
  @UseGuards(JwtAuthGuard)
  async submitRefund(@Req() req:Request,@Param('market') market:string,@Param('id') caseId:string,@Body() body:unknown) {
    const code=marketCode(market);
    if(req.user.role!=='SUPER_ADMIN'||code==='BD'&&!this.markets.reviewWorkspace())throw new ForbiddenException('Only the owner can send a provider refund in the available market.');
    this.owner.requireFresh(req.user);
    const {password}=fields(body,['password']);
    await this.owner.confirm(req.user,password);
    oid(caseId);
    return this.payments.submitApprovedRefund(code,caseId);
  }
  @Post('admin/markets/GB/returns/:id/check-refund')
  @UseGuards(JwtAuthGuard)
  async checkCardRefund(@Req() req:Request,@Param('id') caseId:string) {
    await this.markets.authorize(req.user,'GB','returns.manage');
    oid(caseId);
    return this.payments.reconcileApprovedRefund('GB',caseId);
  }
  @Post('admin/markets/BD/returns/:id/check-refund')
  @UseGuards(JwtAuthGuard)
  async checkBangladeshRefund(@Req() req:Request,@Param('id') caseId:string) {
    if(req.user.role!=='SUPER_ADMIN'||!this.markets.reviewWorkspace())throw new ForbiddenException('Only the owner can check an isolated Bangladesh refund.');
    this.owner.requireFresh(req.user);
    oid(caseId);
    return this.payments.reconcileApprovedRefund('BD',caseId);
  }
  @Post('admin/markets/:market/returns/:id/action')
  @UseGuards(JwtAuthGuard)
  async localAction(@Req() req: Request, @Param('market') market: string, @Param('id') id: string, @Body() body: unknown) {
    const code = marketCode(market);
    const action = (body as { action?: unknown })?.action;
    await this.markets.authorize(req.user, code, action === 'approveRefund' || action === 'recordTestRefund' ? 'refund.approve' : 'returns.manage');
    this.owner.requireFresh(req.user);
    return this.apply(req, id, body, code);
  }
  @Post('admin/markets/:market/orders/:id/returns')
  @UseGuards(JwtAuthGuard)
  async localRequest(@Req() req: Request, @Param('market') market: string, @Param('id') id: string, @Body() body: unknown) {
    const code = marketCode(market);
    const rights=effective((await this.markets.permissions(req.user))[code]);
    if(!rights.includes('returns.manage')&&!rights.includes('returns.request'))throw new ForbiddenException('You cannot start a request for this order.');
    return this.open(id, body, req.user.sub, marketOrderFilter(code));
  }

  @Post('orders/:id/returns')
  @UseGuards(JwtAuthGuard)
  request(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return this.open(id, body, req.user.sub, {customerId: req.user.sub}, true);
  }

  @Post('admin/orders/:id/returns')
  @UseGuards(JwtAuthGuard)
  staffRequest(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    this.permit(req);
    return this.open(id, body, req.user.sub);
  }

  @Post('guest-orders/access')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async guestOrder(@Body() body: unknown) {
    const { order } = await this.verifyGuest(body);
    const [requests,timelines] = await Promise.all([
      this.db.collection('order_returns').find({orderId:String(order._id)},
        {projection:{type:1,productName:1,quantity:1,status:1}}).sort({ createdAt:-1 }).limit(50).toArray(),
      customerOrderEvents(this.db,[order]),
    ]);
    const { reference, sandbox, status, paymentStatus, currency, trackingReference, trackingUrl,deliveryState,courierName,marketCode:market } = order;
    return { reference, sandbox, status, paymentStatus, currency, trackingReference, trackingUrl,deliveryState,courierName,selfDelivery:order.shipment?.courierId==='self',
      totalPence:order.totalPence,createdAt:order.createdAt,paymentMethod:order.paymentMethod,address:order.address,deliveryAddress:order.deliveryAddress,
      paymentHoldExpiresAt:order.paymentHoldExpiresAt,paymentReviewRequired:order.paymentReviewRequired===true,
      lastPaymentAttemptFailed:Boolean(order.payment?.lastAttemptFailedAt)&&order.paymentStatus!=='paid',
      bankTransfer:this.markets.reviewWorkspace()?publicBankTransfer(order):undefined,refund:customerRefund(order),
      deliveryEstimate:typeof order.shippingContract?.estimate==='string'?order.shippingContract.estimate:undefined,marketCode:market,timeline:timelines.get(String(order._id)), requests,
      lines: (order.lines || []).map(({productId,name,qty}: {productId:string;name:string;qty:number}) => ({productId,name,qty})) };
  }

  @Post('guest-orders/requests')
  @Header('Cache-Control', 'no-store')
  async guestRequest(@Body() body: unknown) {
    const { order, request } = await this.verifyGuest(body, true);
    return this.open(String(order._id), request, 'guest', {guest:true,customerId:order.customerId});
  }

  private async verifyGuest(body: unknown, hasRequest = false) {
    const data = fields(body, hasRequest ? ['reference','accessCode','request'] : ['reference','accessCode']);
    const reference = line(data.reference, 'order reference', 100, true).toUpperCase();
    const code = line(data.accessCode, 'order access code', 80, true);
    const order = await this.db.collection('orders').findOne({reference,guest:true,guestAccessVersion:1});
    if (!order || !matchesGuestAccess(order, code)) throw new NotFoundException('The order reference and access code could not be verified.');
    return {order,request:data.request};
  }

  private async audit(session: ClientSession, actor: string, orderId: string, returnId: string, action: string, reason: string, details: object = {}) {
    const createdAt = new Date();
    await this.db.collection('order_events').insertOne({ orderId, actor, action, createdAt }, { session });
    await this.db.collection('audit_logs').insertOne({ kind: 'returns', recordId: returnId, orderId, actor, action, reason, createdAt, ...details }, { session });
  }

  private async open(id: string, body: unknown, actor: string, scope: Record<string,unknown> = {}, customer = false) {
    const data = fields(body, ['productId', 'quantity', 'reason', 'type', 'reasonCode', 'attachments']);
    const type = choice(data.type, customer ? ['return'] as const : ['return', 'cancel'] as const, 'request type');
    const productId = line(data.productId, 'product reference', 60, type === 'return');
    const quantity = type === 'return' ? whole(data.quantity, 'quantity', 1) : 0;
    const reasonCode = data.reasonCode === undefined && !customer ? undefined
      : choice(data.reasonCode, Object.keys(returnReasons) as ReturnReason[], 'reason for the return');
    const reason = line(data.reason ?? '', 'reason', 500, customer && reasonCode === 'other');
    const attachmentIds = Array.isArray(data.attachments) ? data.attachments.map(String) : [];
    if (attachmentIds.length > 5 || attachmentIds.some(value => !Types.ObjectId.isValid(value))) throw new BadRequestException('Add up to 5 photos or videos.');
    if (customer && reasonCode === 'damaged' && !attachmentIds.length) throw new BadRequestException('Add at least one photo of the damage so we can help quickly.');
    const files = attachmentIds.length ? await this.db.collection('support_attachments.files')
      .find({ _id: { $in: attachmentIds.map(value => new Types.ObjectId(value)) }, 'metadata.owner': actor }).toArray() : [];
    if (files.length !== attachmentIds.length) throw new BadRequestException('One of the photos could not be found. Please add it again.');
    const attachments = files.map(file => ({ id: String(file._id), mime: file.metadata?.mime, name: file.metadata?.name }));
    const session = await this.db.startSession();
    try {
      let result: { status: string; id?: string } | undefined;
      await session.withTransaction(async () => {
        const orders = this.db.collection('orders');
        const order = await orders.findOne({ _id: oid(id), ...scope }, { session });
        if (!order) throw new NotFoundException('Order not found.');
        if (type === 'cancel' ? !['pending','processing'].includes(order.status) : !['dispatched','delivered','fulfilled'].includes(order.status)) {
          throw new BadRequestException('This request is unavailable for the current order state. Contact Customer Care if you need help.');
        }
        const returns = this.db.collection('order_returns');
        const cases = await returns.find({ orderId: id, status: { $ne: 'declined' }, type }, { session }).toArray();
        const item = (order.lines || []).find((entry: { productId: string; name: string; qty: number; pricePence?: number }) => entry.productId === productId);
        if (type === 'return' && (!item || quantity + cases.filter(row => row.productId === productId).reduce((sum, row) => sum + row.quantity, 0) > item.qty)) {
          throw new BadRequestException('The requested quantity exceeds the remaining units on the order.');
        }
        if (type === 'cancel' && cases.length) throw new BadRequestException('A cancellation request already exists.');
        const market = marketCode(String(order.marketCode || order.country || 'GB'));
        const policy = await returnPolicy(this.db, market);
        if (customer) {
          if (!['delivered', 'fulfilled'].includes(order.status)) throw new BadRequestException('You can ask for a return once your order has been delivered.');
          const deadline = returnDeadline(order, policy);
          if (deadline && deadline.getTime() < Date.now()) throw new BadRequestException(`The ${policy.windowDays}-day return period for this order has ended. Contact Customer Care if you need help.`);
        }
        const quote = type === 'return' && item ? { ...refundQuote(policy, Number(item.pricePence ?? 0), quantity, reasonCode), windowDays: policy.windowDays,
          restockingPercent: policy.restockingPercent, faulty: reasonCode ? faultyReasons.includes(reasonCode) : false } : undefined;
        // Touch the order to serialize competing requests for overlapping items.
        await orders.updateOne({ _id: order._id }, { $inc: { returnRevision: 1 } }, { session });
        const now = new Date();
        const created = await returns.insertOne({ orderId: id, reference: order.reference, customerId: order.customerId,
          productId, productName: item?.name ?? '', quantity, type, reason: reason || (reasonCode ? returnReasons[reasonCode] : ''), reasonCode, attachments, quote, marketCode: order.marketCode || order.country, currency: order.currency || 'GBP',
          sandbox: order.sandbox === true, status: 'requested', createdAt: now, updatedAt: now,
        }, { session });
        await this.audit(session, actor, id, String(created.insertedId), type + '_requested', reason || (reasonCode ? returnReasons[reasonCode] : type), {marketCode:order.marketCode || order.country});
        if(type==='return')await this.notifications.enqueue(order,'returnUpdated',session,String(created.insertedId)+':requested');
        result = { id: String(created.insertedId), status: 'requested' };
      });
      return result;
    } finally { await session.endSession(); }
  }

  @Post('admin/returns/:id/action')
  async act(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    this.permit(req);
    return this.apply(req, id, body);
  }

  private async apply(req: Request, id: string, body: unknown, code?: Market) {
    const data = fields(body, ['action','reason','note','disposition','amountPence','reference','password','reimbursedOn']);
    const note = data.note === undefined || data.note === '' ? undefined : line(data.note, 'note for the customer', 500, true);
    const action = choice(data.action, ['authorise','decline','receive','inspect','close','approveRefund','recordTestRefund'], 'action');
    const reason = line(data.reason, 'action reason', 500, true);
    if (!code && ['approveRefund','recordTestRefund'].includes(action)) await this.owner.confirm(req.user, data.password);
    const session = await this.db.startSession();
    try {
      let result: { status: string; id?: string } | undefined;
      await session.withTransaction(async () => {
        const cases = this.db.collection('order_returns');
        const item = await cases.findOne({ _id: oid(id), ...(code ? {marketCode:code} : {}) }, { session });
        if (!item) throw new NotFoundException('Return case not found.');
        const orders = this.db.collection('orders');
        const order = await orders.findOne({ _id: oid(item.orderId), ...(code ? marketOrderFilter(code) : {}) }, { session });
        if (!order) throw new NotFoundException('Order not found.');
        const allowed = item.type === 'cancel' ? item.status === 'requested' ? ['decline','close'] : [] : transitions[item.status] || [];
        if (code && action === 'approveRefund' && (order.sandbox !== true||order.paymentMethod==='card') && req.user.role !== 'SUPER_ADMIN') throw new ForbiddenException('Stripe and production refunds require owner approval.');
        if (!allowed.includes(action)) throw new BadRequestException('This action is unavailable for the current request state.');
        const now = new Date();
        const states = { authorise: 'authorised', decline: 'declined', receive: 'received', inspect: 'inspected', close: 'closed', approveRefund: 'refund_approved', recordTestRefund: 'sandbox_refund_recorded' };
        const changes: Record<string, unknown> = { updatedAt: now, status: states[action] };
        if (item.type === 'cancel' && action === 'close' && order.status !== 'cancelled') throw new BadRequestException('Cancel the order from Orders before closing this request.');
        if(action==='receive'&&order.inventoryScheme==='market-lots') {
          const warehouse=await this.db.collection('market_warehouses').updateOne({marketCode:order.marketCode,code:order.warehouseId,active:true,returnsEnabled:{$ne:false}},{$inc:{receivingVersion:1}},{session});
          if(!warehouse.matchedCount)throw new BadRequestException('The original warehouse must accept returns before you can record receipt.');
          await this.markets.receiveReturn(order as never,item as never,session,req.user.sub,reason);
        }
        if (action === 'inspect') {
          const disposition = choice(data.disposition, ['quarantine', 'damaged', 'sellable'], 'inventory disposition');
          const product = await this.db.collection('products').findOne({ _id: oid(item.productId) }, { session });
          if (disposition === 'sellable' && (!product || product.deletedAt || product.status === 'archived')) throw new BadRequestException('Archived or missing products cannot return to sellable stock.');
          if (order.inventoryScheme === 'market-lots') await this.markets.inspectReturn(order as never, item as never, disposition, session,req.user.sub,reason);
          else if (product) await this.db.collection('products').updateOne({ _id: product._id }, { $inc: { [disposition === 'sellable' ? 'stock' : disposition]: item.quantity } }, { session });
          changes.disposition = disposition;
          if(order.inventoryScheme!=='market-lots')await this.db.collection('inventory_events').insertOne({ productId: item.productId, orderId: item.orderId, delta: disposition === 'sellable' ? item.quantity : 0, units: item.quantity, disposition, reason, actor: req.user.sub, createdAt: now }, { session });
        }
        if (action === 'approveRefund') {
          const amount = whole(data.amountPence, 'refund amount', 1);
          if (!['paid','sandbox_confirmed','sandbox_collected'].includes(order.paymentStatus)) throw new BadRequestException('No confirmed payment is available to refund.');
          const authorised = Number(order.returnRefundApprovedPence || 0);
          const refunded=order.sandbox?order.sandboxRefundedPence:order.refundedPence??order.refundPence;
          const available = Math.max(0, order.totalPence - Number(refunded??0) - authorised);
          if (amount > available) throw new BadRequestException('The refund exceeds the remaining confirmed order total.');
          await orders.updateOne({ _id: order._id }, { $inc: { returnRefundApprovedPence: amount } }, { session });
          changes.refundPence = amount;
        }
        if (action === 'recordTestRefund') {
          if (order.paymentMethod==='card'||order.sandbox !== true || !this.markets.reviewWorkspace()) throw new BadRequestException('Use the recorded payment provider to settle this refund.');
          changes.settlementReference = line(data.reference, 'sandbox settlement reference', 120, true);
          if(data.amountPence!==undefined&&data.amountPence!==item.refundPence)throw new BadRequestException('Enter the approved refund amount.');
          if(data.reimbursedOn!==undefined){
            const text=line(data.reimbursedOn,'reimbursement date',10,true),date=new Date(text+'T00:00:00Z');
            const today=new Intl.DateTimeFormat('en-CA',{dateStyle:'short',timeZone:order.marketCode==='BD'?'Asia/Dhaka':'Europe/London'}).format(now);
            const orderDate=new Intl.DateTimeFormat('en-CA',{dateStyle:'short',timeZone:order.marketCode==='BD'?'Asia/Dhaka':'Europe/London'}).format(new Date(order.createdAt));
            if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==text||text<orderDate||text>today)throw new BadRequestException('Enter the reimbursement date from the order date through today.');
            changes.reimbursedOn=text;
          }
          if(!Number.isSafeInteger(item.refundPence)||item.refundPence<1||(order.sandboxRefundedPence??0)+item.refundPence>order.totalPence)
            throw new BadRequestException('The refund exceeds the remaining test payment.');
          try{
            await this.db.collection<{_id:string;orderId:string;amountMinor:number;createdAt:Date}>('finance_receipts').insertOne({_id:JSON.stringify([order.marketCode??order.country,'refund','test',String(changes.settlementReference).toUpperCase()]),
              orderId:item.orderId,amountMinor:item.refundPence,createdAt:now},{session});
          }catch(error){
            if((error as {code?:number}).code===11000)throw new BadRequestException('This reimbursement receipt has already been used.');
            throw error;
          }
          changes.refundProcessingStatus='confirmed';
          changes.settledAt=now;
          await orders.updateOne({ _id: order._id }, { $inc: { sandboxRefundedPence: item.refundPence,returnRefundApprovedPence:-Math.min(order.returnRefundApprovedPence??0,item.refundPence) } }, { session });
          await this.notifications.enqueue(order, 'refundCompleted', session, id);
        }
        const entry: Record<string, unknown> = { status: states[action], at: now };
        if (note) entry.note = note;
        if (changes.disposition) entry.disposition = changes.disposition;
        if (changes.refundPence !== undefined) entry.refundPence = changes.refundPence;
        await cases.updateOne({ _id: item._id }, { $set: changes, $push: { timeline: entry } } as never, { session });
        await this.audit(session, req.user.sub, item.orderId, id, 'return_' + states[action], reason, { marketCode:order.marketCode || order.country, previous: item.status, next: changes.status });
        if(item.type==='return'&&['authorise','decline','receive','close'].includes(action))
          await this.notifications.enqueue(order,'returnUpdated',session,id+':'+states[action]);
        result = { status: states[action] };
      });
      return result;
    } finally { await session.endSession(); }
  }
}
