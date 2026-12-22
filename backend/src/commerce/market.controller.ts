import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req, UseGuards, BadRequestException, NotFoundException } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OwnerConfirmation, StaffActor } from '../auth/owner-confirmation.service';
import { SessionsService } from '../auth/sessions.service';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { MarketService } from './market.service';
import { canPackOrder, OrderManagementService } from './order-management.service';
import { marketCode, marketCodes, marketOrderFilter, markets, type Market } from './markets';
import { effective, parseAssignments } from '../auth/market-permissions';
import { fields, line, whole } from './store-settings';
import { CheckoutPolicyService } from './checkout-policy.service';
import { StripeSettings } from './stripe-settings.service';
import { Sslcommerz } from './sslcommerz.service';
import { OrderNotifications } from './order-notifications.service';
import { clientReviewEnabled } from '../client-review';
import { commerceDashboard } from './commerce-dashboard';

type Request = { user: StaffActor & {email:string} };
function id(value: string) {
  if (!Types.ObjectId.isValid(value)) throw new BadRequestException('Choose a valid record.');
  return new Types.ObjectId(value);
}
function promotionDraft(input:unknown) {
  const data=fields(input,['name','code','discountPercent','minimumPence','startsAt','endsAt']);
  const code=line(data.code,'promotion code',32,true).toUpperCase();
  const name=line(data.name,'promotion name',120,true);
  const discountPercent=whole(data.discountPercent,'discount percent',1);
  const minimumPence=whole(data.minimumPence,'minimum spend');
  const startsAt=new Date(line(data.startsAt,'start date',30,true));
  const endsAt=new Date(line(data.endsAt,'end date',30,true));
  if(!/^[A-Z0-9-]{1,32}$/.test(code)||discountPercent>100||!Number.isFinite(+startsAt)||!(endsAt>startsAt))throw new BadRequestException('Review the promotion code, rate and dates.');
  return {name,code,discountPercent,minimumPence,startsAt,endsAt};
}
const promotionRevision=(revision:number)=>revision===0?{$or:[{revision:0},{revision:{$exists:false}}]}:{revision};
function orderView(row: Record<string, any>, financial: boolean, dispatch=false, packingAccess=false, customerAccess=false) {
  const { _id, reference, currency, createdAt, status, paymentStatus, paymentMethod, sandbox, stockDisposition, marketCode, country, inventoryScheme, courierId, courierName, warehouseId, warehouseName, codReconciliation, events, lines, trackingReference, trackingUrl, requests, notifications } = row;
  return { _id, reference, currency, createdAt, status, paymentStatus, paymentMethod, sandbox, stockDisposition, marketCode, country, inventoryScheme, courierId, courierName, warehouseId, warehouseName, codReconciliation,
    events:dispatch?events:Array.isArray(events)?events.map(({_id,action,createdAt})=>({_id,action,createdAt})):undefined,
    trackingReference, trackingUrl,deliveryState:row.deliveryState,paymentReviewRequired:row.paymentReviewRequired,canPack:canPackOrder(row),
    packing:row.packing?{startedAt:row.packing.startedAt,completedAt:row.packing.completedAt,issue:row.packing.issue?
      (packingAccess?row.packing.issue:{type:row.packing.issue.type}):null}:undefined,
    shipment:row.shipment?{stage:row.shipment.stage,issue:row.shipment.issue?(dispatch?row.shipment.issue:{note:'Booking needs attention.'}):null,
      selfDelivery:row.shipment.courierId==='self',courierName:row.shipment.courierName,
      ...(dispatch?{courierId:row.shipment.courierId,bookingReference:row.shipment.bookingReference,trackingReference:row.shipment.trackingReference,trackingUrl:row.shipment.trackingUrl,
        handedOverAt:row.shipment.handedOverAt,labelReference:row.shipment.labelReference,pickupDate:row.shipment.pickupDate,parcel:row.shipment.parcel}: {})}:undefined,
    shippingMethod:dispatch?row.shippingMethod:undefined,shippingDescription:row.shippingDescription,
    customerLabel:(customerAccess&&(row.deliveryAddress?.name||row.customerName))||(row.guest?'Guest customer':'Customer details protected'),
    hasPayment:typeof paymentMethod==='string'&&typeof paymentStatus==='string',
    lines: Array.isArray(lines) ? lines.map(({ productId, name, qty, image, sku, pricePence }) => ({ productId, name, qty, image, sku, ...(financial ? { pricePence } : {}) })) : undefined,
    requests: Array.isArray(requests) ? requests.map(({ _id, type, status, refundPence }) => ({ _id, type, status, ...(financial ? { refundPence } : {}) })) : undefined,
    notifications,
    ...(financial ? { payment:row.payment?.provider?{provider:row.payment.provider}:undefined,totalPence: row.totalPence, subtotalPence: row.subtotalPence, discountPence: row.discountPence, shippingPence: row.shippingPence, paymentFeePence: row.paymentFeePence, taxPence: row.taxPence } : {}),
  };
}
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/markets')
export class MarketController {
  constructor(private readonly markets: MarketService, private readonly orders: OrderManagementService,
    private readonly confirmation: OwnerConfirmation, private readonly sessions: SessionsService, @InjectConnection() private readonly db: Connection,
    private readonly checkout:CheckoutPolicyService,private readonly stripe:StripeSettings,private readonly launchMail:OrderNotifications,
    private readonly sslcommerz:Sslcommerz) {}
  private orderScope(code:Market){
    return {...marketOrderFilter(code),...(this.markets.reviewWorkspace()?{}:{sandbox:{$ne:true}})};
  }

  @Get()
  async list(@Req() request: Request) {
    const access = await this.markets.permissions(request.user);
    const allowed = marketCodes.filter(code => effective(access[code]).length);
    return { markets: allowed, owner: request.user.role === 'SUPER_ADMIN', globalAccess: request.user.globalAccess === true, reviewWorkspace:this.markets.reviewWorkspace(),clientReview:clientReviewEnabled(),access,
      capabilities: Object.fromEntries(allowed.map(code => [code, effective(access[code])])) };
  }
  @Get(':market')
  async overview(@Req() request: Request, @Param('market') market: string) {
    const code = marketCode(market), access = await this.markets.permissions(request.user);
    if (!effective(access[code]).length) throw new ForbiddenException('This market is outside your assigned access.');
    const overview=await this.markets.overview(code, access[code]!, request.user.role === 'SUPER_ADMIN',request.user.sub);
    return {...overview,taxInCheckout:Boolean(overview.taxApproval&&code==='GB'&&await this.checkout.liveCardAvailable(code,await this.markets.settings(code)))};
  }
  @Get(':market/analytics')
  async analytics(@Req() request:Request,@Param('market') market:string,@Query('days') days?:string) {
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'finance.read');
    return this.markets.analytics(code,days);
  }
  @Get(':market/dashboard')
  async dashboard(@Req() request: Request, @Param('market') market: string, @Query('days') days?: string, @Query('dataset') dataset?: string) {
    const code=marketCode(market);
    const access=(await this.markets.permissions(request.user))[code] ?? [];
    const rights=effective(access);
    if (!rights.length) throw new ForbiddenException('This market is outside your assigned access.');
    if (dataset !== undefined && !['business','test'].includes(dataset)) throw new BadRequestException('Choose business or test figures.');
    // Test figures are only offered on a test store, never on the live shop.
    const test = dataset === 'test' && this.markets.reviewWorkspace();
    return commerceDashboard(this.db,code,days,rights,request.user.role === 'SUPER_ADMIN',
      () => this.markets.overview(code,['products']), test);
  }
  @Get(':market/launch-readiness')
  async launchReadiness(@Req() request: Request, @Param('market') market: string) {
    const code = marketCode(market);
    const access = await this.markets.permissions(request.user);
    if (!effective(access[code]).length) throw new ForbiddenException('This market is outside your assigned access.');
    const owner=request.user.role==='SUPER_ADMIN';
    if(code==='BD') {
      const report=await this.markets.launchReadiness(code);
      if(!owner)return report;
      const [test,live]=await Promise.all([this.sslcommerz.status('test'),this.sslcommerz.status('live')]);
      report.checks.push({
        id:'sslcommerz',title:'SSLCOMMERZ setup',state:test.verifiedAt?'sandbox':'external',
        detail:test.verifiedAt?'A sandbox notification was checked against SSLCOMMERZ.':
          live.saved?'Live credentials are staged. Merchant verification and live approval are pending.':
          'Confirm Bangladesh merchant onboarding and settlement with SSLCOMMERZ.',
        target:'Payment methods',
      });
      return report;
    }
    const [provider,settings,mail]=await Promise.all([this.stripe.status('live'),this.markets.settings(code),this.launchMail.setupStatus()]);
    const [liveCheckout,checks]=await Promise.all([this.checkout.liveCardAvailable(code,settings),this.checkout.ukActivationChecks(settings)]);
    const providerVerified=Boolean(provider.launchChecks?.approvedMerchant&&provider.launchChecks.merchant&&provider.webhookVerifiedAt);
    const report=await this.markets.launchReadiness(code,{liveCheckout,providerVerified});
    report.checks=report.checks.map(check=>check.id==='approval'&&provider.launchApproval?{...check,state:'ready',detail:'The owner recorded approval for this release and merchant.'}:check);
    report.checks.push({id:'release',title:'Production release review',state:provider.launchChecks?.releaseEvidence?'ready':'external',
      detail:provider.launchChecks?.releaseEvidence?'Release evidence is recorded.':'Record HTTPS, backup restore, monitoring, branding, and final QA evidence for this release.',target:undefined},
    {id:'launch-mail',title:'Owner inbox check',state:mail.launchDeliveryVerifiedAt?'ready':'external',
      detail:mail.launchDeliveryVerifiedAt?'The code from the order sender was confirmed in the owner inbox.':'Verify receipt from the production order sender.',target:undefined});
    return {...report,...(owner?{launchControl:{enabled:process.env.NODE_ENV==='production',canApprove:provider.launchEligible&&Object.values(checks).every(Boolean),
      approval:provider.launchApproval,canTestEmail:mail.domainVerified&&!mail.launchDeliveryVerifiedAt}}:{})};
  }

  @Post(':market/launch-control')
  async launchControl(@Req() request:Request,@Param('market') market:string,@Body() input:unknown){
    const code=marketCode(market);
    if(code!=='GB'||request.user.role!=='SUPER_ADMIN'||process.env.NODE_ENV!=='production')
      throw new ForbiddenException('Launch control is reserved for the UK owner on the authorised production site.');
    const data=fields(input,['action','password','reference','code']);
    await this.confirmation.confirmOrUseRecentVerification(request.user,data.password);
    if(data.action==='sendEmail')return this.launchMail.sendLaunchCheck(request.user);
    if(data.action==='verifyEmail')return this.launchMail.verifyLaunchCheck(request.user.sub,data.code);
    if(data.action==='pause'){await this.stripe.pauseLaunch(request.user.sub);return {paused:true};}
    if(data.action!=='approve')throw new BadRequestException('Choose a launch action.');
    const reference=line(data.reference,'approval reference',120,true);
    const [provider,settings]=await Promise.all([this.stripe.status('live'),this.markets.settings('GB')]);
    if(!provider.credentialVersion||!provider.launchEligible||!Object.values(await this.checkout.ukActivationChecks(settings)).every(Boolean))
      throw new ForbiddenException('Complete all mandatory UK checks before recording launch approval.');
    await this.stripe.approveLaunch(request.user.sub,reference,provider.credentialVersion);
    return {approved:true};
  }
  @Get(':market/inventory-history')
  async inventoryHistory(@Req() request: Request, @Param('market') market: string, @Query() query:Record<string,string>) {
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'stock.read');
    const rights=effective((await this.markets.permissions(request.user))[code]);
    return this.markets.stockHistory(code,query,{orders:rights.includes('orders.read'),returns:rights.includes('returns.manage')||rights.includes('refund.approve')});
  }
  @Get(':market/stock-batches')
  async stockBatches(@Req() request: Request, @Param('market') market: string, @Query() query:Record<string,string>) {
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'stock.read');
    return this.markets.stockBatches(code,query);
  }
  @Get(':market/products/:id/summary')
  async productSummary(@Req() request: Request, @Param('market') market: string,@Param('id') productId:string) {
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'catalog.read');
    return this.markets.productSummary(code,productId,request.user.role==='SUPER_ADMIN');
  }
  @Get(':market/orders')
  async listOrders(@Req() request: Request, @Param('market') market: string, @Query() query: Record<string,string>) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'orders.read');
    const rights=effective((await this.markets.permissions(request.user))[code]);
    const financial = request.user.role === 'SUPER_ADMIN' || rights.includes('finance.read');
    if(rights.includes('transaction.returns')&&!financial&&!rights.includes('orders.update')&&!rights.includes('orders.pack'))
      throw new ForbiddenException('Open the related order from its return case.');
    if (['online_payment','payment_review'].includes(query.tab)) await this.markets.authorize(request.user, code, 'finance.read');
    const safeQuery={...query,staff:query.staff==='mine'?request.user.sub:query.staff??''};
    const allowedQuery = financial ? safeQuery : { ...safeQuery, method:'', sort: query.sort === 'oldest' ? 'oldest' : 'newest' };
    const customerAccess=request.user.role==='SUPER_ADMIN'||rights.includes('orders.address');
    const data = await this.orders.list(allowedQuery, {...this.orderScope(code),currency:markets[code].currency}, code, false);
    return { ...data, items: data.items.map(row => orderView(row, financial||rights.includes('transaction.order')||customerAccess,false,false,customerAccess)) };
  }
  @Get(':market/dispatch')
  async dispatch(@Req() request: Request, @Param('market') market: string, @Query('id') orderId: string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'orders.dispatch');
    const order = await this.orders.detail(orderId, this.orderScope(code));
    return this.orders.deliveryChoices(code, order);
  }
  @Post(':market/orders/:id/collection')
  async collect(@Req() request: Request, @Param('market') market: string, @Param('id') orderId: string, @Body() proof: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'finance.collect');
    this.confirmation.requireFresh(request.user);
    return this.orders.collect(orderId, proof, request.user.sub, this.orderScope(code));
  }
  @Get(':market/orders/:id')
  async detail(@Req() request: Request, @Param('market') market: string, @Param('id') orderId: string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'orders.read');
    const rights = effective((await this.markets.permissions(request.user))[code]);
    if(rights.includes('transaction.returns')&&!rights.includes('transaction.order')&&!rights.includes('finance.read')&&!rights.includes('orders.update')){
      if(!await this.db.collection('order_returns').findOne({marketCode:code,orderId,type:'return'},{projection:{_id:1}}))throw new NotFoundException('No related return for this order.');
    }
    return orderView(await this.orders.detail(orderId, this.orderScope(code)),rights.includes('finance.read')||rights.includes('transaction.order')||rights.includes('transaction.returns')||rights.includes('orders.address'),rights.includes('orders.dispatch'),rights.includes('orders.pack'),rights.includes('orders.address'));
  }
  @Post(':market/orders/:id/packing')
  async pack(@Req() request:Request,@Param('market') market:string,@Param('id') orderId:string,@Body() body:unknown){
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'orders.pack');
    return this.orders.pack(code,orderId,body,request.user.sub,this.orderScope(code));
  }
  @Post(':market/orders/:id/shipment')
  async shipment(@Req() request:Request,@Param('market') market:string,@Param('id') orderId:string,@Body() body:unknown){
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'orders.dispatch');
    return this.orders.book(code,orderId,body,request.user.sub,this.orderScope(code));
  }
  @Get(':market/orders/:id/payment')
  async payment(@Req() request:Request,@Param('market') market:string,@Param('id') orderId:string){
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'finance.read');
    this.confirmation.requireFresh(request.user);
    const order=await this.db.collection('orders').findOne({...this.orderScope(code),_id:id(orderId)},{projection:{
      reference:1,createdAt:1,status:1,currency:1,totalPence:1,paymentStatus:1,paymentMethod:1,sandbox:1,codReconciliation:1,deliveredAt:1,
      'collection.reference':1,'collection.amountMinor':1,'collection.settledOn':1,'payment.provider':1,'payment.providerReference':1,
    }});
    if(!order)throw new NotFoundException('Payment record not found.');
    return order;
  }
  @Get(':market/orders/:id/customer')
  async orderCustomer(@Req() request:Request,@Param('market') market:string,@Param('id') orderId:string){
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'customers.masked');
    this.confirmation.requireFresh(request.user);
    const orders=this.db.collection('orders');
    const order=await orders.findOne({...this.orderScope(code),_id:id(orderId)},{projection:{reference:1,createdAt:1,email:1,guest:1,customerId:1,sandbox:1}});
    if(!order)throw new NotFoundException('Customer record not found.');
    const contact=String(order.email??'');
    const count=order.guest||typeof order.customerId!=='string'?1:await orders.countDocuments({...marketOrderFilter(code),customerId:order.customerId,sandbox:order.sandbox});
    return {reference:order.reference,createdAt:order.createdAt,guest:order.guest===true,maskedContact:contact?contact[0]+'•••':undefined,orderCount:count};
  }
  @Get(':market/orders/:id/delivery-address')
  async deliveryAddress(@Req() request: Request, @Param('market') market: string, @Param('id') orderId: string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'orders.address');
    this.confirmation.requireFresh(request.user);
    const order = await this.db.collection('orders').findOne({ ...this.orderScope(code), _id: id(orderId) }, { projection: { deliveryAddress: 1, billingAddress:1, address: 1, orderNote: 1, email: 1 } });
    if (!order) throw new NotFoundException('Order not found.');
    await this.db.collection('audit_logs').insertOne({ kind:'orders', action:'delivery_address_viewed', actor:request.user.sub, marketCode:code, recordId:orderId, createdAt:new Date() });
    return order;
  }
  @Get(':market/orders/:id/picking')
  async picking(@Req() request:Request,@Param('market') market:string,@Param('id') orderId:string){
    const code=marketCode(market);
    const rights=effective((await this.markets.permissions(request.user))[code]);
    if(!rights.includes('orders.dispatch')&&!rights.includes('stock.read'))throw new ForbiddenException('Warehouse or dispatch access is required.');
    const order=await this.db.collection('orders').findOne({...this.orderScope(code),_id:id(orderId)},{projection:{marketCode:1,warehouseId:1,stockDisposition:1,lines:1,warehouseName:1}});
    if(!order)throw new NotFoundException('Order not found.');
    return {warehouse:order.warehouseName,state:order.stockDisposition,items:await this.markets.picking(code,order.warehouseId,order.lines||[])};
  }
  @Patch(':market/orders/:id')
  async update(@Req() request: Request, @Param('market') market: string, @Param('id') orderId: string, @Body() body: Record<string,unknown>) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'orders.update');
    if (['dispatched','delivered'].includes(String(body?.status)) || ['courierId','warehouseId','trackingReference','trackingUrl','deliveryState','deliveryEvidence','deliveryLocation','deliveryOccurredAt'].some(key => body?.[key] !== undefined)) await this.markets.authorize(request.user, code, 'orders.dispatch');
    return this.orders.update(orderId, body, request.user.sub, this.orderScope(code));
  }
  @Get(':market/customers')
  async customers(@Req() request: Request, @Param('market') market: string, @Query('page') page?: string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'customers.masked');
    const index = Math.max(1, Math.min(10000, Math.floor(Number(page) || 1)));
    const [result] = await this.db.collection('orders').aggregate([
      { $match: { ...marketOrderFilter(code), ...(this.markets.reviewWorkspace()?{}:{sandbox:{$ne:true}}),customerId: { $type:'string' }, email:{ $type:'string' } } },
      { $sort: { createdAt:-1 } },
      { $group: { _id:'$customerId', lastOrder:{ $first:'$createdAt' }, email:{ $first:'$email' }, orders:{ $sum:1 } } },
      { $project: { _id:0, lastOrder:1, orders:1, maskedContact:{ $concat:[{ $substrCP:['$email',0,1] },'•••'] } } },
      { $sort:{lastOrder:-1} },
      { $facet: { items: [{ $skip:(index-1)*25 },{ $limit:25 }], count:[{ $count:'total' }] } },
    ]).toArray();
    return { items:result?.items || [], total:result?.count[0]?.total || 0, page:index };
  }
  @Get(':market/enquiries')
  async enquiries(@Req() request: Request, @Param('market') market: string, @Query('queue') queue?:string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'support.read');
    const rows = await this.db.collection('enquiries').find({marketCode:code,...(queue==='open'?{status:{$in:['new','open','pending']}}:{})}, { projection:{status:1,createdAt:1} }).sort({createdAt:-1,_id:-1}).limit(50).toArray();
    return { items:rows };
  }
  @Get(':market/enquiries/:id')
  async enquiry(@Req() request: Request, @Param('market') market: string, @Param('id') enquiryId: string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'support.write');
    this.confirmation.requireFresh(request.user);
    const row = await this.db.collection('enquiries').findOne({ _id:id(enquiryId),marketCode:code }, {projection:{name:1,email:1,subject:1,message:1,status:1,createdAt:1,linkedOrder:1}});
    if (!row) throw new NotFoundException('Enquiry not found.');
    await this.db.collection('audit_logs').insertOne({ kind:'support',action:'enquiry_viewed',actor:request.user.sub,marketCode:code,recordId:enquiryId,createdAt:new Date() });
    return row;
  }
  @Patch(':market/enquiries/:id/order-link')
  async linkEnquiry(@Req() request:Request,@Param('market') market:string,@Param('id') enquiryId:string,@Body() body:unknown){
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'support.write');
    this.confirmation.requireFresh(request.user);
    const data=fields(body,['reference']);
    const reference=line(data.reference,'order reference',100,true).toUpperCase();
    return this.markets.transaction(async session=>{
      const enquiries=this.db.collection('enquiries');
      const enquiry=await enquiries.findOne({_id:id(enquiryId),marketCode:code},{session});
      if(!enquiry)throw new NotFoundException('Enquiry not found.');
      const order=await this.db.collection('orders').findOne({...marketOrderFilter(code),reference,
        ...(this.markets.reviewWorkspace()?{}:{sandbox:{$ne:true}})},{session,projection:{reference:1,email:1}});
      if(!order || !enquiry.email || String(order.email).trim().toLowerCase()!==String(enquiry.email).trim().toLowerCase())throw new NotFoundException('No order matches this reference and enquiry in the selected market.');
      const linkedOrder={id:String(order._id),reference:order.reference};
      if(enquiry.linkedOrder?.id===linkedOrder.id)return {linkedOrder};
      await enquiries.updateOne({_id:enquiry._id,marketCode:code},{$set:{linkedOrder,updatedAt:new Date()}},{session});
      await this.markets.audit('enquiry_linked_to_order',code,request.user.sub,enquiryId,'Customer and market matched',session,{orderId:linkedOrder.id});
      return {linkedOrder};
    });
  }
  @Patch(':market/enquiries/:id')
  async resolve(@Req() request: Request, @Param('market') market: string, @Param('id') enquiryId: string, @Body() body: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'support.write');
    const { status } = fields(body, ['status']);
    if (status !== 'open' && status !== 'resolved') throw new BadRequestException('Choose a valid enquiry status.');
    return this.markets.transaction(async session => {
      const result = await this.db.collection('enquiries').findOneAndUpdate({ _id:id(enquiryId), marketCode:code }, { $set:{ status, updatedAt:new Date() } }, { session, includeResultMetadata: true });
      if (!result.value) throw new NotFoundException('Enquiry not found.');
      await this.markets.audit('enquiry_status_changed',code,request.user.sub,enquiryId,'Support workflow',session,{ previous:result.value.status,next:status });
      return { status };
    });
  }
  @Get(':market/reconciliation')
  async reconciliation(@Req() request: Request, @Param('market') market: string, @Query('queue') queue?:string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'finance.read');
    this.confirmation.requireFresh(request.user);
    const filter = { ...marketOrderFilter(code), currency:markets[code].currency,
      ...(this.markets.reviewWorkspace()?{}:{sandbox:{$ne:true}}),
      ...(queue==='cod_pending'?{codReconciliation:{$in:['awaiting_reconciliation','collection_exception']}}:{}) };
    const items = await this.db.collection('orders').find(filter, { projection:{reference:1,currency:1,paymentStatus:1,paymentMethod:1,codReconciliation:1,createdAt:1,deliveredAt:1,totalPence:1,status:1,sandbox:1,'collection.reference':1,'collection.createdAt':1,'collection.sandbox':1,'collection.amountMinor':1,'collection.settledOn':1,'collectionException.reference':1,'collectionException.amountMinor':1,'collectionException.settledOn':1,'collectionException.type':1,refundVerified:1,refundPence:1} }).sort({createdAt:-1}).limit(50).toArray();
    return { currency:markets[code].currency, items };
  }
  @Get(':market/promotions')
  async promotions(@Req() request: Request, @Param('market') market: string, @Query('queue') queue?:string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'promotions.read');
    return { items:await this.db.collection('promotions').find({marketCode:code,...(queue==='drafts'?{status:'draft'}:{})},{projection:{ name:1,code:1,discountPercent:1,minimumPence:1,status:1,currency:1,startsAt:1,endsAt:1,revision:1 }}).sort({createdAt:-1}).limit(50).toArray() };
  }
  @Post(':market/promotions')
  async promotion(@Req() request: Request, @Param('market') market: string, @Body() input: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'promotions.write');
    const data=promotionDraft(input);
    return this.markets.transaction(async session => {
      const row = await this.db.collection('promotions').insertOne({ marketCode:code,currency:markets[code].currency,createdAt:new Date(),status:'draft',...data },{session});
      await this.markets.audit('market_promotion_drafted',code,request.user.sub,String(row.insertedId),'Market promotion draft',session);
      return {status:'draft'};
    });
  }
  @Patch(':market/promotions/:id')
  async editPromotion(@Req() request:Request,@Param('market') market:string,@Param('id') promotionId:string,@Body() body:unknown) {
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'promotions.write');
    const {revision,...input}=fields(body,['revision','name','code','discountPercent','minimumPence','startsAt','endsAt']);
    const draft=promotionDraft(input);
    const expected=whole(revision,'draft version');
    return this.markets.transaction(async session=>{
      const result=await this.db.collection('promotions').updateOne({_id:id(promotionId),marketCode:code,status:'draft',...promotionRevision(expected)},{$set:{...draft,updatedAt:new Date()},$inc:{revision:1}},{session});
      if(!result.matchedCount)throw new NotFoundException('This promotion is unavailable or changed. Refresh to open the current draft.');
      await this.markets.audit('market_promotion_edited',code,request.user.sub,promotionId,'Market promotion draft updated',session);
      return {status:'draft'};
    });
  }
  @Patch(':market/promotions/:id/approval')
  async approve(@Req() request: Request, @Param('market') market: string, @Param('id') promotionId: string, @Body() input: unknown) {
    const code = marketCode(market), data = fields(input,['status','ownerPassword','revision']);
    await this.requireOwner(request,data.ownerPassword);
    if (data.status !== 'approved' && data.status !== 'draft') throw new BadRequestException('Choose a valid publication state.');
    const status = data.status;
    return this.markets.transaction(async session => {
      const row = await this.db.collection('promotions').findOneAndUpdate({_id:id(promotionId),marketCode:code,currency:markets[code].currency,...(status === 'approved' ? {endsAt:{$gt:new Date()},...promotionRevision(whole(data.revision??0,'draft version'))} : {})},{ $set:{status} },{session,includeResultMetadata:true});
      if (!row.value) throw new NotFoundException('An eligible promotion was not found in this market.');
      await this.markets.audit('market_promotion_'+status,code,request.user.sub,promotionId,'Owner reviewed promotion',session,{before:row.value.status,after:status});
      return {status};
    });
  }
  @Post('initialize')
  async initialize(@Req() request: Request, @Body() body: { ownerPassword?: string }) {
    await this.requireOwner(request, body?.ownerPassword);
    return this.markets.initialize(request.user.sub);
  }
  @Patch(':market/settings')
  async configure(@Req() request: Request, @Param('market') market: string, @Body() body: { ownerPassword?: string; reason?: string }) {
    if(request.user.role!=='SUPER_ADMIN')throw new ForbiddenException('Only the owner can change market settings.');
    await this.confirmation.confirmOrUseRecentVerification(request.user, body?.ownerPassword);
    if(typeof body?.reason==='string'&&body.reason.trim().toLowerCase()===request.user.email.toLowerCase())
      throw new BadRequestException('Enter a business reason for the change.');
    return this.markets.configure(marketCode(market), body, request.user.sub);
  }
  @Patch(':market/settings/draft')
  async saveDraft(@Req() request:Request,@Param('market') market:string,@Body() body:unknown) {
    if(request.user.role!=='SUPER_ADMIN')throw new ForbiddenException('Only the owner can change market settings.');
    return this.markets.configure(marketCode(market),body,request.user.sub,true);
  }
  @Get(':market/diagnostics')
  async diagnostics(@Req() request: Request,@Param('market') market:string) {
    const code=marketCode(market);
    await this.markets.authorize(request.user,code,'market.status');
    const ping=await this.db.getClient().db(this.db.name).admin().ping();
    return {status:'Available',database:ping.ok===1?'Connected':'Unavailable'};
  }
  @Post(':market/tax/approve')
  async approveTax(@Req() request:Request,@Param('market') market:string,@Body() body:{ownerPassword?:string}) {
    await this.requireOwner(request,body?.ownerPassword);
    return this.markets.approveTax(marketCode(market),body,request.user.sub);
  }
  @Get(':market/products/:id/ingredients')
  async ingredients(@Req() request: Request, @Param('market') market: string, @Param('id') productId: string) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'catalog.read');
    return this.markets.ingredients(code, productId);
  }
  @Patch(':market/products/:id/price')
  async price(@Req() request: Request, @Param('market') market: string, @Param('id') productId: string, @Body() body: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'prices.write');
    const data = fields(body,['price','reason']);
    return this.markets.price(code, productId, data.price, data.reason, request.user.sub);
  }
  @Patch(':market/products/:id/listing')
  async listing(@Req() request: Request, @Param('market') market: string, @Param('id') productId: string, @Body() body: unknown) {
    const code=marketCode(market);
    const data=fields(body,['action','revision','description','image','reason','ownerPassword','visible']);
    if (data.action === 'draft') await this.markets.authorize(request.user,code,'catalog.write');
    else await this.requireOwner(request,data.ownerPassword);
    return this.markets.saveListing(code,productId,data,request.user.sub);
  }
  @Post(':market/warehouses')
  async warehouse(@Req() request: Request, @Param('market') market: string, @Body() body: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'warehouse.write');
    const data=fields(body,['code','name','address','stockLocation','team','active','reason','locationCode','addressDetails','contactName','contactPhone','manager','dispatchEnabled','returnsEnabled','addressConfirmed','developmentOnly','ownerPassword']);
    if(data.addressConfirmed===true)await this.requireOwner(request,data.ownerPassword);
    delete data.ownerPassword;
    return this.markets.warehouse(code, data, request.user.sub);
  }
  @Post(':market/receipts')
  async receive(@Req() request: Request, @Param('market') market: string, @Body() body: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'stock.receive');
    return this.markets.receive(code, body, request.user.sub);
  }
  @Post(':market/lots/:id/adjust')
  async adjust(@Req() request: Request, @Param('market') market: string, @Param('id') lotId: string, @Body() body: unknown) {
    const code = marketCode(market);
    await this.markets.authorize(request.user, code, 'stock.adjust');
    return this.markets.adjust(code, lotId, body, request.user.sub);
  }
  @Patch('staff/:id')
  async assign(@Req() request: Request, @Param('id') userId: string, @Body() body: { ownerPassword?: string; assignments?: unknown }) {
    await this.requireOwner(request, body?.ownerPassword);
    const objectId = id(userId), assignments = parseAssignments(body.assignments);
    return this.markets.transaction(async session => {
      if (!await this.db.collection('users').findOne({ _id:objectId, role:{ $nin:['CUSTOMER','SUPER_ADMIN'] }, globalAccess:{ $ne:true } }, { session })) throw new NotFoundException('Choose a staff member with market access.');
      const staff = this.db.collection('market_staff');
      const previous = await staff.findOne({ _id:objectId }, { session });
      await staff.updateOne({ _id:objectId }, { $set:{assignments,updatedAt:new Date()} }, { upsert:true,session });
      await this.sessions.invalidateStaff(userId,session);
      for (const code of marketCodes) await this.markets.audit('market_staff_assigned',code,request.user.sub,userId,'Owner changed assigned market roles',session,{before:previous?.assignments?.[code] || [],after:assignments[code] || []});
      return { assignments };
    });
  }
  @Get('staff/:id')
  async staff(@Req() request: Request, @Param('id') userId: string) {
    if (request.user.role !== 'SUPER_ADMIN') throw new ForbiddenException();
    const row = await this.db.collection('market_staff').findOne({ _id:id(userId) });
    return { assignments:row?.assignments || {} };
  }
  private async requireOwner(request: Request, password: unknown) {
    if (request.user.role !== 'SUPER_ADMIN') throw new ForbiddenException('Only the store owner can change this setting.');
    await this.confirmation.confirm(request.user, password);
  }
}
