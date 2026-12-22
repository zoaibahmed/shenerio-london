import { Injectable, BadRequestException, ConflictException, NotFoundException, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { StoreSettingsService } from './store-settings.service';
import { fields, line, publicHttps, trackingLink, whole } from './store-settings';
import { Market, marketCode, marketMidnight, markets, sandboxCheckoutEnabled, simpleCourierId } from './markets';
import { MarketOrderAllocation, MarketService } from './market.service';
import { OrderNotifications } from './order-notifications.service';

const returnFilters: Record<string, Record<string, unknown>> = {
  return_requested: { type: 'return', status: { $in: ['requested','authorised','received','inspected'] } },
  refund_pending: { status: 'refund_approved' },
  refunded: { status: { $in: ['settled','sandbox_refund_recorded'] } },
};
const deliveryTransitions:Record<string,string[]> = {
  handed_to_courier:['in_transit','out_for_delivery','attempted','failed','delayed','refused','returned_to_sender','lost','damaged','delivered'],
  in_transit:['out_for_delivery','attempted','failed','delayed','refused','returned_to_sender','lost','damaged','delivered'],
  delayed:['in_transit','out_for_delivery','attempted','failed','returned_to_sender','lost','damaged','delivered'],
  out_for_delivery:['attempted','failed','delayed','refused','returned_to_sender','lost','damaged','delivered'],
  attempted:['out_for_delivery','failed','refused','returned_to_sender','lost','damaged','delivered'],
  failed:['in_transit','out_for_delivery','returned_to_sender','lost','damaged','delivered'],
  lost:['in_transit','returned_to_sender','delivered'],
  damaged:['returned_to_sender','delivered'],
  refused:['returned_to_sender','out_for_delivery'],
  returned_to_sender:[],
  delivered:[],
};
const deliveryProblems=['attempted','failed','returned_to_sender','lost','damaged','delayed','refused'];
const paymentReady = { $or:[{paymentStatus:{$in:['paid','sandbox_confirmed']}},{paymentMethod:'CASH_ON_DELIVERY'}] };
const packingProblems=['missing','damaged','shortage','partial','incorrect','cancellation_requested'];
function carrierLink(template:string|undefined,reference:string,manual:string) {
  const approved=template&&reference?trackingLink(template,reference):'';
  if(!manual)return approved;
  const link=publicHttps(manual);
  if(approved&&new URL(approved).origin!==new URL(link).origin)
    throw new BadRequestException('Use the official tracking site for the assigned courier.');
  return link;
}
export function canPackOrder(order:Record<string,unknown>) {
  return order.paymentReviewRequired!==true &&
    (order.paymentStatus==='paid'||order.sandbox===true&&order.paymentStatus==='sandbox_confirmed'||
      order.paymentMethod==='CASH_ON_DELIVERY'&&Boolean(order.shippingContract||order.sandbox===true));
}

// The store's own delivery. A courier entry with this ID in Couriers settings can rename it or turn it off.
export const selfDeliveryId='self';

@Injectable()
export class OrderManagementService {
  private holdTimer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private readonly logger = new Logger(OrderManagementService.name);
  constructor(@InjectConnection() private db: Connection, private readonly settings: StoreSettingsService, private readonly notifications: OrderNotifications, private readonly markets: MarketService) {}
  private id(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid order reference');
    return new Types.ObjectId(id);
  }
  async onModuleInit() {
    await this.db.collection('orders').createIndex({paymentHoldExpiresAt:1,status:1},{partialFilterExpression:{paymentHoldExpiresAt:{$type:'date'}}});
    await this.db.collection('orders').createIndex({marketCode:1,status:1,createdAt:-1,_id:-1});
    this.holdTimer=setInterval(()=>{void this.expirePaymentHolds().catch(()=>this.logger.warn('Could not check payment holds. The next cycle will retry.'));},60_000);
    this.holdTimer.unref();
  }
  onModuleDestroy(){clearInterval(this.holdTimer);}
  async expirePaymentHolds(now = new Date()) {
    if(this.sweeping)return 0;
    this.sweeping=true;
    let count=0;
    const orders=this.db.collection('orders');
    const expires={inventoryScheme:'market-lots',stockDisposition:'reserved',status:'pending',
      $or:[{sandbox:false,paymentMethod:{$in:['card','BANK_TRANSFER']}},...(this.markets.reviewWorkspace()?
        [{sandbox:true,paymentMethod:'BANK_TRANSFER'},{sandbox:true,paymentMethod:'card','payment.provider':{$in:['stripe_test','sslcommerz_test']}}]:[])],
      paymentStatus:{$in:['pending','unpaid','failed','processing']},paymentHoldExpiresAt:{$lte:now}};
    try {
      const due=await orders.find(expires,{projection:{_id:1}}).sort({paymentHoldExpiresAt:1}).limit(25).toArray();
      for(const candidate of due){
        try {
          const released=await this.markets.transaction(async session=>{
            const order=await orders.findOne({_id:candidate._id,...expires},{session});
            if(!order)return false;
            const id=String(order._id);
            const actor='payment-hold-worker';
            await this.markets.moveOrderStock(order as unknown as MarketOrderAllocation,false,session,id,actor,'Payment hold expired before payment was confirmed');
            await orders.updateOne({_id:order._id},{$set:{status:'cancelled',stockDisposition:'released',activeHostedCheckout:false,cancelledAt:now,updatedAt:now,cancellationReason:'payment_hold_expired',
              ...(order.paymentMethod==='BANK_TRANSFER'&&order.bankTransfer?.state!=='mismatch'?{'bankTransfer.state':'expired'}:{})}},{session});
            await this.db.collection('order_events').insertOne({orderId:id,action:'payment_hold_expired',actor,createdAt:now},{session});
            await this.markets.audit('order_payment_hold_expired',marketCode(order.marketCode),actor,id,'Unpaid checkout hold expired',session);
            await this.notifications.enqueue(order,'cancelled',session);
            return true;
          });
          if(released)count++;
        } catch { this.logger.warn('An expired payment hold could not be released. Inventory review may be needed.'); }
      }
      return count;
    } finally {this.sweeping=false;}
  }
  async list(query: Record<string,string>, scope: Record<string,unknown> = {}, market: Market = 'GB', privateSearch = true) {
    if(Object.values(query).some(value=>typeof value!=="string"))throw new BadRequestException("Use valid order filters");
    const isolated=sandboxCheckoutEnabled(this.db.host);
    const base: any = {$and:[scope,!isolated||query.dataset==='production'?{sandbox:{$ne:true}}:query.dataset==='sandbox'?{sandbox:true}:{}]};
    const filter: any = {...base};
    const tab = query.tab || 'all';
    const caseKey=query.returns||tab;
    const caseFilter = Object.hasOwn(returnFilters, caseKey) ? returnFilters[caseKey] : undefined;
    if (tab === 'awaiting_payment') {filter.paymentStatus={$in:['pending','unpaid','failed']};filter.status={$ne:'cancelled'};}
    else if (tab === 'online_payment') Object.assign(filter,{paymentStatus:{$in:['pending','unpaid','failed']},status:{$ne:'cancelled'},paymentMethod:{$ne:'CASH_ON_DELIVERY'}});
    else if (tab === 'payment_review') filter.paymentReviewRequired=true;
    else if (tab === 'to_fulfil') filter.status={$in:['pending','processing']};
    else if (tab === 'fulfilled') filter.status={$in:['dispatched','fulfilled','delivered']};
    else if (tab === 'shipments') filter.$or=[{'packing.completedAt':{$exists:true},status:'processing'},{status:{$in:['dispatched','delivered']}}];
    else if (tab === 'to_pack') Object.assign(filter,{status:{$in:['pending','processing']},'packing.completedAt':{$exists:false},'packing.issue':null,paymentReviewRequired:{$ne:true},$and:[...base.$and,paymentReady]});
    else if (tab === 'ready_to_send') Object.assign(filter,{status:'processing','packing.completedAt':{$exists:true},'packing.issue':null,'shipment.issue':null,paymentReviewRequired:{$ne:true}});
    else if (tab === 'on_the_way') Object.assign(filter,{status:'dispatched',deliveryState:{$nin:deliveryProblems}});
    else if (tab === 'problems') { /* Problems include open cancellation and return requests. */ }
    else if (tab === 'handed_over') Object.assign(filter,{status:'dispatched',deliveryState:'handed_to_courier'});
    else if (tab === 'in_transit') Object.assign(filter,{status:'dispatched',deliveryState:{$in:['in_transit','out_for_delivery']}});
    else if (tab === 'delivered') filter.status='delivered';
    else if (tab === 'packing') filter.status='processing';
    else if (tab === 'awaiting_packing') Object.assign(filter,{status:'pending',$and:[...base.$and,paymentReady]});
    else if (tab === 'shipment_issue') filter.$and=[...base.$and,{$or:[{status:'dispatched',deliveryState:{$in:deliveryProblems}},{status:'processing','shipment.issue':{$ne:null}}]}];
    else if (tab === 'needs_action') filter.$and=[...base.$and,{$or:[{status:{$in:['pending','processing']}},{paymentReviewRequired:true},{status:'dispatched',deliveryState:{$in:deliveryProblems}}]}];
    else if (tab === 'cancelled') filter.status=tab;
    else if (tab === 'new') filter.status='pending';
    else if (tab === 'booked'||tab==='waiting_pickup') Object.assign(filter,{status:'processing','shipment.stage':tab});
    else if (tab !== 'all' && !caseFilter) throw new BadRequestException('Invalid order filter');
    for(const [parameter,field] of [['payment','paymentStatus'],['fulfilment','status'],['delivery','deliveryState'],['courier','courierId']]) {
      if(query[parameter])filter.$and=[...(filter.$and||[]),{[field]:query[parameter].slice(0,100)}];
    }
    if (query.method) filter.paymentMethod=query.method.slice(0,40);
    if (query.productId) {
      if (!Types.ObjectId.isValid(query.productId)) throw new BadRequestException('Choose a valid product.');
      filter['lines.productId']=query.productId;
    }
    if (query.warehouseId) filter.warehouseId=query.warehouseId.slice(0,80);
    if(query.staff) {
      const staff=String(this.id(query.staff));
      filter.$and=[...filter.$and,{$or:[{'packing.actor':staff},{'shipment.actor':staff},{'shipment.handedOverBy':staff}]}];
    }
    if (query.q?.trim()) {
      const pattern=query.q.trim().slice(0,160).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      filter.$and=[...filter.$and,{$or:(privateSearch ? ['reference','email','deliveryAddress.name','trackingReference'] : ['reference','trackingReference']).map(key=>({[key]:{$regex:pattern,$options:'i'}}))}];
    }
    if (query.from || query.to) {
      filter.createdAt={};
      for (const key of ['from','to']) if (query[key]) {
        const value=query[key], date=new Date(value+'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==value) throw new BadRequestException('Choose a valid date range');
        const boundary=new Date(+date+(key==='to'?86400000:0));
        filter.createdAt[key==='from'?'$gte':'$lt']=marketMidnight(boundary, market);
      }
      if (filter.createdAt.$gte && filter.createdAt.$lt && filter.createdAt.$gte >= filter.createdAt.$lt) throw new BadRequestException('End date must follow start date');
    }
    const page=Math.max(1,Math.min(100000,Math.floor(Number(query.page)||1))),limit=20;
    const sorts: Record<string,any>={newest:{createdAt:-1,_id:-1},oldest:{createdAt:1,_id:1},total_high:{totalPence:-1,_id:-1},total_low:{totalPence:1,_id:1}};
    if (!Object.keys(scope).length) { sorts.total_high={currency:1,totalPence:-1,_id:-1}; sorts.total_low={currency:1,totalPence:1,_id:1}; }
    const collection=this.db.collection('orders');
    const sort = sorts[query.sort] || sorts.newest;
    const offset = (page - 1) * limit;
    const problemFilter={$or:[{'packing.issue':{$ne:null},status:{$in:['pending','processing']}},{'shipment.issue':{$ne:null},status:'processing'},{paymentReviewRequired:true},{status:'pending',paymentStatus:'failed'},{status:'dispatched',deliveryState:{$in:deliveryProblems}},{'matchingCases.0':{$exists:true}}]};
    const records = caseFilter||tab==='problems' ? collection.aggregate<{ items: Record<string, unknown>[]; total: { count: number }[] }>([
      { $match: filter },
      { $set: { orderKey: { $toString: '$_id' } } },
      { $lookup: { from:'order_returns', localField:'orderKey', foreignField:'orderId', pipeline:[{ $match:caseFilter??{status:{$in:['requested','authorised','received','inspected','refund_approved']}} }, { $limit:1 }], as:'matchingCases' } },
      { $match: tab==='problems'&&!caseFilter?problemFilter:{ 'matchingCases.0': { $exists:true } } },
      { $unset: ['matchingCases','orderKey'] },
      { $facet: { items:[{ $sort:sort }, { $skip:offset }, { $limit:limit }], total:[{ $count:'count' }] } },
    ]).toArray().then(([result]) => [result?.items ?? [], result?.total[0]?.count ?? 0] as const) :
      Promise.all([collection.find(filter).sort(sort).skip(offset).limit(limit).toArray(),collection.countDocuments(filter)]);
    const [[items,total],all,awaitingPayment,toFulfil,fulfilled,cancelled,sandbox]=await Promise.all([
      records,collection.countDocuments(base),collection.countDocuments({...base,paymentStatus:{$in:['pending','unpaid','failed']},status:{$ne:'cancelled'}}),
      collection.countDocuments({...base,status:{$in:['pending','processing']}}),collection.countDocuments({...base,status:{$in:['dispatched','fulfilled','delivered']}}),collection.countDocuments({...base,status:'cancelled'}),collection.countDocuments({...base,sandbox:true}),
    ]);
    return {items,total,page,limit,metrics:{all,awaitingPayment,toFulfil,fulfilled,cancelled,sandbox},dataset:isolated?'isolated-test':'production'};
  }
  async detail(id: string, scope: Record<string,unknown> = {}) {
    const order=await this.db.collection('orders').findOne({_id:this.id(id),...scope});
    if(!order) throw new NotFoundException('Order not found');
    const products=await this.db.collection('products').find({_id:{$in:(order.lines||[]).filter((l:any)=>Types.ObjectId.isValid(l.productId)).map((l:any)=>this.id(l.productId))}}).toArray();
    const [events, requests, notifications] = await Promise.all([
      this.db.collection('order_events').find({orderId:id}).sort({createdAt:-1}).limit(50).toArray(),
      this.db.collection('order_returns').find({orderId:id}, {projection:{type:1,status:1,refundPence:1}}).sort({createdAt:-1}).limit(20).toArray(),
      this.db.collection('order_notification_jobs').find({orderId:id}, {projection:{event:1,status:1,createdAt:1,updatedAt:1}}).sort({createdAt:-1}).limit(20).toArray(),
    ]);
    return {...order,lines:(order.lines||[]).map((line:any)=>({...line,image:line.image||products.find(p=>String(p._id)===line.productId)?.image||''})),events,requests,notifications};
  }
  async dispatchOptions(order: { country: string; marketCode?: 'GB'|'BD'; inventoryScheme?: string; warehouseId?: string; shippingMethod?:string; shippingContract?: { courierId: string; courierName: string; trackingTemplate: string } }, session?: ClientSession) {
    if (order.inventoryScheme !== 'market-lots' || !order.marketCode) return this.settings.dispatchOptions(order.country, session);
    const settings = await this.markets.settings(order.marketCode, session);
    const contract=order.shippingContract?.courierId===simpleCourierId?undefined:order.shippingContract;
    const policy=settings?.deliveryPolicy;
    const courier=contract&&policy?.couriers.find(row=>row.id===contract.courierId&&row.active);
    const service=courier&&policy?.services.find(row=>row.id===order.shippingMethod&&row.active&&row.courierId===courier.id&&row.warehouseId===order.warehouseId);
    return {
      couriers: contract ? service&&courier?[{id:courier.id,name:courier.name,trackingTemplate:courier.trackingTemplate,service:service.name}]:[] :
        settings?.delivery ? [{id: simpleCourierId, name: settings.delivery.courier, trackingTemplate: ''}] : [],
      locations: (await this.markets.warehouses(order.marketCode, session)).filter(row => this.markets.canDispatchWarehouse(row) && row.code === order.warehouseId).map(row => ({id:row.code, name:row.name})),
    };
  }
  // Everyone who can carry this parcel: the store itself, the assigned courier, and other approved couriers.
  async deliveryChoices(code:Market,order:Record<string,any>,session?:ClientSession){
    const options=await this.dispatchOptions({country:code,marketCode:code,inventoryScheme:order.inventoryScheme,warehouseId:order.warehouseId,shippingMethod:order.shippingMethod,shippingContract:order.shippingContract},session);
    const saved=(await this.markets.settings(code,session))?.deliveryPolicy?.couriers??[];
    const own=saved.find(row=>row.id===selfDeliveryId);
    const same=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
    const assigned=options.couriers.map(({id,name,trackingTemplate})=>({id,name,trackingTemplate}))
      .filter(item=>item.id!==simpleCourierId||!saved.some(row=>row.active&&same(row.name,item.name)));
    // Cash is collected by the contracted partner, so those orders keep the assigned courier.
    const fixed=order.paymentMethod==='CASH_ON_DELIVERY'&&Boolean(order.shippingContract);
    const others=fixed?[]:saved.filter(row=>row.active&&row.id!==selfDeliveryId&&!assigned.some(item=>item.id===row.id))
      .map(({id,name,trackingTemplate})=>({id,name,trackingTemplate}));
    const self=!fixed&&own?.active!==false&&!assigned.some(item=>item.id===selfDeliveryId)?[{id:selfDeliveryId,name:own?.name||'SHENERIO',trackingTemplate:''}]:[];
    return {locations:options.locations,couriers:[...self,...assigned,...others]};
  }
  async pack(code:Market,id:string,input:unknown,actor:string,scope:Record<string,unknown>) {
    const {action,items,issue,note}=fields(input,['action','items','issue','note']);
    if(!['start','confirm','issue','resume'].includes(String(action)))throw new BadRequestException('Choose an available packing action.');
    return this.markets.transaction(async session=>{
      const orders=this.db.collection('orders');
      const order=await orders.findOne({_id:this.id(id),...scope},{session});
      if(!order)throw new NotFoundException('Order not found.');
      if(order.inventoryScheme!=='market-lots'||order.stockDisposition!=='reserved'||!['pending','processing'].includes(order.status))
        throw new BadRequestException('This order has no stock available to pack.');
      if(!canPackOrder(order))throw new BadRequestException('Check the payment before packing.');
      if(order.packing?.completedAt) {
        if(action==='confirm')return {status:'packed'};
        throw new BadRequestException('This order has already been packed.');
      }
      const now=new Date();
      const packing={...order.packing,actor};
      if(action==='start'){
        if(order.packing?.startedAt)return {status:'packing'};
        packing.startedAt=now;
      }
      if(action==='resume'){
        if(!packing.issue)throw new BadRequestException('There is no packing problem to clear.');
        packing.issue=null;
      }
      if(action==='issue'){
        if(!packingProblems.includes(String(issue)))throw new BadRequestException('Choose the packing problem.');
        packing.startedAt??=now;
        packing.issue={type:issue,note:line(note,'packing note',500,true),recordedAt:now,actor};
      }
      if(action==='confirm'){
        if(!packing.startedAt||packing.issue)throw new BadRequestException('Start packing and resolve any packing problem first.');
        const cancellation=await this.db.collection('order_returns').findOne({orderId:id,type:'cancel',status:'requested'},{session});
        if(cancellation)throw new BadRequestException('Review the open cancellation request before packing.');
        const expected=await this.markets.picking(code,order.warehouseId,order.lines||[],session);
        const ordered=(order.lines||[]).reduce((sum:number,item:{qty:number})=>sum+item.qty,0);
        if(!expected.length||expected.some(item=>!item.available)||expected.reduce((sum,item)=>sum+item.qty,0)!==ordered)
          throw new BadRequestException('An allocated batch is expired or unavailable. Report a packing problem.');
        if(!Array.isArray(items)||items.length!==expected.length)throw new BadRequestException('Confirm every allocated batch before packing.');
        const actual=new Map(items.map(row=>{
          const item=fields(row,['lotId','quantity']);
          return [line(item.lotId,'batch',30,true),whole(item.quantity,'packed quantity',1)];
        }));
        if(actual.size!==expected.length||expected.some(item=>actual.get(item.lotId)!==item.qty))
          throw new BadRequestException('The packed quantities must match the full order.');
        packing.items=expected.map(({lotId,productId,qty,batch})=>({lotId,productId,qty,batch}));
        packing.completedAt=now;
      }
      const status=action==='confirm'?'packed':'packing';
      await orders.updateOne({_id:order._id},{$set:{packing,status:'processing',updatedAt:now}},{session});
      if(order.status==='pending'&&action!=='confirm')await this.recordOperation(id,code,actor,'order_processing',now,session);
      if(action!=='start')await this.recordOperation(id,code,actor,action==='confirm'?'order_packed':action==='issue'?'packing_problem_reported':'packing_problem_cleared',now,session,action==='issue'?{issue:packing.issue}:{});
      return {status};
    });
  }
  async book(code:Market,id:string,input:unknown,actor:string,scope:Record<string,unknown>){
    const data=fields(input,['action','serviceId','courierId','bookingReference','trackingReference','trackingUrl','labelReference','pickupDate','weightGrams','lengthCm','widthCm','heightCm','note']);
    const action=String(data.action);
    if(!['book','pickup','problem'].includes(action))throw new BadRequestException('Choose an available shipment action.');
    return this.markets.transaction(async session=>{
      const orders=this.db.collection('orders');
      const order=await orders.findOne({_id:this.id(id),...scope},{session});
      if(!order)throw new NotFoundException('Order not found.');
      if(order.status!=='processing'||!order.packing?.completedAt||order.packing.issue||!canPackOrder(order))
        throw new BadRequestException('Complete packing and check payment before booking the parcel.');
      const now=new Date();
      const shipment={...order.shipment,actor,source:'manual_carrier_record'};
      if(action==='problem'){
        shipment.issue={note:line(data.note,'booking problem',500,true),createdAt:now,actor};
      }else if(action==='pickup'){
        if(shipment.stage==='waiting_pickup'&&!shipment.issue)return {status:'waiting_pickup'};
        if(shipment.stage!=='booked'||shipment.issue)throw new BadRequestException('Save the booking before recording pickup.');
        shipment.stage='waiting_pickup';shipment.pickupRecordedAt=now;
      }else{
        const serviceId=line(data.serviceId,'delivery service',100,true);
        if(serviceId!==order.shippingMethod)throw new BadRequestException('Choose the delivery service assigned to this order.');
        if(!order.shippingContract&&!order.sandbox)throw new BadRequestException('This order has no approved delivery service.');
        const opts=await this.deliveryChoices(code,order,session);
        const wanted=data.courierId===undefined?String(order.shippingContract?.courierId??opts.couriers.find(row=>row.id!==selfDeliveryId)?.id??''):line(data.courierId,'delivery company',80,true);
        const courier=opts.couriers.find(row=>row.id===wanted);
        const self=wanted===selfDeliveryId;
        if(!courier||!opts.locations.some(location=>location.id===order.warehouseId))throw new BadRequestException('Choose an active delivery company from Couriers settings, and check the order has a dispatch location.');
        if(self&&['bookingReference','trackingReference','trackingUrl','labelReference','pickupDate'].some(key=>data[key]))
          throw new BadRequestException('Courier details are not needed when you deliver the parcel yourself.');
        const bookingReference=line(data.bookingReference??'','booking reference',120);
        const trackingReference=line(data.trackingReference??'','tracking number',120);
        const trackingUrl=carrierLink(courier.trackingTemplate,trackingReference,line(data.trackingUrl??'','tracking link',500));
        if(!self&&!bookingReference&&!trackingReference)throw new BadRequestException('Enter the booking reference or tracking number from the courier.');
        const pickupDate=line(data.pickupDate??'','pickup date',10);
        if(pickupDate){
          const day=new Date(pickupDate+'T00:00:00.000Z');
          if(!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)||!Number.isFinite(+day)||day.toISOString().slice(0,10)!==pickupDate)
            throw new BadRequestException('Enter the courier’s scheduled pickup date.');
        }
        const parcel=Object.fromEntries(['weightGrams','lengthCm','widthCm','heightCm'].filter(key=>data[key]!==undefined).map(key=>{
          const value=whole(data[key],key,1);
          if(value>(key==='weightGrams'?100000:500))throw new BadRequestException('Check the parcel weight and dimensions.');
          return [key,value];
        }));
        Object.assign(shipment,{stage:'booked',bookedAt:shipment.bookedAt??now,serviceId,courierId:courier.id,courierName:courier.name,trackingTemplate:courier.trackingTemplate,bookingReference,trackingReference,trackingUrl,
          labelReference:line(data.labelReference??'','label reference',160),pickupDate,parcel,issue:null});
      }
      await orders.updateOne({_id:order._id},{$set:{shipment,updatedAt:now}},{session});
      await this.recordOperation(id,code,actor,action==='book'?'shipment_booked':action==='pickup'?'shipment_waiting_pickup':'shipment_booking_problem',now,session);
      return {status:shipment.stage||'problem'};
    });
  }
  private async recordOperation(id:string,market:Market,actor:string,action:string,createdAt:Date,session:ClientSession,details:Record<string,unknown>={}){
    await this.db.collection('order_events').insertOne({orderId:id,action,actor,createdAt,...details},{session});
    await this.db.collection('audit_logs').insertOne({recordId:id,kind:'orders',marketCode:market,action,actor,createdAt},{session});
  }
  async update(id:string,body:Record<string,unknown>,actor:string,scope:Record<string,unknown> = {}) {
    const allowed=['status','notes','trackingReference','trackingUrl','courierId','warehouseId','deliveryState','deliveryEvidence','deliveryLocation','deliveryOccurredAt'];
    if(!body||Array.isArray(body)||!Object.keys(body).length||Object.keys(body).some(key=>!allowed.includes(key))) throw new BadRequestException('Use the permitted order actions');
    for(const [key,value] of Object.entries(body)) if(typeof value!=='string'||value.length>(key==='notes'?4000:500)) throw new BadRequestException('Check the order details');
    if(body.trackingUrl)publicHttps(body.trackingUrl);
    if(body.status&&!['pending','processing','fulfilled','dispatched','delivered','cancelled'].includes(String(body.status))) throw new BadRequestException('Invalid fulfilment status');
    const session=await this.db.startSession();
    try {
      await session.withTransaction(async()=>{
        const order=await this.db.collection('orders').findOne({_id:this.id(id),...scope},{session});
        if(!order)throw new NotFoundException('Order not found');
        const target=String(body.status||order.status), changed=target!==order.status;
        const local = order.inventoryScheme === 'market-lots';
        if(!changed&&target==='dispatched'&&body.status==='dispatched')return;
        const delivery=typeof body.deliveryState==='string'?body.deliveryState:changed&&target==='delivered'?'delivered':undefined;
        const currentDelivery=order.deliveryState || 'handed_to_courier';
        const evidence=String(body.deliveryEvidence||'').trim();
        const location=String(body.deliveryLocation||'').trim();
        const handover=changed&&target==='dispatched';
        const now=new Date();
        const occurredAt=body.deliveryOccurredAt?new Date(String(body.deliveryOccurredAt)):now;
        const firstEligible=handover?order.packing?.completedAt??order.createdAt:order.shipment?.lastCarrierEventAt??order.dispatchedAt??order.createdAt;
        if(body.deliveryOccurredAt!==undefined&&(!(delivery||handover)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(String(body.deliveryOccurredAt))||
          !Number.isFinite(+occurredAt)||occurredAt>now||+occurredAt<+new Date(firstEligible)))
          throw new BadRequestException('Enter the actual courier update time in order, after packing or the last delivery update.');
        if(body.deliveryLocation!==undefined&&(!delivery||typeof body.deliveryLocation!=='string'||location.length>120))throw new BadRequestException('Enter only a location supplied in the carrier update.');
        if(delivery && (order.status!=='dispatched'||!deliveryTransitions[currentDelivery]?.includes(delivery) ||
          (delivery==='delivered'&&target!=='delivered') || (target==='delivered'&&delivery!=='delivered'))) throw new BadRequestException('This delivery update is not available for the current shipment.');
        if(delivery && (body.deliveryState || order.shippingContract) && !evidence)throw new BadRequestException('Enter the carrier update or evidence reference.');
        const managed=order.stockDisposition!==undefined;
        const booked=local&&order.shipment?.courierId?String(order.shipment.courierId):undefined;
        const self=booked===selfDeliveryId;
        if(self&&(body.trackingReference||body.trackingUrl))throw new BadRequestException('This order is delivered by the store, so it has no courier tracking.');
        if (local && body.warehouseId !== undefined && body.warehouseId !== order.warehouseId) throw new BadRequestException('This order must dispatch from its reserved warehouse.');
        const transitions:Record<string,string[]>={pending:['processing','cancelled'],processing:[managed?'dispatched':'fulfilled','cancelled'],dispatched:['delivered'],fulfilled:[],cancelled:[],delivered:[]};
        if(changed&&!transitions[order.status]?.includes(target))throw new BadRequestException('This order cannot move to that status');
        const cod=(order.paymentMethod||order.payment?.method)==='CASH_ON_DELIVERY';
        if(changed&&['fulfilled','dispatched'].includes(target)&&!cod&&!['paid','sandbox_confirmed'].includes(order.paymentStatus))throw new BadRequestException('Payment must be confirmed before fulfilment');
        if(local&&changed&&target==='processing')throw new BadRequestException('Start from the picking list to pack this order.');
        if(local&&changed&&target==='dispatched'){
          if(!order.packing?.completedAt||order.packing.issue||!['booked','waiting_pickup'].includes(order.shipment?.stage)||order.shipment.issue||!canPackOrder(order)||order.stockDisposition!=='reserved')
            throw new BadRequestException('Finish packing and record the courier booking before handover.');
          if(await this.db.collection('order_returns').findOne({orderId:id,type:'cancel',status:'requested'},{session}))
            throw new BadRequestException('Review the open cancellation request before handing over the parcel.');
          if(!evidence)throw new BadRequestException('Enter the actual handover reference or confirmation.');
          if((body.trackingReference!==undefined&&body.trackingReference!==order.shipment.trackingReference)||body.trackingUrl!==undefined)
            throw new BadRequestException('Record reference changes in the courier booking before handover.');
        }
        const trackingReference=String(body.trackingReference??order.trackingReference??(changed&&target==='dispatched'?order.shipment?.trackingReference:undefined)??'').trim();
        // The courier recorded in the booking counts when the order itself has none (simple delivery settings).
        const courierId=String(body.courierId??(changed&&target==='dispatched'?booked:undefined)??order.courierId??'');
        const warehouseId=String(body.warehouseId??order.warehouseId??'');
        const changes={...body};
        delete changes.deliveryEvidence;
        delete changes.deliveryLocation;
        delete changes.deliveryOccurredAt;
        if(changed&&target==='dispatched'){changes.deliveryState=self?'out_for_delivery':'handed_to_courier';if(courierId)changes.courierId=courierId;}
        if(delivery)changes.deliveryState=delivery;
        const assigned=changed&&target==='dispatched'||['dispatched','delivered'].includes(order.status)?booked??order.shippingContract?.courierId:order.shippingContract?.courierId;
        if ((order.shippingContract||changed&&target==='dispatched'&&booked) && courierId !== assigned) throw new BadRequestException('Use the courier assigned to the selected delivery service.');
        const sent=['dispatched','delivered'].includes(order.status);
        if (sent && (courierId !== String(order.courierId??courierId) || warehouseId !== String(order.warehouseId??''))) throw new BadRequestException('Keep the original courier and warehouse.');
        if(local&&body.trackingUrl!==undefined&&!sent)throw new BadRequestException('Save the official tracking link in the courier booking.');
        if(sent&&local&&(body.trackingReference!==undefined||body.trackingUrl!==undefined)){
          changes.trackingUrl=carrierLink(order.shipment?.trackingTemplate??order.shippingContract?.trackingTemplate,trackingReference,String(body.trackingUrl??''));
          changes['shipment.trackingReference']=trackingReference;
          changes['shipment.trackingUrl']=changes.trackingUrl;
        }
        if(!sent&&(body.courierId!==undefined||body.warehouseId!==undefined||body.trackingReference!==undefined||changed&&target==='dispatched')){
          const options = local&&booked&&changed&&target==='dispatched' ? await this.deliveryChoices(order.marketCode,order,session) : await this.dispatchOptions({ country: order.country, marketCode: order.marketCode, inventoryScheme: order.inventoryScheme, warehouseId,shippingMethod:order.shippingMethod, shippingContract: order.shippingContract }, session);
          const courier=options.couriers.find(item=>item.id===courierId);
          const warehouse=options.locations.find(item=>item.id===warehouseId);
          if(courierId&&!courier||warehouseId&&!warehouse)throw new BadRequestException('Choose an active courier and location serving this destination.');
          if(target==='dispatched'&&(!courier||!warehouse||!(self||trackingReference||local&&order.shipment?.bookingReference)))throw new BadRequestException('Record the courier, warehouse and a booking or tracking reference before dispatching.');
          changes.courierName=courier?.name||'';
          changes.warehouseName=warehouse?.name||'';
          if(courier&&changed&&target==='dispatched')changes.trackingUrl=carrierLink(courier.trackingTemplate,trackingReference,order.shipment?.trackingUrl??'');
        }
        if(changed&&target==='dispatched'){
          if (local) await this.markets.moveOrderStock(order as unknown as MarketOrderAllocation, true, session,id,actor,self?'Out for delivery':'Courier handover');
          else for(const item of order.lines||[]){
            const productId=this.id(item.productId);
            const product=await this.db.collection('products').findOne({_id:productId},{session});
            const locationStock=product?.stockByLocation as Record<string,number>|undefined;
            const allocated=locationStock&&Object.values(locationStock).some(count=>count>0);
            if(allocated&&(locationStock[warehouseId]||0)<item.qty)throw new BadRequestException('This dispatch location does not hold enough units. Review the stock allocation.');
            const result=await this.db.collection('products').updateOne({_id:productId,stock:{$gte:item.qty},reserved:{$gte:item.qty}},{$inc:{stock:-item.qty,reserved:-item.qty,...(allocated?{['stockByLocation.'+warehouseId]:-item.qty}:{})}},{session});
            if(!result.matchedCount)throw new BadRequestException('This order has an inventory discrepancy. Review the stock before dispatch.');
            await this.db.collection('inventory_events').insertOne({productId:item.productId,delta:-item.qty,reservedDelta:-item.qty,reason:'Reserved stock dispatched',actor,orderId:id,createdAt:new Date()},{session});
          }
          if (local) await this.markets.audit('market_stock_dispatched', order.marketCode, actor, id, 'Reserved units dispatched from the assigned warehouse', session);
          changes.stockDisposition='dispatched';
        }
        if(changed&&target==='cancelled'){
          if(order.paymentMethod==='card'||order.sandbox!==true&&(!cod||!['pending','unpaid'].includes(order.paymentStatus)))throw new BadRequestException('Use the payment review process for this cancellation.');
          if (local) await this.markets.moveOrderStock(order as unknown as MarketOrderAllocation, false, session,id,actor,'Order cancelled before dispatch');
          else for(const line of order.lines||[]){
            const reserve=order.stockDisposition==='reserved';
            const result=await this.db.collection('products').updateOne({_id:this.id(line.productId),...(reserve?{reserved:{$gte:line.qty}}:{})},{$inc:reserve?{reserved:-line.qty}:{stock:line.qty}},{session});
            if(!result.matchedCount)throw new BadRequestException('This order has an inventory discrepancy. Review the stock before cancellation.');
            await this.db.collection('inventory_events').insertOne({productId:line.productId,delta:reserve?0:line.qty,...(reserve?{reservedDelta:-line.qty}:{}),reason:order.sandbox?'sandbox cancellation':'unpaid COD cancellation',actor,orderId:id,createdAt:new Date()},{session});
          }
          if (local) await this.markets.audit('market_reservation_released', order.marketCode, actor, id, 'Order cancelled', session);
          if(managed)changes.stockDisposition='released';
        }
        if(local&&handover)Object.assign(changes,{'shipment.stage':self?'out_for_delivery':'handed_to_courier','shipment.handedOverAt':occurredAt,'shipment.lastCarrierEventAt':occurredAt,'shipment.handedOverBy':actor,trackingReference});
        if(local&&order.shipment&&delivery)Object.assign(changes,{'shipment.stage':delivery,'shipment.lastCarrierEventAt':occurredAt});
        if(local&&order.shipment&&changed&&target==='cancelled')changes['shipment.stage']='cancelled';
        const trackingChanged = (body.trackingReference !== undefined && trackingReference !== order.trackingReference) ||
          (body.trackingUrl !== undefined && changes.trackingUrl !== order.trackingUrl);
        if (body.trackingReference !== undefined) changes.trackingReference = trackingReference;
        if (order.shippingContract && cod && changed && target === 'delivered') changes.codReconciliation = 'awaiting_reconciliation';
        await this.db.collection('orders').updateOne({_id:order._id},{$set:{...changes,updatedAt:now,...(changed&&target==='cancelled'?{cancelledAt:now}:{}),...(handover?{dispatchedAt:occurredAt}:{}),...(changed&&target==='delivered'?{deliveredAt:occurredAt}:{})}},{session});
        if(changed||Object.keys(body).some(key=>key!=='status')){
          const action=changed?'order_'+target:delivery?'delivery_'+delivery:body.notes!==undefined?'internal_note_updated':'shipping_information_updated';
          const shipmentState=delivery || (changed&&target==='dispatched'?self?'out_for_delivery':'handed_to_courier':undefined);
          const shipment=shipmentState ? { id, status:shipmentState, timeZone:markets[(order.marketCode || order.country)==='BD'?'BD':'GB'].timeZone,
            source:'manual_carrier_record', courierReference:trackingReference, evidenceState:evidence?'recorded':'handover_recorded', ...(location?{location}:{}) } : undefined;
          const source=shipment||trackingChanged?'manual_carrier_record':undefined;
          const metadata=source?{source,occurredAt}: {};
          await this.db.collection('order_events').insertOne({orderId:id,action,actor,createdAt:now,...metadata,...(evidence?{evidence}:{}),...(shipment?{shipment}:{})},{session});
          await this.db.collection('audit_logs').insertOne({actor,action,kind:'orders',recordId:id,marketCode:order.marketCode || order.country,previous:order.status,next:target,createdAt:now,...metadata},{session});
        }
        if(changed&&(target==='dispatched'||target==='delivered'||target==='cancelled')){
          await this.notifications.enqueue(order, target, session);
        } else if ((trackingChanged||delivery) && ['dispatched','delivered'].includes(target)) {
          await this.notifications.enqueue(order, 'trackingUpdated', session, now.toISOString());
        }
      });
      return {status:'saved'};
    } finally {await session.endSession();}
  }
  async collect(id:string,input:unknown,actor:string,scope:Record<string,unknown> = {},requireReport=false){
    const proof=fields(input,['reference','amountMinor','settledOn','recordDiscrepancy']);
    const reference=proof.reference;
    if(typeof reference!=='string'||reference.trim().length<3||reference.length>120)throw new BadRequestException('Enter a collection or reconciliation reference');
    const session=await this.db.startSession();
    let resultStatus='sandbox_collected';
    try{await session.withTransaction(async()=>{
      resultStatus='sandbox_collected';
      const order=await this.db.collection('orders').findOne({_id:this.id(id),...scope},{session});
      if(!order)throw new NotFoundException('Order not found');
      if((order.paymentMethod||order.payment?.method)!=='CASH_ON_DELIVERY'||order.status==='cancelled')throw new BadRequestException('This order is not eligible for COD collection');
      if(order.sandbox!==true)throw new BadRequestException('Live COD reconciliation awaits merchant activation');
      if(!sandboxCheckoutEnabled(this.db.host))throw new BadRequestException('Sandbox reconciliation is available only in the isolated test environment.');
      if(order.paymentStatus==='sandbox_collected'){
        if(order.collection?.reference===reference.trim() && (!order.shippingContract ||
          order.collection.amountMinor===proof.amountMinor && order.collection.settledOn===proof.settledOn))return;
        throw new ConflictException('A different settlement has already been recorded for this order.');
      }
      if(!['pending','unpaid'].includes(order.paymentStatus))throw new BadRequestException('Collection has already been recorded');
      if((requireReport||order.financeVersion===4)&&order.marketCode==='BD'&&!order.courierCollection)throw new BadRequestException('Record the courier’s cash collection report first.');
      if((requireReport||order.financeVersion===4)&&order.courierCollection?.amountMinor!==order.totalPence&&(proof.recordDiscrepancy!==true||proof.amountMinor===order.totalPence))
        throw new BadRequestException('The courier cash report does not match the order total.');
      if(order.shippingContract && (order.status !== 'delivered' || !['awaiting_reconciliation','collection_exception'].includes(order.codReconciliation))) throw new BadRequestException('Confirm delivery before reconciling this COD order.');
      const now=new Date();
      const confirmed: Record<string, unknown> = {};
      if (order.shippingContract) {
        const code = marketCode(order.marketCode);
        const amountMinor = whole(proof.amountMinor, 'settlement amount');
        if(order.currency!==markets[code].currency||amountMinor!==order.totalPence&&proof.recordDiscrepancy!==true)throw new BadRequestException('Enter the full collected amount or record a discrepancy in the order currency.');
        const settledOn = String(proof.settledOn ?? '');
        const settlementDate = new Date(settledOn+'T00:00:00Z');
        const localDate = new Intl.DateTimeFormat('en-CA',{timeZone:markets[code].timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
        if(!/^\d{4}-\d{2}-\d{2}$/.test(settledOn) || !Number.isFinite(+settlementDate) || settlementDate.toISOString().slice(0,10)!==settledOn ||
           !order.deliveredAt || settledOn<localDate.format(new Date(order.deliveredAt)) || settledOn>localDate.format(now)) {
          throw new BadRequestException('Enter a settlement date from the delivery date through today in this market.');
        }
        Object.assign(confirmed,{amountMinor,currency:order.currency,settledOn});
        if(amountMinor!==order.totalPence){
          const referenceText=reference.trim();
          const type=amountMinor<order.totalPence?'shortfall':'overpayment';
          resultStatus='collection_exception';
          if(order.collectionException?.reference===referenceText && order.collectionException.amountMinor===amountMinor && order.collectionException.settledOn===settledOn)return;
          const record={reference:referenceText,amountMinor,currency:order.currency,settledOn,type,actor,createdAt:now};
          await this.recordCodReference(order.marketCode,referenceText,session);
          await this.db.collection('orders').updateOne({_id:order._id},{$set:{codReconciliation:'collection_exception',collectionException:record,updatedAt:now}},{session});
          await this.db.collection('order_events').insertOne({orderId:id,action:'sandbox_cod_'+type,actor,createdAt:now},{session});
          await this.markets.audit('sandbox_cod_discrepancy',code,actor,id,'Settlement report did not match the order total',session,{reference:referenceText,type,amountMinor});
          return;
        }
        await this.recordCodReference(order.marketCode,reference.trim(),session);
      }
      await this.db.collection('orders').updateOne({_id:order._id},{$set:{paymentStatus:'sandbox_collected','payment.status':'sandbox_collected',...(order.shippingContract ? { codReconciliation: 'sandbox_verified' } : {}),collection:{reference:reference.trim(),actor,createdAt:now,sandbox:true,...confirmed},updatedAt:now}},{session});
      await this.notifications.enqueue(order, 'paymentConfirmed', session);
      await this.db.collection('order_events').insertOne({orderId:id,action:'sandbox_cod_collection_recorded',actor,createdAt:now},{session});
      await this.db.collection('audit_logs').insertOne({actor,action:'sandbox_cod_collection_recorded',kind:'orders',recordId:id,marketCode:order.marketCode || order.country,createdAt:now},{session});
    });return {status:resultStatus};}finally{await session.endSession();}
  }
  private async recordCodReference(market:string,reference:string,session:ClientSession){
    try {
      await this.db.collection<{_id:string}>('sandbox_cod_receipts').insertOne({_id:market+':'+reference.toUpperCase()},{session});
    } catch(error){
      if((error as {code?:number}).code===11000)throw new BadRequestException('This collection reference has already been used in this market.');
      throw error;
    }
  }
}
