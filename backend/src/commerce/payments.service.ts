import { Injectable, ForbiddenException, BadRequestException, BadGatewayException, ConflictException, Inject, Optional, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { Market, markets } from './markets';
import { OrderNotifications } from './order-notifications.service';
export interface PaymentConfirmation {
  provider: string;
  status: "sandbox_confirmed" | "pending";
  method?: "sandbox" | "CASH_ON_DELIVERY";
  amountPence: number;
  live: false;
}
export interface PaymentAdapter {
  confirm(amountPence: number): Promise<PaymentConfirmation>;
}
// Future integrations must use provider-owned fields/session tokens, never raw card data.
type ProviderEvent = {
  eventId: string; providerReference: string; orderReference: string;
  amountMinor: number; currency: 'GBP' | 'BDT'; merchantAccountId?:string;
};
type RefundEvent=ProviderEvent & {status:'refunded'|'refund_failed'|'refund_pending';caseId:string;providerRefundReference:string};
type CardEvent=ProviderEvent & {status:'paid'|'failed'|'processing'|'attempt_failed';transactionId?:string;occurredAt?:Date;expired?:boolean;failureCode?:string};
type DisputeEvent={status:'dispute';eventId:string;disputeStatus:'open'|'closed'|'lost';transactionId:string;disputeReference:string;occurredAt:Date;amountMinor:number;currency:'GBP'|'BDT';merchantAccountId?:string};
export type VerifiedPaymentEvent = CardEvent | RefundEvent | DisputeEvent;
type RefundRequest = {caseId:string;orderReference:string;providerReference:string;amountMinor:number;currency:'GBP'|'BDT';
  idempotencyKey:string;merchantAccountId?:string;transactionId?:string};
export interface HostedCardPaymentProvider {
  id: string;
  market: Market;
  sandbox?: boolean;
  redirectOrigins?: readonly string[];
  requiresSignature?: false;
  validateMerchant?(merchantAccountId?:string):Promise<void>;
  createHostedSession(order: { reference:string;amountMinor:number;currency:'GBP'|'BDT';idempotencyKey:string;expiresAt?:Date;email?:string;merchantAccountId?:string;
    deliveryAddress?: { name?:string; line1?:string; city?:string; postalCode?:string; phone?:string } }): Promise<{sessionId:string;providerReference:string;redirectUrl:string;merchantAccountId?:string}>;
  requestRefund?(refund: RefundRequest):Promise<{providerRefundReference:string;status?:'pending'|'failed'}>;
  verifyRefund?(refund: RefundRequest & {providerRefundReference:string}):Promise<RefundEvent>;
  expireHostedSession?(reference:string,merchantAccountId?:string):Promise<boolean>;
  verifyPaymentEvent(rawBody: Buffer, signature: string): Promise<VerifiedPaymentEvent | {ignored:true} | null>;
}
export const VERIFIED_PAYMENT_PROVIDERS = Symbol('VERIFIED_PAYMENT_PROVIDERS');

@Injectable()
export class ProviderPaymentEvents {
  constructor(@InjectConnection() private readonly db: Connection, private readonly notifications: OrderNotifications,
    @Optional() @Inject(VERIFIED_PAYMENT_PROVIDERS) private readonly providers: readonly HostedCardPaymentProvider[] = []) {}

  private provider(market: Market, providerId: string) {
    const provider = this.providers.find(item => item.id === providerId && item.market === market);
    if (!provider) throw new NotFoundException('Payment provider is not configured.');
    return provider;
  }
  private async gateway<T>(market:Market,provider:string,stage:'checkout'|'refund'|'cancellation',operation:()=>Promise<T>) {
    try{return await operation();}
    catch(error){
      if(error instanceof ConflictException)throw error;
      await this.db.collection('audit_logs').insertOne({kind:'payments',action:'provider_'+stage+'_failed',provider,marketCode:market,createdAt:new Date()});
      throw new BadGatewayException('The payment provider could not complete this request. Review its latest status before retrying.');
    }
  }

  // Opens payment for an existing pending order with stock held for it.
  async hostedSession(market: Market, providerId: string, orderId: string) {
    const provider = this.provider(market, providerId);
    const orders = this.db.collection('orders');
    const filter = { _id: new Types.ObjectId(orderId), marketCode:market, currency:markets[market].currency, sandbox:provider.sandbox===true,
      paymentMethod:'card', paymentStatus:'pending', status:'pending', 'payment.provider':providerId };
    const order = await orders.findOne(filter);
    if (!order || !Number.isSafeInteger(order.totalPence) || order.totalPence < 1) throw new NotFoundException('No eligible hosted payment order was found.');
    let expiresAt:Date|undefined;
    if (order.inventoryScheme === 'market-lots') {
      const now = new Date();
      const pending = await orders.findOneAndUpdate({...filter,stockDisposition:'reserved',$or:[{paymentHoldExpiresAt:{$exists:false}},{paymentHoldExpiresAt:{$gt:now}}]},
        [{$set:{paymentHoldExpiresAt:{$ifNull:['$paymentHoldExpiresAt',new Date(+now+(providerId.startsWith('stripe')?45:20)*60_000)]}}}],{returnDocument:'after',includeResultMetadata:true});
      if(!pending.value)throw new ConflictException('The stock hold ended. Return to checkout to check current availability.');
      expiresAt=pending.value.paymentHoldExpiresAt;
    }
    const hosted = await this.gateway(market,provider.id,'checkout',()=>provider.createHostedSession({ reference:order.reference, amountMinor:order.totalPence, currency:markets[market].currency, idempotencyKey:'checkout:'+orderId,expiresAt,email:typeof order.email==='string'?order.email:undefined,merchantAccountId:order.payment.merchantAccountId,deliveryAddress:order.deliveryAddress }));
    let validRedirect = false;
    try {
      const target = new URL(hosted.redirectUrl);
      validRedirect = target.protocol === 'https:' && !target.username && !target.password && provider.redirectOrigins?.includes(target.origin) === true;
    } catch { /* Invalid provider response. */ }
    if (!validRedirect || !hosted.providerReference || !hosted.sessionId) throw new BadRequestException('The provider returned an invalid hosted session.');
    const saved = await orders.updateOne({...filter,...(hosted.merchantAccountId?{'payment.merchantAccountId':{$in:[null,hosted.merchantAccountId]}}:{}),
      $or:[{'payment.providerReference':{$exists:false}},{'payment.providerReference':hosted.providerReference}]},
      {$set:{'payment.providerReference':hosted.providerReference,'payment.hostedSessionId':hosted.sessionId,
        ...(hosted.merchantAccountId?{'payment.merchantAccountId':hosted.merchantAccountId}:{})}});
    if (!saved.matchedCount) throw new ConflictException('The order payment changed. Review it before opening a session.');
    return { redirectUrl:hosted.redirectUrl };
  }

  // A provider request is separate from settlement and uses a stable case idempotency key.
  async submitApprovedRefund(market: Market, caseId: string) {
    const cases = this.db.collection('order_returns');
    const filter = { _id:new Types.ObjectId(caseId), marketCode:market, status:'refund_approved' };
    const item = await cases.findOne(filter);
    if (!item || !Number.isSafeInteger(item.refundPence) || item.refundPence < 1) throw new NotFoundException('No approved refund was found.');
    const order = await this.db.collection('orders').findOne({_id:new Types.ObjectId(item.orderId),marketCode:market,currency:markets[market].currency,sandbox:item.sandbox===true,paymentMethod:'card',paymentStatus:'paid'});
    if (!order?.payment?.providerReference) throw new BadRequestException('No verified card payment was found.');
    const provider = this.provider(market, order.payment.provider);
    if (!provider.requestRefund||(provider.sandbox===true)!==(order.sandbox===true)) throw new BadRequestException('This payment does not support a provider refund.');
    await provider.validateMerchant?.(order.payment.merchantAccountId);
    const refunded=order.sandbox?order.sandboxRefundedPence??0:order.refundedPence??order.refundPence??0;
    if(item.refundPence>order.totalPence-refunded||item.refundPence>(order.returnRefundApprovedPence??0))
      throw new BadRequestException('The approval exceeds the amount available to refund.');
    if(item.providerRefundReference)return {status:item.refundProcessingStatus==='failed'?'failed':'awaiting_settlement'};
    const claimed=await cases.findOneAndUpdate(filter,[{$set:{refundRequestedAt:{$ifNull:['$refundRequestedAt',new Date()]},refundProcessingStatus:{$ifNull:['$refundProcessingStatus','requesting']}}}],{returnDocument:'after',includeResultMetadata:true});
    if(!claimed.value||+claimed.value.refundRequestedAt<Date.now()-20*3600000)throw new ConflictException('Review this request with the provider before retrying.');
    const result = await this.gateway(market,provider.id,'refund',()=>provider.requestRefund!({caseId,orderReference:order.reference,providerReference:order.payment.providerReference,amountMinor:item.refundPence,currency:markets[market].currency,idempotencyKey:'refund:'+caseId,merchantAccountId:order.payment.merchantAccountId,transactionId:order.payment.transactionId}));
    if (!result.providerRefundReference) throw new BadRequestException('The provider did not return a refund reference.');
    const saved = await cases.updateOne({...filter,refundProcessingStatus:'requesting',providerRefundReference:{$exists:false}},
      {$set:{providerRefundReference:result.providerRefundReference,refundSubmittedAt:new Date(),refundProcessingStatus:result.status??'pending'}});
    if(saved.matchedCount)return {status:result.status==='failed'?'failed':'awaiting_settlement'};
    const current=await cases.findOne({_id:filter._id,marketCode:market,providerRefundReference:result.providerRefundReference});
    if (!current) throw new ConflictException('Review the latest refund state before retrying.');
    return {status:current.refundProcessingStatus==='failed'?'failed':'awaiting_settlement'};
  }

  async reconcileApprovedRefund(market:Market,caseId:string) {
    const item=await this.db.collection('order_returns').findOne({
      _id:new Types.ObjectId(caseId),marketCode:market,status:{$in:['refund_approved','settled']},providerRefundReference:{$type:'string'},
    });
    if(!item)throw new NotFoundException('No submitted refund was found.');
    const order=await this.db.collection('orders').findOne({_id:new Types.ObjectId(item.orderId),marketCode:market,currency:markets[market].currency,
      sandbox:item.sandbox===true,paymentMethod:'card',paymentStatus:'paid'});
    if(!order?.payment?.providerReference)throw new BadRequestException('No verified card payment was found.');
    const provider=this.provider(market,order.payment.provider);
    if(!provider.verifyRefund||(provider.sandbox===true)!==(item.sandbox===true))
      throw new BadRequestException('This provider does not support a refund status lookup.');
    const event=await provider.verifyRefund({caseId,orderReference:order.reference,providerReference:order.payment.providerReference,
      amountMinor:item.refundPence,currency:markets[market].currency,idempotencyKey:'refund:'+caseId,
      providerRefundReference:item.providerRefundReference,merchantAccountId:order.payment.merchantAccountId,transactionId:order.payment.transactionId});
    await this.acceptVerified(market,provider,event);
    return {status:event.status};
  }

  async cancelOpenPayment(market:Market,id:string){
    if(!Types.ObjectId.isValid(id))throw new BadRequestException('Choose an eligible order.');
    const filter={_id:new Types.ObjectId(id),marketCode:market,currency:markets[market].currency,paymentMethod:'card',paymentStatus:{$in:['pending','failed']},status:'pending'};
    const order=await this.db.collection('orders').findOne(filter);
    if(!order?.payment?.providerReference)throw new NotFoundException('No open provider checkout was found.');
    const provider=this.provider(market,order.payment.provider);
    if((provider.sandbox===true)!==(order.sandbox===true))throw new BadRequestException('The payment mode does not match this order.');
    if(!provider.expireHostedSession||!await this.gateway(market,provider.id,'cancellation',()=>provider.expireHostedSession!(order.payment.providerReference,order.payment.merchantAccountId)))throw new ConflictException('The payment could not be cancelled. Check its latest status.');
    await this.db.collection('orders').updateOne(filter,{$min:{paymentHoldExpiresAt:new Date()}});
    return {status:'expired'};
  }

  async accept(market: Market, providerId: string, rawBody?: Buffer, signature?: string) {
    const provider = this.provider(market, providerId);
    if (!rawBody?.length || (!signature && provider.requiresSignature !== false)) throw new UnauthorizedException();
    const event = await provider.verifyPaymentEvent(rawBody, signature ?? '');
    if (!event) throw new UnauthorizedException();
    if ('ignored' in event) return {received:true};
    return this.acceptVerified(market,provider,event);
  }

  private async acceptVerified(market:Market,provider:HostedCardPaymentProvider,event:VerifiedPaymentEvent) {
    const providerId=provider.id;
    if (!event.eventId || event.eventId.length > 200 ||
        event.currency !== markets[market].currency || !Number.isSafeInteger(event.amountMinor) || event.amountMinor < 1) {
      throw new BadRequestException('The verified event does not match the market payment requirements.');
    }
    if(event.status==='dispute')return this.recordDispute(market,providerId,event);
    if(!event.providerReference||!event.orderReference||!['paid','failed','attempt_failed','processing','refunded','refund_pending','refund_failed'].includes(event.status))
      throw new BadRequestException('The payment is missing its verified references.');
    const refund='caseId' in event;
    const eventKey = JSON.stringify([market, providerId, event.eventId]);
    const session = await this.db.startSession();
    try {
      return await session.withTransaction(async () => {
        const events = this.db.collection<{ _id: string; recordedAt: Date; outcome: string }>('verified_payment_events');
        if (await events.findOne({ _id: eventKey }, { session })) return { received: true };
        const orders = this.db.collection('orders');
        const order = await orders.findOne({
          marketCode: market, sandbox: provider.sandbox===true, reference: event.orderReference, currency: event.currency,
          ...(refund ? {paymentStatus:'paid'} : {totalPence:event.amountMinor}), paymentMethod: 'card', 'payment.provider': providerId,
          'payment.providerReference': event.providerReference,...(event.merchantAccountId?{'payment.merchantAccountId':{$in:[null,event.merchantAccountId]}}:{}),
        }, { session });
        if (!order) throw new BadRequestException('No matching order payment was found.');
        if ('caseId' in event) {
          const outcome = event.status==='refunded'?await this.settleRefund(order,event,market,providerId,session):await this.recordRefundStatus(order,event,market,session);
          await events.insertOne({_id:eventKey,recordedAt:new Date(),outcome},{session});
          return {received:true};
        }
        const now=new Date();
        const occurredAt=event.occurredAt&&Number.isFinite(+event.occurredAt)&&event.occurredAt<=now&&
          +event.occurredAt>=(+new Date(order.createdAt)-1000)?event.occurredAt:now;
        if(event.status==='attempt_failed'){
          const pending=order.status==='pending'&&['pending','processing','unpaid'].includes(order.paymentStatus);
          const apply=pending&&(!order.payment.lastAttemptFailedAt||occurredAt>=order.payment.lastAttemptFailedAt);
          if(apply){
            const failureCode=event.failureCode&&/^[a-z0-9_]{1,60}$/.test(event.failureCode)?event.failureCode:'payment_failed';
            await orders.updateOne({_id:order._id},{$set:{'payment.lastAttemptFailedAt':occurredAt,'payment.failureCode':failureCode,updatedAt:now}},{session});
            await this.db.collection('order_events').insertOne({orderId:String(order._id),action:'card_attempt_failed',source:'verified_payment_provider',failureCode,createdAt:now,occurredAt},{session});
          }
          await events.insertOne({_id:eventKey,recordedAt:now,outcome:apply?'applied':'unchanged'},{session});
          return {received:true};
        }
        const latePayment=event.status==='paid' && ['pending','unpaid','failed','processing'].includes(order.paymentStatus) &&
          (order.status==='cancelled'||order.stockDisposition==='released'||Boolean(order.paymentHoldExpiresAt&&+new Date(order.paymentHoldExpiresAt)<=+occurredAt));
        const applicable = ['pending','unpaid','failed','processing'].includes(order.paymentStatus) && order.paymentStatus !== event.status &&
          !(event.status==='processing'&&order.paymentStatus==='failed') && order.status !== 'cancelled'&&!latePayment&&
          (event.status==='paid'||!order.payment.lastProviderEventAt||occurredAt>=order.payment.lastProviderEventAt);
        await events.insertOne({ _id: eventKey, recordedAt: now, outcome: applicable ? 'applied' : latePayment?'requires_review':'unchanged' }, { session });
        if (latePayment) {
          await orders.updateOne({_id:order._id},{$set:{paymentReviewRequired:true,updatedAt:now}},{session});
          await this.db.collection('order_events').insertOne({ orderId: String(order._id), action: 'payment_after_stock_hold_review_required', createdAt:now }, { session });
        }
        if(event.expired&&event.status==='failed'&&order.status==='pending'&&['pending','unpaid','failed','processing'].includes(order.paymentStatus))
          await orders.updateOne({_id:order._id},{$min:{paymentHoldExpiresAt:now}},{session});
        if (!applicable) return { received: true };
        await orders.updateOne({ _id: order._id }, { $set: { paymentStatus: event.status, 'payment.status': event.status, 'payment.lastEventAt':now,
          'payment.lastProviderEventAt':occurredAt,...(event.status==='paid'?{'payment.paidAt':occurredAt,activeHostedCheckout:false}:{}),
          ...(event.transactionId?{'payment.transactionId':event.transactionId}:{}),updatedAt:now } }, { session });
        await this.db.collection('order_events').insertOne({ orderId: String(order._id), action: 'verified_provider_payment_' + event.status, createdAt:now, occurredAt }, { session });
        if (event.status === 'paid') {
          const bag=order.checkoutBag;
          if(bag?.collection==='carts'||bag?.collection==='account_carts') {
            await this.db.collection(bag.collection).updateOne({_id:bag.id,lines:bag.lines},{$set:{lines:[],updatedAt:now}},{session});
            await orders.updateOne({_id:order._id},{$unset:{checkoutBag:''}},{session});
          }
          if (bag || providerId==='stripe'||providerId==='stripe_test') {
            await this.notifications.enqueue(order,'placed',session);
          }
          await this.notifications.enqueue(order, 'paymentConfirmed', session);
        }
        return { received: true };
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000 && await this.db.collection<{ _id: string }>('verified_payment_events').findOne({ _id: eventKey })) return { received: true };
      throw error;
    } finally { await session.endSession(); }
  }

  private async recordDispute(market:Market,provider:string,event:DisputeEvent){
    if(!event.transactionId||!event.disputeReference||!Number.isFinite(+event.occurredAt))throw new BadRequestException('The payment dispute evidence is incomplete.');
    const key=JSON.stringify([market,provider,event.eventId]);
    try{
      await this.db.transaction(async session=>{
        const events=this.db.collection<{_id:string;recordedAt:Date;outcome:string;kind:string;marketCode:Market}>('verified_payment_events');
        if(await events.findOne({_id:key},{session}))return;
        const orders=this.db.collection('orders');
        const order=await orders.findOne({marketCode:market,currency:event.currency,sandbox:this.provider(market,provider).sandbox===true,'payment.provider':provider,'payment.transactionId':event.transactionId,
          ...(event.merchantAccountId?{'payment.merchantAccountId':{$in:[null,event.merchantAccountId]}}:{})},{session});
        const prior=order?.paymentDispute;
        const current=order&&(!prior||+new Date(prior.at)<+event.occurredAt||+new Date(prior.at)===+event.occurredAt&&prior.status==='open'&&event.disputeStatus!=='open');
        if(current){
          await orders.updateOne({_id:order._id},{$set:{paymentDispute:{status:event.disputeStatus,at:event.occurredAt,reference:event.disputeReference,amountMinor:event.amountMinor}}},{session});
          await this.db.collection('order_events').insertOne({orderId:String(order._id),action:'payment_dispute_'+event.disputeStatus,createdAt:new Date()},{session});
        }
        await events.insertOne({_id:key,recordedAt:new Date(),outcome:current?'applied':order?'unchanged':'requires_review',kind:'dispute',marketCode:market},{session});
      });
      return {received:true};
    }catch(error){
      if((error as {code?:number}).code===11000&&await this.db.collection<{_id:string}>('verified_payment_events').findOne({_id:key}))return {received:true};
      throw error;
    }
  }
  private async recordRefundStatus(order:Record<string,any>,event:RefundEvent,market:Market,session:ClientSession){
    if(!Types.ObjectId.isValid(event.caseId)||!event.providerRefundReference)throw new BadRequestException('The refund event is missing its verified reference.');
    const cases=this.db.collection('order_returns');
    const filter=this.refundCaseFilter(order,event,market);
    const row=await cases.findOne(filter,{session});
    if(!row)throw new BadRequestException('No matching approved refund was found.');
    if(row.status==='settled'||row.refundProcessingStatus==='failed')return 'unchanged';
    const status=event.status==='refund_failed'?'failed':'pending';
    await cases.updateOne(filter,{$set:{providerRefundReference:event.providerRefundReference,refundProcessingStatus:status,updatedAt:new Date()}},{session});
    await this.db.collection('order_events').insertOne({orderId:String(order._id),action:'provider_refund_'+status,createdAt:new Date()},{session});
    return 'applied';
  }
  private refundCaseFilter(order:Record<string,any>,event:RefundEvent,market:Market){
    return {_id:new Types.ObjectId(event.caseId),orderId:String(order._id),marketCode:market,currency:event.currency,sandbox:order.sandbox===true,
      refundPence:event.amountMinor,$or:[{providerRefundReference:event.providerRefundReference},
        {providerRefundReference:{$exists:false},status:'refund_approved',refundRequestedAt:{$type:'date' as const},refundProcessingStatus:'requesting'}]};
  }
  private async settleRefund(order: Record<string, any>, event:RefundEvent, market: Market, providerId: string, session: ClientSession) {
    if (!/^[0-9a-f]{24}$/i.test(event.caseId) || typeof event.providerRefundReference !== 'string' || !event.providerRefundReference || event.providerRefundReference.length > 200) throw new BadRequestException('The refund event is missing its verified reference.');
    const cases = this.db.collection('order_returns');
    const caseFilter = this.refundCaseFilter(order,event,market);
    const item = await cases.findOne(caseFilter,{session});
    if (item?.status === 'settled') return 'unchanged';
    const previous = order.sandbox?order.sandboxRefundedPence??0:order.refundedPence??order.refundPence??0;
    const pending = order.returnRefundApprovedPence ?? 0;
    const total = previous + event.amountMinor;
    if (!item || item.status !== 'refund_approved' || !Number.isSafeInteger(total) || total > order.totalPence || pending < event.amountMinor) throw new BadRequestException('No matching approved refund was found.');
    const receipts = this.db.collection<{ _id:string; caseId:string }>('verified_refund_receipts');
    const receiptKey = JSON.stringify([market,providerId,event.providerRefundReference]);
    if (await receipts.findOne({_id:receiptKey},{session})) throw new ConflictException('This provider refund has already been applied.');
    await receipts.insertOne({_id:receiptKey,caseId:event.caseId},{session});
    const now = new Date();
    await this.db.collection('orders').updateOne({_id:order._id},{$set:{...(order.sandbox?{sandboxRefundedPence:total}:{refundVerified:true,refundPence:total,refundedPence:total}),
      refundStatus:total===order.totalPence?'refunded':'partially_refunded',updatedAt:now},$inc:{returnRefundApprovedPence:-event.amountMinor}},{session});
    await cases.updateOne(caseFilter,{$set:{status:'settled',providerRefundReference:event.providerRefundReference,refundProcessingStatus:'confirmed',settledAt:now,updatedAt:now}},{session});
    await this.db.collection('order_events').insertOne({orderId:String(order._id),action:'provider_refund_verified',createdAt:now},{session});
    await this.db.collection('audit_logs').insertOne({kind:'returns',recordId:event.caseId,marketCode:market,action:'provider_refund_verified',createdAt:now},{session});
    await this.notifications.enqueue({_id:order._id,sandbox:order.sandbox,email:order.email},'refundCompleted',session,event.caseId);
    return 'applied';
  }
}
@Injectable()
export class SandboxPaymentAdapter implements PaymentAdapter {
  async confirm(amountPence: number, token = "sandbox_success"): Promise<PaymentConfirmation> {
    if (process.env.ENABLE_SANDBOX_CHECKOUT !== "true")
      throw new ForbiddenException("Sandbox payment adapter is disabled");
    if(token === "sandbox_declined") throw new BadRequestException("Sandbox payment declined. Choose a successful test outcome or another method.");
    if(token !== "sandbox_success") throw new BadRequestException("Use a non-sensitive sandbox payment token");
    return {
      provider: "sandbox",
      status: "sandbox_confirmed",
      amountPence,
      live: false,
      method: "sandbox",
    };
  }
  async cashOnDelivery(amountPence:number):Promise<PaymentConfirmation>{
    if(process.env.ENABLE_SANDBOX_CHECKOUT!=="true")throw new ForbiddenException("Live COD has not been activated");
    return {provider:"cash_on_delivery",method:"CASH_ON_DELIVERY",status:"pending",amountPence,live:false};
  }
}
