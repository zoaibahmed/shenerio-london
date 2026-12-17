import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { matchesGuestAccess } from './guest-orders';
import { MarketService } from './market.service';
import { Market, marketMidnight, marketOrderFilter, markets } from './markets';
import { OrderNotifications } from './order-notifications.service';
import { bankSettingsCollection, fields, line, whole } from './store-settings';
import { confirmedPaymentFilter, confirmedPaymentTime, dashboardPaymentProblem, transactionMethods, transactionPaymentStates } from './transaction-filters';

const captured = ['paid','sandbox_confirmed','sandbox_collected'];
const waiting = ['unpaid','pending','processing'];
const transactionStatuses = ['pending','processing','successful','failed','partially_refunded','refunded'];
const queueFilters: Record<string,Record<string,unknown>> = {
  received:{paymentStatus:{$in:captured}},
  waiting:{paymentStatus:{$in:waiting},status:{$ne:'cancelled'},paymentMethod:{$ne:'CASH_ON_DELIVERY'}},
  cash:{paymentMethod:'CASH_ON_DELIVERY',status:'delivered',paymentStatus:{$in:['pending','unpaid']}},
  problems:{$or:[{paymentReviewRequired:true},{paymentStatus:'failed'},{codReconciliation:'collection_exception'},{'courierCollection.difference':{$exists:true,$ne:0}},{'bankTransfer.state':{$in:['mismatch','late','expired']}},{'paymentDispute.status':{$in:['open','lost']}}]},
};
const orderFields = {reference:1,marketCode:1,createdAt:1,deliveryState:1,status:1,paymentStatus:1,paymentMethod:1,totalPence:1,currency:1,
  sandbox:1,guest:1,courierName:1,deliveredAt:1,refundedPence:1,sandboxRefundedPence:1,refundStatus:1,paymentReviewRequired:1,
  codReconciliation:1,'courierCollection.reference':1,'courierCollection.amountMinor':1,'courierCollection.reportedOn':1,'courierCollection.difference':1,
  'collection.reference':1,'collection.amountMinor':1,'collection.settledOn':1,'collectionException.amountMinor':1,
  'bankTransfer.state':1,'bankTransfer.reportedReference':1,'bankTransfer.receipt.reference':1,'bankTransfer.receipt.amountMinor':1,'bankTransfer.receipt.receivedOn':1,
  paymentHoldExpiresAt:1,'payment.provider':1,'payment.providerReference':1,'paymentDispute.status':1};
const refundStates=['requested','authorised','received','inspected','refund_approved','settled','sandbox_refund_recorded'];
type BankDraft={ holder:string;bankName:string;account:string;sortCode:string;reference:string;deadlineHours:number|null;updatedAt:Date };
type BankSetup={_id:string;instructions:string;holdHours:number;sandboxEnabled:boolean;approvedAt:Date;draft?:BankDraft};
export function publicBankTransfer(order:Record<string,unknown>){
  if(order.paymentMethod!=='BANK_TRANSFER'||order.sandbox!==true||!order.bankTransfer)return undefined;
  const bank=order.bankTransfer as {state:string;instructions?:string};
  if(!['awaiting','reported'].includes(bank.state))return {state:bank.state};
  if(order.status==='cancelled')return {state:'cancelled'};
  if(!(+new Date(order.paymentHoldExpiresAt as string)>Date.now()))return {state:'expired'};
  return {state:bank.state,...(order.paymentStatus==='pending'?{instructions:bank.instructions,holdExpiresAt:order.paymentHoldExpiresAt}:{})};
}

@Injectable()
export class FinanceService {
  constructor(@InjectConnection() private readonly db:Connection,private readonly markets:MarketService,private readonly notifications:OrderNotifications){}
  private id(value:string) {
    if(!/^[a-f0-9]{24}$/i.test(value))throw new BadRequestException('Choose a valid record.');
    return new Types.ObjectId(value);
  }
  private scope(market:Market, sandbox:boolean) {
    if(sandbox&&!this.markets.reviewWorkspace())throw new ForbiddenException('Test records are available only in the isolated test store.');
    return {...marketOrderFilter(market),currency:markets[market].currency,sandbox:sandbox?true:{$ne:true}};
  }
  private get orders(){return this.db.collection('orders');}
  private get refunds(){return this.db.collection('order_returns');}
  private get bank(){return this.db.collection<BankSetup>(bankSettingsCollection);}
  async transactions(market:Market,query:Record<string,string>,access:{email:boolean;returnsOnly:boolean},id?:string) {
    if(Object.values(query).some(value=>typeof value!=='string'))throw new BadRequestException('Choose valid transaction filters.');
    if(query.status&&!transactionStatuses.includes(query.status))throw new BadRequestException('Choose a valid payment status.');
    const test=query.dataset==='test';
    const scope=id&&this.markets.reviewWorkspace()?{...marketOrderFilter(market),currency:markets[market].currency}:this.scope(market,test);
    const base={...scope,paymentMethod:{$in:transactionMethods},
      paymentStatus:{$in:transactionPaymentStates},...(query.attention==='1'?dashboardPaymentProblem:{}),...(id?{_id:this.id(id)}:{})};
    const q=query.q?.trim().slice(0,100).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const dates:Record<string,Date>={};
    for(const key of ['from','to']){
      if(!query[key])continue;
      const date=new Date(query[key]+'T00:00:00.000Z');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(query[key])||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==query[key])
        throw new BadRequestException('Choose a valid transaction date.');
      dates[key==='from'?'$gte':'$lt']=marketMidnight(new Date(+date+(key==='to'?86400000:0)),market);
    }
    if(dates.$gte&&dates.$lt&&dates.$gte>=dates.$lt)throw new BadRequestException('The end date must follow the start date.');
    const page=Math.max(1,Math.min(10000,Math.floor(Number(query.page)||1))),limit=20;
    const clauses=[
      {$match:base},
      ...(query.captured==='1'?[{$match:confirmedPaymentFilter}]:[]),
      {$set:{
        orderId:{$toString:'$_id'},customerName:{$ifNull:['$deliveryAddress.name','$customerName',null]},
        refundTotal:{$ifNull:[{$cond:['$sandbox','$sandboxRefundedPence',{$ifNull:['$refundedPence','$refundPence']}]},0]},
        activityAt:query.captured==='1'?confirmedPaymentTime:{$ifNull:['$payment.paidAt','$payment.lastEventAt','$paidAt','$collection.createdAt','$bankTransfer.receipt.at','$createdAt']},
        paymentReference:{$ifNull:['$payment.transactionId','$payment.providerReference','$bankTransfer.receipt.reference','$collection.reference',null]},
      }},
      ...(query.captured==='1'?[{$match:{activityAt:{$type:'date'}}}]:[]),
      {$set:{transactionStatus:{$switch:{branches:[
        {case:{$or:[{$eq:['$paymentStatus','refunded']},{$and:[{$gt:['$refundTotal',0]},{$gte:['$refundTotal','$totalPence']}]}]},then:'refunded'},
        {case:{$gt:['$refundTotal',0]},then:'partially_refunded'},
        {case:{$in:['$paymentStatus',captured]},then:'successful'},
        {case:{$eq:['$paymentStatus','processing']},then:'processing'},
        {case:{$or:[{$eq:['$paymentStatus','failed']},{$eq:[{$type:'$payment.lastAttemptFailedAt'},'date']}]},then:'failed'},
      ],default:'pending'}}}},
      ...(query.status?[{$match:{transactionStatus:query.status}}]:[]),
      ...(Object.keys(dates).length?[{$match:{activityAt:dates}}]:[]),
      ...(q?[{$match:{$or:['orderId','reference','customerName','paymentReference','payment.providerReference',...(access.email?['email']:[])].map(key=>({[key]:{$regex:q,$options:'i'}}))}}]:[]),
      ...(access.returnsOnly?[this.returnReferences(market),{$match:{'refunds.0':{$exists:true}}}]:[]),
      {$sort:{activityAt:-1 as const,_id:-1 as const}},
      {$facet:{items:[{$skip:(page-1)*limit},{$limit:limit},
        ...(!access.returnsOnly&&id?[this.returnReferences(market)]:[]),
        {$project:{orderId:1,reference:1,customerName:1,...(access.email?{email:1}:{}),totalPence:1,currency:1,sandbox:1,
          paymentMethod:1,paymentReference:1,'payment.providerReference':1,'payment.merchantAccountId':1,transactionStatus:1,activityAt:1,refundTotal:1,refundStatus:1,
          paymentReviewRequired:1,refunds:1,createdAt:1,'payment.failureCode':1,'payment.lastAttemptFailedAt':1,
        }}],count:[{$count:'total'}]}},
    ];
    const result=await this.orders.aggregate(clauses).next();
    if(!id)return {items:result?.items??[],total:result?.count?.[0]?.total??0,page,limit,sandbox:test};
    if(!result?.items?.length)throw new NotFoundException('Transaction not found in this country.');
    const history=await this.db.collection('order_events').find({
      orderId:id,action:{$in:['verified_provider_payment_paid','verified_provider_payment_failed','verified_provider_payment_processing','card_attempt_failed','payment_after_stock_hold_review_required','provider_refund_verified','provider_refund_failed','provider_refund_pending']},
    },{projection:{action:1,createdAt:1}}).sort({createdAt:-1}).limit(20).toArray();
    return {...result.items[0],history};
  }

  private returnReferences(market:Market) {
    return {$lookup:{from:'order_returns',localField:'orderId',foreignField:'orderId',pipeline:[
      {$match:{marketCode:market,currency:markets[market].currency,type:'return'}},
      {$sort:{updatedAt:-1 as const}},{$limit:20},
      {$project:{status:1,refundPence:1,refundProcessingStatus:1}},
    ],as:'refunds'}};
  }
  async detail(market:Market,id:string){
    const base={_id:this.id(id),...marketOrderFilter(market),currency:markets[market].currency};
    const order=await this.orders.findOne({...base,...(!this.markets.reviewWorkspace()?{sandbox:{$ne:true}}:{})},{projection:orderFields});
    if(!order)throw new NotFoundException('Payment record not found.');
    return order;
  }
  async refundDetail(market:Market,id:string){
    const row=await this.refunds.findOne({_id:this.id(id),marketCode:market,currency:markets[market].currency,type:'return',
      ...(!this.markets.reviewWorkspace()?{sandbox:{$ne:true}}:{})},
      {projection:{orderId:1,reference:1,status:1,currency:1,refundPence:1,sandbox:1,createdAt:1,updatedAt:1,refundProcessingStatus:1,refundSubmittedAt:1,settledAt:1}});
    if(!row)throw new NotFoundException('Refund record not found.');
    const order=await this.orders.findOne({_id:this.id(row.orderId),...marketOrderFilter(market),currency:markets[market].currency,sandbox:row.sandbox===true},
      {projection:{'payment.provider':1}});
    return {...row,paymentProvider:order?.payment?.provider};
  }

  async list(market:Market,query:Record<string,string>) {
    if(Object.values(query).some(value=>typeof value!=='string'))throw new BadRequestException('Choose valid filters.');
    const page=Math.max(1,Math.min(10000,Math.floor(Number(query.page)||1))),limit=20;
    const sandbox=query.dataset==='test';
    const scope=this.scope(market,sandbox);
    const view=query.view||'received';
    const q=query.q?.trim().slice(0,100).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const dateFilter:{$gte?:Date;$lt?:Date}={};
    for(const key of ['from','to'] as const)if(query[key]){
      const value=query[key],start=new Date(value+'T00:00:00.000Z');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(+start)||start.toISOString().slice(0,10)!==value)throw new BadRequestException('Choose a valid date.');
      if(key==='from')dateFilter.$gte=marketMidnight(start,market);
      else dateFilter.$lt=marketMidnight(new Date(+start+86400000),market);
    }
    if(dateFilter.$gte&&dateFilter.$lt&&dateFilter.$gte>=dateFilter.$lt)throw new BadRequestException('The end date must follow the start date.');
    const dates=Object.keys(dateFilter).length?{createdAt:dateFilter}:{};
    const refundScope={marketCode:market,currency:markets[market].currency,sandbox:scope.sandbox,type:'return'};
    const [received,waitingCount,cash,problems,refundCount]=await Promise.all([
      this.orders.aggregate([{$match:{$and:[scope,queueFilters.received]}},{$group:{_id:null,count:{$sum:1},gross:{$sum:'$totalPence'},refunds:{$sum:{$ifNull:[sandbox?'$sandboxRefundedPence':'$refundedPence',0]}}}}]).next(),
      this.orders.countDocuments({$and:[scope,queueFilters.waiting]}),
      this.orders.countDocuments({$and:[scope,queueFilters.cash]}),
      this.orders.countDocuments({$and:[scope,queueFilters.problems]}),
      this.refunds.countDocuments({...refundScope,status:{$in:['inspected','refund_approved']}}),
    ]);
    const counts={received:received?.count??0,waiting:waitingCount,cash,problems,refunds:refundCount};
    const summary={gross:received?.gross??0,verifiedRefunds:received?.refunds??0,currency:markets[market].currency,sandbox,testAvailable:this.markets.reviewWorkspace(),counts};
    if(view==='refunds'){
      const filter={...refundScope,...dates,status:{$in:refundStates},...(q?{reference:{$regex:q,$options:'i'}}:{})};
      const [items,total]=await Promise.all([
        this.refunds.find(filter,{projection:{orderId:1,reference:1,status:1,currency:1,refundPence:1,sandbox:1,
          createdAt:1,updatedAt:1,refundProcessingStatus:1,refundSubmittedAt:1,settledAt:1}}).sort({updatedAt:-1,_id:-1}).skip((page-1)*limit).limit(limit).toArray(),
        this.refunds.countDocuments(filter),
      ]);
      return {...summary,page,limit,total,items};
    }
    if(!Object.hasOwn(queueFilters,view))throw new BadRequestException('Choose a payment view.');
    const filters:Record<string,unknown>[]=[scope,queueFilters[view],dates];
    if(q)filters.push({$or:['reference','payment.providerReference','bankTransfer.receipt.reference','collection.reference','courierCollection.reference'].map(key=>({[key]:{$regex:q,$options:'i'}}))});
    if(query.method){
      if(!['card','sandbox','CASH_ON_DELIVERY','BANK_TRANSFER'].includes(query.method))throw new BadRequestException('Choose an available method.');
      filters.push({paymentMethod:query.method});
    }
    const filter={$and:filters};
    const [items,total]=await Promise.all([
      this.orders.find(filter,{projection:orderFields}).sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit).toArray(),
      this.orders.countDocuments(filter),
    ]);
    return {...summary,page,limit,total,items};
  }

  async bankStatus() {
    const setup=await this.bank.findOne({_id:'GB'});
    const draft=setup?.draft;
    return {saved:Boolean(setup?.instructions),sandboxEnabled:setup?.sandboxEnabled??false,holdHours:setup?.holdHours,
      approvedAt:setup?.approvedAt,testAvailable:this.markets.reviewWorkspace(),liveAvailable:false,
      draft:draft?{holder:draft.holder,bankName:draft.bankName,accountEnding:draft.account.slice(-4),sortCodeSaved:Boolean(draft.sortCode),
        reference:draft.reference,deadlineHours:draft.deadlineHours,updatedAt:draft.updatedAt}:null};
  }
  async saveBankDraft(input:unknown,actor:string) {
    const data=fields(input,['holder','bankName','account','sortCode','reference','deadlineHours','updatedAt']);
    const holder=line(data.holder,'account holder',120,true),bankName=line(data.bankName,'bank name',120,true);
    const account=line(data.account??'','account number',15).replaceAll(' ','');
    const sortCode=line(data.sortCode??'','sort code',12).replace(/[\s-]/g,'');
    if(account&&!/^\d{8}$/.test(account))throw new BadRequestException('Enter an eight-digit UK account number.');
    if(sortCode&&!/^\d{6}$/.test(sortCode))throw new BadRequestException('Enter a six-digit UK sort code.');
    if(Boolean(account)!==Boolean(sortCode))throw new BadRequestException('Enter both the account number and sort code when replacing bank details.');
    const deadlineHours=data.deadlineHours===null?null:whole(data.deadlineHours,'payment deadline in hours',1);
    if(deadlineHours!==null&&deadlineHours>168)throw new BadRequestException('Enter a payment deadline between 1 and 168 hours.');
    const reference=line(data.reference,'reference instructions',500);
    await this.markets.transaction(async session=>{
      const existing=(await this.bank.findOne({_id:'GB'},{session}))?.draft;
      if((existing?.updatedAt?.toISOString()??null)!==(data.updatedAt??null))
        throw new ConflictException('Bank details changed. Reload before editing them.');
      if(!account&&!existing)throw new BadRequestException('Enter the account number and sort code for this draft.');
      if(!account&&existing&&(existing.holder!==holder||existing.bankName!==bankName))
        throw new BadRequestException('Re-enter the account number and sort code when changing the account holder or bank.');
      const draft:BankDraft={holder,bankName,account:account||existing!.account,sortCode:sortCode||existing!.sortCode,reference,deadlineHours,updatedAt:new Date()};
      await this.bank.updateOne({_id:'GB'},{$set:{draft}},{upsert:true,session});
      await this.audit('GB','GB',actor,'bank_transfer_draft_saved',session);
    });
    return this.bankStatus();
  }
  async bankPreview(session?:ClientSession) {
    if(!this.markets.reviewWorkspace())return null;
    return this.bank.findOne({_id:'GB',sandboxEnabled:true},{session});
  }
  async saveBank(input:unknown,actor:string) {
    const {instructions,holdHours,enabled}=fields(input,['instructions','holdHours','enabled']);
    if(!this.markets.reviewWorkspace())throw new ForbiddenException('Bank transfer is available for isolated rehearsal only.');
    if(typeof enabled!=='boolean')throw new BadRequestException('Choose a valid setup state.');
    const duration=whole(holdHours,'Stock hold in hours',1);
    if(duration>168)throw new BadRequestException('Enter a stock hold between 1 and 168 hours.');
    const text=line(instructions,'Test payment instructions',1000,true);
    await this.markets.transaction(async session=>{
      await this.bank.updateOne({_id:'GB'},{$set:{instructions:text,holdHours:duration,approvedAt:new Date(),sandboxEnabled:enabled}},{upsert:true,session});
      await this.audit('GB','GB',actor,'test_bank_instructions_approved',session);
    });
    return this.bankStatus();
  }
  private async audit(market:Market,id:string,actor:string,action:string,session:ClientSession){
    await this.db.collection('audit_logs').insertOne({marketCode:market,kind:'finance',recordId:id,actor,action,createdAt:new Date()},{session});
  }
  private async evidence(market:Market,method:string,mode:'test'|'live',ref:string,orderId:string,amountMinor:number,session:ClientSession) {
    try {
      await this.db.collection<{_id:string;marketCode:Market;method:string;mode:'test'|'live';orderId:string;amountMinor:number;createdAt:Date}>('finance_receipts').insertOne({
        _id:JSON.stringify([market,method,mode,ref.toUpperCase()]),marketCode:market,method,mode,orderId,amountMinor,createdAt:new Date(),
      },{session});
    }catch(error){
      if((error as {code?:number}).code===11000)throw new ConflictException('This receipt has already been used.');
      throw error;
    }
  }
  async bankReport(input:unknown,customerId?:string){
    const {orderReference,accessCode,bankReference}=fields(input,['orderReference','accessCode','bankReference']);
    const expected=line(orderReference,'Order reference',100,true).toUpperCase();
    const reportedReference=line(bankReference,'Bank transfer reference',100,true);
    if(!this.markets.reviewWorkspace())throw new ForbiddenException('Bank transfer is not open for production orders.');
    return this.markets.transaction(async session=>{
      const order=await this.orders.findOne({reference:expected,marketCode:'GB',currency:'GBP',sandbox:true,paymentMethod:'BANK_TRANSFER',
        ...(customerId?{customerId}:{guest:true,guestAccessVersion:1})},{session});
      if(!order||(!customerId&&!matchesGuestAccess(order,line(accessCode,'Private order code',80,true))))throw new NotFoundException('Check your order reference and access.');
      if(order.status==='cancelled'||!(+new Date(order.paymentHoldExpiresAt)>Date.now())||!waiting.includes(order.paymentStatus))throw new BadRequestException('This order can no longer accept a transfer report. Contact Customer Care.');
      if(order.bankTransfer?.reportedReference===reportedReference)return {status:'reported'};
      if(!['awaiting','reported'].includes(order.bankTransfer?.state))throw new ConflictException('Finance is already reviewing this transfer.');
      await this.orders.updateOne({_id:order._id},{$set:{'bankTransfer.reportedReference':reportedReference,'bankTransfer.reportedAt':new Date(),'bankTransfer.state':'reported'}},{session});
      await this.audit('GB',String(order._id),customerId??'guest','bank_transfer_reported',session);
      return {status:'reported'};
    });
  }
  async confirmBank(market:Market,id:string,input:unknown,actor:string) {
    if(market!=='GB'||!this.markets.reviewWorkspace())throw new ForbiddenException('UK bank verification is available for isolated rehearsal only.');
    const {reference,amountMinor,receivedOn}=fields(input,['reference','amountMinor','receivedOn']);
    const ref=line(reference,'Bank statement reference',100,true),amount=whole(amountMinor,'Received amount',1);
    const issuedOn=this.receiptDate('GB',receivedOn);
    return this.markets.transaction(async session=>{
      const order=await this.orders.findOne({_id:this.id(id),...this.scope('GB',true),paymentMethod:'BANK_TRANSFER'},{session});
      if(!order)throw new NotFoundException('Bank transfer order not found.');
      if(order.bankTransfer?.receipt?.reference===ref&&order.bankTransfer.receipt.amountMinor===amount&&order.bankTransfer.receipt.receivedOn===issuedOn)return {status:order.bankTransfer.state};
      if(!waiting.includes(order.paymentStatus))throw new ConflictException('This payment has already been confirmed.');
      if(issuedOn<this.localDate('GB',new Date(order.createdAt)))throw new BadRequestException('Enter the date funds reached the bank after the order was placed.');
      const now=new Date();
      const state=order.status==='cancelled'||order.stockDisposition!=='reserved'||!(+new Date(order.paymentHoldExpiresAt)>+now)?'late':amount!==order.totalPence?'mismatch':'confirmed';
      await this.evidence('GB','bank','test',ref,id,amount,session);
      await this.orders.updateOne({_id:order._id},{$set:{'bankTransfer.state':state,'bankTransfer.receipt':{reference:ref,amountMinor:amount,receivedOn:issuedOn,actor,at:now},
        paymentReviewRequired:state!=='confirmed',updatedAt:now,...(state==='confirmed'?{paymentStatus:'sandbox_confirmed','payment.status':'sandbox_confirmed'}:{})}},{session});
      await this.audit('GB',id,actor,'bank_transfer_'+state,session);
      await this.db.collection('order_events').insertOne({orderId:id,action:'bank_transfer_'+state,actor,createdAt:now},{session});
      if(state==='confirmed')await this.notifications.enqueue(order,'paymentConfirmed',session);
      return {status:state};
    });
  }
  localDate(market:Market,date:Date) {
    return new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:markets[market].timeZone}).format(date);
  }
  private receiptDate(market:Market,value:unknown) {
    const date=line(value,'Date funds were recorded',10,true);
    const parsed=new Date(date+'T00:00:00.000Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==date||date>this.localDate(market,new Date()))
      throw new BadRequestException('Enter a valid recorded date through today.');
    return date;
  }
  async reportCash(market:Market,id:string,input:unknown,actor:string) {
    if(market!=='BD'||!this.markets.reviewWorkspace())throw new ForbiddenException('Cash collection rehearsal is available in the isolated Bangladesh workspace.');
    const {reference,amountMinor,reportedOn}=fields(input,['reference','amountMinor','reportedOn']);
    const ref=line(reference,'Courier collection report reference',100,true),amount=whole(amountMinor,'Cash reported by courier');
    const observed=this.receiptDate(market,reportedOn);
    return this.markets.transaction(async session=>{
      const order=await this.orders.findOne({_id:this.id(id),...this.scope(market,true),paymentMethod:'CASH_ON_DELIVERY',status:'delivered'},{session});
      if(!order)throw new NotFoundException('Delivered cash-on-delivery order not found.');
      if(!order.deliveredAt||observed<this.localDate(market,new Date(order.deliveredAt)))throw new BadRequestException('Use a courier report dated on or after delivery.');
      if(order.courierCollection?.reference===ref&&order.courierCollection.amountMinor===amount&&order.courierCollection.reportedOn===observed)return {status:'reported'};
      if(!waiting.includes(order.paymentStatus))throw new ConflictException('This order already has a confirmed payment.');
      await this.evidence(market,'courier-report','test',ref,id,amount,session);
      await this.orders.updateOne({_id:order._id},{$set:{courierCollection:{reference:ref,amountMinor:amount,reportedOn:observed,difference:amount-order.totalPence,actor},updatedAt:new Date()}},{session});
      await this.audit(market,id,actor,'courier_cash_reported',session);
      return {status:'reported'};
    });
  }
}
