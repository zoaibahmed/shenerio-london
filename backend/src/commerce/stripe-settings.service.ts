import { BadGatewayException, BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, InternalServerErrorException, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { decryptPaymentSecret as open, encryptPaymentSecret as protect, paymentEncryptionKey as encryptionKey, type EncryptedPaymentSecret as Encrypted } from './payment-secrets';
import { isIP } from 'node:net';
import Stripe from 'stripe';
import { clientReviewEnabled } from '../client-review';
import type { HostedCardPaymentProvider, VerifiedPaymentEvent } from './payments.service';
import { publicHttps } from './store-settings';
import { sandboxCheckoutEnabled } from './markets';
import { hostedTestOrigin, hostedTestWorkspace } from '../hosted-test';

export type StripeMode = 'test'|'live';
type AccountCheck = {accountId:string;country:string|null;chargesEnabled:boolean;payoutsEnabled:boolean;detailsSubmitted?:boolean;displayName?:string;checkedAt:Date;
  gbpDefaultBank?:'present'|'missing'|'unavailable'};
type Settings = {_id:StripeMode;version:string;apiKey?:Encrypted;publishableKey?:Encrypted;signingSecret:Encrypted;updatedAt:Date;account?:AccountCheck;accountId?:string;
  confirmedAccountId?:string;webhookVerifiedAt?:Date;enabledAt?:Date;revokedAt?:Date;previousSigning?:{secret:Encrypted;expiresAt:Date}};

const secretKeyPattern = (mode:StripeMode) => new RegExp('^(sk|rk)_'+mode+'_[A-Za-z0-9_]{12,240}$');
const hasMultiplePrefixes = (value:string, prefix:RegExp) => (value.match(prefix)?.length ?? 0)>1;

function checkedAccount(account:Stripe.Account):AccountCheck {
  const banks = account.external_accounts;
  const gbpDefaultBank = banks?.data.some(destination => destination.object === 'bank_account' &&
    destination.currency === 'gbp' && destination.default_for_currency &&
    !['errored', 'verification_failed'].includes(destination.status))
    ? 'present'
    : !banks || banks.has_more ? 'unavailable' : 'missing';
  return {accountId:account.id,country:account.country??null,chargesEnabled:account.charges_enabled===true,
    payoutsEnabled:account.payouts_enabled===true,detailsSubmitted:account.details_submitted===true,
    displayName:account.business_profile?.name||account.settings?.dashboard?.display_name||undefined,checkedAt:new Date(),gbpDefaultBank};
}

function connectionError(error:unknown, mode:StripeMode) {
  if(error instanceof Stripe.errors.StripeAuthenticationError) {
    if(error.code==='api_key_expired')return new UnprocessableEntityException({code:'STRIPE_KEY_EXPIRED',message:'Stripe reports that this '+mode+' secret key has expired. Enter a replacement key.'});
    return new UnprocessableEntityException({code:'STRIPE_KEY_REJECTED',message:'Stripe rejected the '+mode+' secret key. Confirm it is active and copy it once from the selected Stripe account.'});
  }
  if(error instanceof Stripe.errors.StripePermissionError)
    return new ForbiddenException({code:'STRIPE_KEY_PERMISSION',message:'Stripe accepted the key but denied access to account details. Use a key with permission to read the account.'});
  if(error instanceof Stripe.errors.StripeRateLimitError)
    return new HttpException({code:'STRIPE_RATE_LIMITED',message:'Stripe is receiving too many requests. Wait a moment before checking again.'},429);
  if(error instanceof Stripe.errors.StripeConnectionError)
    return new ServiceUnavailableException({code:'STRIPE_NETWORK',message:'The server could not reach Stripe. Check the network connection and try again.'});
  if(error instanceof Stripe.errors.StripeError)
    return new BadGatewayException({code:'STRIPE_UPSTREAM',message:'Stripe could not complete the account check. Try again or contact support if it persists.'});
  return new InternalServerErrorException({code:'STRIPE_CHECK_FAILED',message:'The server could not complete the Stripe check. Contact support if the problem persists.'});
}

export function stripeMode(value:string):StripeMode {
  if(value==='test'||value==='live')return value;
  throw new BadRequestException('Choose Test or Live.');
}

@Injectable()
export class StripeSettings implements OnModuleInit, OnModuleDestroy {
  constructor(@InjectConnection() private readonly db:Connection) {}
  private refresh?:ReturnType<typeof setInterval>;
  onModuleInit() {
    if(process.env.NODE_ENV!=='production')return;
    this.refresh=setInterval(()=>void this.refreshLiveAccount(),12*3600_000);
    this.refresh.unref();
    void this.refreshLiveAccount();
  }
  onModuleDestroy(){clearInterval(this.refresh);}
  /** Card payments need an account check from the last 7 days. Renew it so checkout does not close by itself. */
  private async refreshLiveAccount() {
    try {
      const row=await this.store().findOne({_id:'live'});
      if(!row?.apiKey||row.revokedAt||!this.approvedLiveMerchant(row))return;
      const account=await this.client(row).accounts.retrieveCurrent();
      if(account.id===row.accountId)await this.store().updateOne({_id:'live',version:row.version},{$set:{account:checkedAccount(account)}});
    } catch { /* The last successful check stays in use until it expires. */ }
  }
  private store() { return this.db.collection<Settings>('stripe_credentials'); }
  async activity(mode:StripeMode) {
    const events=await this.db.collection('audit_logs').find({marketCode:'GB',$or:[
      {kind:'settings',recordId:mode,action:{$in:['stripe_connection_verification_failed','stripe_credentials_updated','stripe_connection_verified','stripe_connection_disconnect','stripe_connection_pause','stripe_connection_enable']}},
      ...(mode==='live'?[{kind:'payments',provider:'stripe',action:{$in:['provider_checkout_failed','provider_refund_failed','provider_cancellation_failed']}}]:[]),
    ]},
    {projection:{action:1,createdAt:1}}).sort({createdAt:-1}).limit(20).toArray();
    return {events};
  }
  private client(row:Settings) {
    if(!row.apiKey||row.revokedAt)throw new ServiceUnavailableException('Stripe is disconnected.');
    if(row._id==='live'&&process.env.NODE_ENV!=='production')throw new ServiceUnavailableException('Live Stripe access is limited to production.');
    const apiKey=open(row.apiKey,row._id+':api');
    if(hasMultiplePrefixes(apiKey,/(?:sk|rk)_(?:test|live)_/g))
      throw new UnprocessableEntityException({code:'STRIPE_KEY_DUPLICATE',message:'The saved secret contains more than one Stripe key. Open Update Stripe keys and paste one secret key.'});
    if(!secretKeyPattern(row._id).test(apiKey))
      throw new UnprocessableEntityException({code:'STRIPE_KEY_FORMAT',message:'The saved secret key does not match the selected Stripe mode or format. Enter a replacement key.'});
    return new Stripe(apiKey,{timeout:10_000,maxNetworkRetries:1});
  }
  private requireMerchant(row:Settings,merchantAccountId?:string) {
    if(merchantAccountId&&row.accountId!==merchantAccountId)
      throw new ConflictException('This payment belongs to a previous Stripe account. Open that account in Stripe to review it.');
    if(!row.accountId||row.account?.accountId!==row.accountId||row.revokedAt)
      throw new ConflictException('Check the saved Stripe account connection before using this payment.');
  }
  private modeAllowed(mode:StripeMode){return !clientReviewEnabled()&&(mode==='test'||process.env.NODE_ENV==='production');}
  private usable(row:Settings|undefined|null){
    return Boolean(row?.apiKey&&!row.revokedAt&&row.account?.chargesEnabled&&row.account.payoutsEnabled&&row.account.country==='GB'&&row.webhookVerifiedAt&&
      (row._id!=='live'||row.account.detailsSubmitted===true&&row.account.gbpDefaultBank!=='missing')&&
      row.account.checkedAt.getTime()>Date.now()-7*86400000);
  }

  private storefrontOrigin(mode:StripeMode='live') {
    if(mode==='test'){
      if(hostedTestWorkspace())return this.testWorkspace()?hostedTestOrigin()??null:null;
      try {
        const url=new URL(process.env.FRONTEND_ORIGIN??'');
        return this.testWorkspace()&&['http:','https:'].includes(url.protocol)&&['localhost','127.0.0.1'].includes(url.hostname)&&
          url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash?url.origin:null;
      } catch {return null;}
    }
    try {
      const url=new URL(publicHttps(process.env.STRIPE_STOREFRONT_URL??''));
      return url.pathname==='/'&&!url.search&&!url.hash?url.origin:null;
    } catch {return null;}
  }

  private webhookOrigin() {
    try {
      const url=new URL(process.env.API_PUBLIC_URL??'');
      return url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash
        && url.hostname.includes('.') && !isIP(url.hostname)
        && !/\.(?:localhost|local|internal|test|invalid|example)$/i.test(url.hostname)?url.origin:undefined;
    } catch {return undefined;}
  }

  private launchApproved() {
    return this.modeAllowed('live')&&process.env.STRIPE_LIVE_CHECKOUT_APPROVED==='true'&&Boolean(this.storefrontOrigin()&&this.webhookOrigin()&&encryptionKey());
  }

  /** The owner confirms the account by name in Payment Setup. A server setting can also pin it to one account. */
  private approvedLiveMerchant(row:Settings|null|undefined) {
    const pinned=process.env.STRIPE_APPROVED_LIVE_ACCOUNT_ID;
    const account=row?.account?.accountId;
    return Boolean(account&&row?.accountId===account&&row.confirmedAccountId===account&&(!pinned||pinned===account));
  }

  async liveAvailable(session?:ClientSession) {
    if(!this.launchApproved())return false;
    const row=await this.store().findOne({_id:'live'},{session});
    if(!row?.apiKey||!row.enabledAt||!this.usable(row)||!this.approvedLiveMerchant(row))return false;
    try {open(row.apiKey,'live:api');open(row.signingSecret,'live:webhook');return true;}
    catch {return false;}
  }
  private testWorkspace() {
    return this.modeAllowed('test')&&sandboxCheckoutEnabled(this.db.host)&&process.env.STRIPE_TEST_CHECKOUT_ENABLED==='true';
  }
  async testAvailable() {
    if(!this.storefrontOrigin('test')||!encryptionKey())return false;
    const row=await this.store().findOne({_id:'test'});
    if(!row?.apiKey||!this.usable(row))return false;
    try {open(row.apiKey,'test:api');open(row.signingSecret,'test:webhook');return true;}
    catch {return false;}
  }

  async status(mode:StripeMode) {
    const row=await this.store().findOne({_id:mode});
    const origin=this.webhookOrigin();
    const allowed=this.modeAllowed(mode);
    let recoveryNeeded=false;
    if(row?.apiKey&&allowed)try {open(row.apiKey,mode+':api');open(row.signingSecret,mode+':webhook');}catch{recoveryNeeded=true;}
    const launchEligible=mode==='live'&&this.launchApproved()&&this.usable(row)&&this.approvedLiveMerchant(row)&&!recoveryNeeded;
    return {mode,storageReady:Boolean(encryptionKey()),allowed,saved:Boolean(row?.apiKey),publishableSaved:Boolean(row?.publishableKey),
      signingSecretSaved:Boolean(row?.signingSecret),website:this.storefrontOrigin(),updatedAt:row?.updatedAt,revokedAt:row?.revokedAt,
      recoveryNeeded,accountBound:Boolean(row?.accountId),canReplaceAccount:mode==='test'&&allowed&&Boolean(row?.accountId)&&!this.testWorkspace(),
      account:row?.account?{country:row.account.country,chargesEnabled:row.account.chargesEnabled,payoutsEnabled:row.account.payoutsEnabled,
        detailsSubmitted:row.account.detailsSubmitted,displayName:row.account.displayName,checkedAt:row.account.checkedAt,gbpDefaultBank:row.account.gbpDefaultBank}:undefined,
      webhookVerifiedAt:row?.webhookVerifiedAt,canEnable:launchEligible,
      ...(mode==='live'?{accountConfirmed:this.approvedLiveMerchant(row),accountReference:row?.account?.accountId.slice(-6)}:{}),
      enabledByOwner:mode==='live'&&Boolean(row?.enabledAt),checkoutEnabled:mode==='live'&&await this.liveAvailable(),testCheckoutReady:mode==='test'&&await this.testAvailable(),
      testCheckoutEnvironmentReady:mode==='test'&&Boolean(this.storefrontOrigin('test')),
      delivery:origin?'https':mode==='test'&&allowed&&process.env.NODE_ENV!=='production'?'cli':'unconfigured',
      ...(mode==='live'?{launchChecks:{production:allowed,approvedMerchant:this.approvedLiveMerchant(row),merchant:!!row?.account&&!recoveryNeeded&&!row.revokedAt&&row.account.country==='GB'&&row.account.detailsSubmitted===true&&row.account.chargesEnabled&&row.account.payoutsEnabled&&+row.account.checkedAt>Date.now()-7*86400000,
        signedUpdates:Boolean(row?.webhookVerifiedAt&&!row.revokedAt),secureStorage:Boolean(encryptionKey())&&!recoveryNeeded,
        payoutBank:row?.account?.gbpDefaultBank!=='missing',
        publicWebsite:Boolean(this.storefrontOrigin()),publicEndpoint:Boolean(origin),serverApproval:process.env.STRIPE_LIVE_CHECKOUT_APPROVED==='true'}}:{}),
      ...(origin?{webhookUrl:origin+'/api/v1/payment-events/GB/stripe'+(mode==='test'?'/test':'')}:{})};
  }

  private credentials(mode:StripeMode,apiKey:unknown,signingSecret:unknown,publishableKey?:unknown):Settings {
    if(typeof apiKey!=='string'||!secretKeyPattern(mode).test(apiKey.trim())) {
      throw new BadRequestException('Enter a Stripe secret key for the selected mode.');
    }
    if(hasMultiplePrefixes(apiKey,/(?:sk|rk)_(?:test|live)_/g))throw new BadRequestException('Paste the Stripe secret key once.');
    if(typeof signingSecret!=='string'||!/^whsec_[A-Za-z0-9_]{12,240}$/.test(signingSecret.trim())) {
      throw new BadRequestException('Enter the signing secret from this Stripe webhook.');
    }
    if(hasMultiplePrefixes(signingSecret,/whsec_/g))throw new BadRequestException('Paste the webhook signing secret once.');
    if(publishableKey!==undefined&&(typeof publishableKey!=='string'||!new RegExp('^pk_'+mode+'_[A-Za-z0-9_]{12,240}$').test(publishableKey.trim())))
      throw new BadRequestException('Enter a Stripe publishable key for the selected mode.');
    if(typeof publishableKey==='string'&&hasMultiplePrefixes(publishableKey,/pk_(?:test|live)_/g))throw new BadRequestException('Paste the Stripe publishable key once.');
    return {_id:mode,version:randomUUID(),apiKey:protect(apiKey.trim(),mode+':api'),signingSecret:protect(signingSecret.trim(),mode+':webhook'),
      ...(typeof publishableKey==='string'?{publishableKey:protect(publishableKey.trim(),mode+':publishable')}:{}),updatedAt:new Date()};
  }

  async save(mode:StripeMode,apiKey:unknown,signingSecret:unknown,actor:string,publishableKey?:unknown) {
    if(!this.modeAllowed(mode))throw new ForbiddenException('Live credentials must be entered on the authorised production server.');
    const row=this.credentials(mode,apiKey,signingSecret,publishableKey);
    const session=await this.db.startSession();
    try {
      await session.withTransaction(async()=>{
        const previous=await this.store().findOne({_id:mode},{session});
        const previousSigning=previous?.signingSecret&&!previous.revokedAt?{secret:previous.signingSecret,expiresAt:new Date(Date.now()+600_000)}:undefined;
        await this.store().replaceOne({_id:mode},{...row,accountId:previous?.accountId??previous?.account?.accountId,
          ...(previous?.confirmedAccountId?{confirmedAccountId:previous.confirmedAccountId}:{}),
          publishableKey:row.publishableKey??previous?.publishableKey,
          ...(previousSigning?{previousSigning}:{})},{upsert:true,session});
        await this.db.collection('audit_logs').insertOne({action:'stripe_credentials_updated',kind:'settings',marketCode:'GB',recordId:mode,actor,createdAt:row.updatedAt},{session});
      });
    } finally {await session.endSession();}
    return this.status(mode);
  }

  async replaceTestAccount(apiKey:unknown,signingSecret:unknown,actor:string,publishableKey?:unknown) {
    if(!this.modeAllowed('test')||this.testWorkspace())throw new ForbiddenException('Pause Stripe Test checkout before changing the Test account.');
    const previous=await this.store().findOne({_id:'test'});
    if(!previous?.accountId)throw new ConflictException('Connect the current Test account before replacing it.');
    const next=this.credentials('test',apiKey,signingSecret,publishableKey);
    let verified:Stripe.Account;
    try {verified=await this.client(next).accounts.retrieveCurrent();}
    catch (error) {throw connectionError(error,'test');}
    if(verified.id===previous.accountId)throw new BadRequestException('These keys belong to the current Test account. Use Update Stripe keys instead.');
    if(verified.country!=='GB')throw new BadRequestException('Connect the UK Stripe Test account approved for this store.');
    await this.db.transaction(async session=>{
      const orders=this.db.collection('orders');
      const scope={marketCode:'GB',sandbox:true,'payment.provider':'stripe_test'};
      if(await orders.findOne({...scope,$or:[{status:'pending',paymentStatus:{$in:['pending','processing','failed','unpaid']}},{returnRefundApprovedPence:{$gt:0}}]},{session,projection:{_id:1}}))
        throw new ConflictException('Finish or cancel open Test payments and settle approved refunds before changing accounts.');
      await orders.updateMany({...scope,'payment.merchantAccountId':{$exists:false}},{$set:{'payment.merchantAccountId':previous.accountId}},{session});
      const changed=await this.store().replaceOne({_id:'test',version:previous.version},{...next,accountId:verified.id,account:checkedAccount(verified)},{session});
      if(!changed.matchedCount)throw new ConflictException('The Stripe settings changed. Reload before replacing the account.');
      await this.db.collection('audit_logs').insertOne({action:'stripe_test_account_replaced',kind:'settings',marketCode:'GB',recordId:'test',actor,
        previousMerchant:previous.accountId,merchant:verified.id,createdAt:new Date()},{session});
    });
    return this.status('test');
  }

  async changeConnection(mode:StripeMode,action:unknown,actor:string){
    if(!this.modeAllowed(mode))throw new ForbiddenException('Live settings are available only in production.');
    if(!['disconnect','pause','enable'].includes(String(action)))throw new BadRequestException('Choose a connection action.');
    await this.db.transaction(async session=>{
      const row=await this.store().findOne({_id:mode},{session});
      if(!row)throw new NotFoundException('No Stripe connection is saved.');
      if(action==='enable'){
        if(mode!=='live'||!(await this.status(mode)).canEnable||!row.apiKey||!this.usable(row))throw new BadRequestException('Complete the Stripe verification and authorisation checks first.');
        await this.store().updateOne({_id:mode,version:row.version},{$set:{enabledAt:new Date()}},{session});
      }else{
        await this.store().updateOne({_id:mode,version:row.version},action==='disconnect'
          ?{$set:{revokedAt:new Date()},$unset:{apiKey:'',publishableKey:'',enabledAt:'',previousSigning:''}}:{$unset:{enabledAt:''}},{session});
      }
      await this.db.collection('audit_logs').insertOne({action:'stripe_connection_'+action,kind:'settings',marketCode:'GB',recordId:mode,actor,createdAt:new Date()},{session});
    });
    return this.status(mode);
  }

  async checkAccount(mode:StripeMode,actor:string) {
    if(!this.modeAllowed(mode))throw new ForbiddenException('Merchant verification is unavailable in this environment.');
    const row=await this.store().findOne({_id:mode});
    if(!row)throw new NotFoundException('Save the Stripe credentials first.');
    const stripe=this.client(row);
    let account:Stripe.Account;
    try { account=await stripe.accounts.retrieveCurrent(); }
    catch (error) {
      const failure=connectionError(error,mode);
      const {code}=failure.getResponse() as {code:string};
      if(failure.getStatus()===422||failure.getStatus()===403)
        await this.store().updateOne({_id:mode,version:row.version},{$unset:{account:'',enabledAt:''}});
      const requestId=error instanceof Stripe.errors.StripeError&&/^req_[A-Za-z0-9]{1,64}$/.test(error.requestId??'')?error.requestId:undefined;
      await this.db.collection('audit_logs').insertOne({action:'stripe_connection_verification_failed',kind:'settings',marketCode:'GB',recordId:mode,actor,code,requestId,createdAt:new Date()});
      throw failure;
    }
    if(mode==='live'&&process.env.STRIPE_APPROVED_LIVE_ACCOUNT_ID&&account.id!==process.env.STRIPE_APPROVED_LIVE_ACCOUNT_ID)
      throw new ForbiddenException('These keys belong to a different Stripe account from the one approved for SHENERIO.');
    // Until the owner confirms a live account, keys pasted from the wrong account can simply be replaced.
    const bound=mode==='live'?row.confirmedAccountId:row.accountId;
    if(bound&&bound!==account.id)throw new BadRequestException(mode==='test'?'These keys belong to another merchant. Use Replace Test account to keep the two accounts separate.':'Use keys for the approved Live merchant account.');
    await this.db.transaction(async session=>{
      const saved=await this.store().updateOne({_id:mode,version:row.version,revokedAt:{$exists:false}},{$set:{accountId:account.id,account:checkedAccount(account)}},{session});
      if(!saved.matchedCount)throw new BadRequestException('Stripe settings changed. Check the current connection again.');
      await this.db.collection('audit_logs').insertOne({action:'stripe_connection_verified',kind:'settings',marketCode:'GB',recordId:mode,actor,createdAt:new Date()},{session});
    });
    return this.status(mode);
  }

  async confirmAccount(actor:string,reference:unknown) {
    if(!this.modeAllowed('live'))throw new ForbiddenException('Live settings are available only in production.');
    const row=await this.store().findOne({_id:'live'});
    if(!row?.account||row.accountId!==row.account.accountId)throw new BadRequestException('Press Check connection first.');
    const account=row.account.accountId;
    if(reference!==account.slice(-6))throw new ConflictException('The Stripe account changed. Check the connection again.');
    await this.db.transaction(async session=>{
      const saved=await this.store().updateOne({_id:'live',version:row.version,accountId:account},{$set:{confirmedAccountId:account}},{session});
      if(!saved.matchedCount)throw new ConflictException('Stripe settings changed. Check the connection again.');
      await this.db.collection('audit_logs').insertOne({action:'stripe_account_confirmed',kind:'settings',marketCode:'GB',recordId:'live',actor,merchant:account,createdAt:new Date()},{session});
    });
    return this.status('live');
  }

  /** Opens and immediately closes an unpaid Stripe page, so Stripe sends one real signed update. No card is involved. */
  async requestLiveUpdate() {
    if(!this.modeAllowed('live'))throw new ForbiddenException('Live settings are available only in production.');
    const row=await this.store().findOne({_id:'live'});
    const origin=this.storefrontOrigin();
    if(!row||!origin||!this.approvedLiveMerchant(row))throw new BadRequestException('Check the connection and confirm your Stripe account first.');
    if(!row.webhookVerifiedAt)try {
      const stripe=this.client(row);
      const page=await stripe.checkout.sessions.create({mode:'payment',line_items:[{quantity:1,price_data:{currency:'gbp',unit_amount:100,product_data:{name:'SHENERIO connection check'}}}],
        success_url:origin+'/',cancel_url:origin+'/'});
      await stripe.checkout.sessions.expire(page.id);
    } catch(error) {throw connectionError(error,'live');}
    return this.status('live');
  }

  private async verifiedEvent(mode:StripeMode,body:Buffer,signature:string) {
    if(!this.modeAllowed(mode))throw new UnauthorizedException('Live payment updates are disabled in this environment.');
    const row=await this.store().findOne({_id:mode});
    if(!row)throw new NotFoundException('Stripe credentials are not configured for this mode.');
    const secret=open(row.signingSecret,mode+':webhook');
    let event:Stripe.Event;
    let currentSecret=true;
    try { event=Stripe.webhooks.constructEvent(body,signature,secret); }
    catch {
      if(!row.previousSigning||row.previousSigning.expiresAt<=new Date())throw new UnauthorizedException('Stripe could not verify this event.');
      try{event=Stripe.webhooks.constructEvent(body,signature,open(row.previousSigning.secret,mode+':webhook'));currentSecret=false;}
      catch{throw new UnauthorizedException('Stripe could not verify this event.');}
    }
    if(event.livemode!==(mode==='live'))throw new UnauthorizedException('The Stripe event mode does not match this endpoint.');
    if(event.account&&event.account!==row.accountId)throw new UnauthorizedException('This event belongs to a different Stripe account.');
    if(mode==='live'&&currentSecret&&!this.approvedLiveMerchant(row))
      throw new UnauthorizedException('Confirm the Stripe account before accepting updates with this signing secret.');
    return {row,event,currentSecret};
  }

  private async recordVerifiedNotification(row:Settings,event:Stripe.Event,currentSecret:boolean) {
    if(!currentSecret||row.revokedAt||row.webhookVerifiedAt)return;
    if(row._id==='live') {
      let original:Stripe.Event;
      try { original=await this.client(row).events.retrieve(event.id); }
      catch(error) {
        if(error instanceof Stripe.errors.StripePermissionError)
          throw new ForbiddenException('Allow the Stripe key to read Events before verifying payment notifications.');
        if(error instanceof Stripe.errors.StripeInvalidRequestError&&error.statusCode===404)
          throw new UnauthorizedException('The approved Stripe account does not recognise this payment notification.');
        throw new ServiceUnavailableException('The Stripe account could not verify this payment notification. Try again.');
      }
      const originalObject=original.data.object as {id?:string};
      const receivedObject=event.data.object as {id?:string};
      if(original.id!==event.id||original.type!==event.type||!original.livemode||originalObject.id!==receivedObject.id||
        original.account&&original.account!==row.accountId)
        throw new UnauthorizedException('The approved Stripe account does not recognise this payment notification.');
    }
    const result=await this.store().updateOne({_id:row._id,version:row.version,revokedAt:{$exists:false}},{$set:{webhookVerifiedAt:new Date()}});
    if(!result.matchedCount)throw new ConflictException('Stripe settings changed before the notification could be verified. Try again.');
  }

  async verifySetup(mode:StripeMode,body?:Buffer,signature?:string) {
    if(!body?.length||!signature)throw new UnauthorizedException();
    const {row,event,currentSecret}=await this.verifiedEvent(mode,body,signature);
    await this.recordVerifiedNotification(row,event,currentSecret);
    return {received:true};
  }

  async verifiedPayment(body:Buffer,signature:string,mode:StripeMode='live'):Promise<VerifiedPaymentEvent|{ignored:true}> {
    const {row,event,currentSecret}=await this.verifiedEvent(mode,body,signature);
    await this.recordVerifiedNotification(row,event,currentSecret);
    if(mode==='test'&&!this.testWorkspace())return {ignored:true};
    if(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded'||
      event.type==='checkout.session.async_payment_failed'||event.type==='checkout.session.expired'){
      const session=event.data.object;
      const paid=session.payment_status==='paid';
      const failed=event.type==='checkout.session.async_payment_failed'||event.type==='checkout.session.expired';
      if(session.mode!=='payment'||!session.client_reference_id||session.amount_total===null)return {ignored:true};
      if(session.currency!=='gbp')throw new BadRequestException('The Stripe payment currency does not match this market.');
      if(!session.id.startsWith(mode==='live'?'cs_live_':'cs_test_'))return {ignored:true};
      return {eventId:event.id,providerReference:session.id,orderReference:session.client_reference_id,merchantAccountId:row.accountId,
        amountMinor:session.amount_total,currency:'GBP',status:paid?'paid':failed?'failed':'processing',
        occurredAt:new Date(event.created*1000),expired:event.type==='checkout.session.expired',
        transactionId:typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id};
    }
    if(event.type==='payment_intent.payment_failed'){
      const intent=event.data.object;
      if(intent.metadata?.shenerio_checkout!==mode||!intent.metadata.order_reference)return {ignored:true};
      if(intent.currency!=='gbp')throw new BadRequestException('The Stripe payment currency does not match this market.');
      const ses=await this.client(row).checkout.sessions.list({payment_intent:intent.id,limit:2})
        .catch(()=>{throw new BadGatewayException('The Stripe session could not be verified.');});
      const linked=ses.data.find(session=>session.livemode===(mode==='live')&&session.client_reference_id===intent.metadata.order_reference&&
        session.amount_total===intent.amount&&session.currency==='gbp');
      if(!linked)throw new BadRequestException('No matching Stripe Checkout session was found.');
      return {eventId:event.id,providerReference:linked.id,orderReference:intent.metadata.order_reference,amountMinor:intent.amount,merchantAccountId:row.accountId,
        currency:'GBP',status:'attempt_failed',occurredAt:new Date(event.created*1000),failureCode:intent.last_payment_error?.code};
    }
    if(event.type==='refund.created'||event.type==='refund.updated'||event.type==='refund.failed'){
      const refund=event.data.object;
      if(!refund.status||refund.currency!=='gbp'||!refund.metadata?.orderReference||!refund.metadata?.sessionId||!refund.metadata?.caseId)return {ignored:true};
      return {eventId:event.id,providerReference:refund.metadata.sessionId,orderReference:refund.metadata.orderReference,merchantAccountId:row.accountId,
        amountMinor:refund.amount,currency:'GBP',status:refund.status==='succeeded'?'refunded':refund.status==='failed'||refund.status==='canceled'?'refund_failed':'refund_pending',caseId:refund.metadata.caseId,providerRefundReference:refund.id};
    }
    if(event.type==='charge.dispute.created'||event.type==='charge.dispute.updated'||event.type==='charge.dispute.closed'){
      const dispute=event.data.object;
      const transactionId=typeof dispute.payment_intent==='string'?dispute.payment_intent:dispute.payment_intent?.id;
      if(dispute.currency!=='gbp'||!transactionId)return {ignored:true};
      const status=dispute.status==='lost'?'lost':dispute.status==='won'||dispute.status==='warning_closed'?'closed':'open';
      return {eventId:event.id,status:'dispute',disputeStatus:status,transactionId,disputeReference:dispute.id,occurredAt:new Date(event.created*1000),amountMinor:dispute.amount,currency:'GBP',merchantAccountId:row.accountId};
    }
    return {ignored:true};
  }

  private async payoutClient(){
    if(process.env.NODE_ENV!=='production')return null;
    const row=await this.store().findOne({_id:'live'});
    if(!row?.apiKey||row.revokedAt||!this.approvedLiveMerchant(row)||row.account?.country!=='GB'||!row.account.payoutsEnabled)return null;
    try{return this.client(row);}catch{return null;}
  }
  async payouts(after?:string){
    if(after&&!/^po_[a-z0-9]+$/i.test(after))throw new BadRequestException('Choose a valid payout page.');
    const client=await this.payoutClient();
    if(!client)return {available:false,items:[]};
    try{
      const result=await client.payouts.list({limit:20,...(after?{starting_after:after}:{})});
      return {available:true,items:result.data.filter(row=>row.livemode&&row.currency==='gbp').map(row=>({
        reference:row.id,amountMinor:row.amount,currency:'GBP',status:row.status,
        expectedAt:row.arrival_date?new Date(row.arrival_date*1000):undefined,
        included:row.automatic&&row.reconciliation_status==='completed',
      })),next:result.has_more?result.data.at(-1)?.id:undefined};
    }catch{return {available:false,items:[],accessUnavailable:true};}
  }
  async payoutItems(id:string,after?:string){
    if(!/^po_[a-z0-9]+$/i.test(id)||(after&&!/^txn_[a-z0-9]+$/i.test(after)))throw new BadRequestException('Choose a valid payout.');
    const client=await this.payoutClient();
    if(!client)return {available:false,items:[]};
    try{
      const payout=await client.payouts.retrieve(id);
      if(!payout.livemode||payout.currency!=='gbp'||!payout.automatic||payout.reconciliation_status!=='completed')return {available:false,items:[]};
      const result=await client.balanceTransactions.list({payout:id,currency:'gbp',limit:20,...(after?{starting_after:after}:{})});
      return {available:true,items:result.data.map(row=>({reference:typeof row.source==='string'?row.source:row.source?.id??row.id,
        category:row.reporting_category,currency:'GBP',amountMinor:row.amount,feeMinor:row.fee,netMinor:row.net})),
        next:result.has_more?result.data.at(-1)?.id:undefined};
    }catch{return {available:false,items:[],accessUnavailable:true};}
  }

  provider(mode:StripeMode='live'):HostedCardPaymentProvider {
    return {
      id:mode==='live'?'stripe':'stripe_test',market:'GB',sandbox:mode==='test',redirectOrigins:['https://checkout.stripe.com'],
      validateMerchant:async expected=>{
        const row=await this.store().findOne({_id:mode});
        if(!row)throw new ConflictException('Check the Stripe connection before using this payment.');
        this.requireMerchant(row,expected);
      },
      createHostedSession:async order=>{
        const row=await this.store().findOne({_id:mode});
        const origin=this.storefrontOrigin(mode);
        const ready=mode==='live'?await this.liveAvailable():await this.testAvailable();
        if(!origin||!row||!ready||order.currency!=='GBP')throw new ServiceUnavailableException('Stripe checkout is not ready for this mode.');
        this.requireMerchant(row,order.merchantAccountId);
        const session=await this.client(row).checkout.sessions.create({
          mode:'payment',ui_mode:'hosted_page',allowed_payment_method_types:['card'],adaptive_pricing:{enabled:false},client_reference_id:order.reference,
          ...(order.email?{customer_email:order.email}:{}),billing_address_collection:'required',
          payment_intent_data:{metadata:{shenerio_checkout:mode,order_reference:order.reference}},
          ...(order.expiresAt?{expires_at:Math.floor(+order.expiresAt/1000)}:{}),
          line_items:[{quantity:1,price_data:{currency:'gbp',unit_amount:order.amountMinor,product_data:{name:'SHENERIO London order '+order.reference}}}],
          success_url:origin+'/#/checkout?stripe=return',cancel_url:origin+'/#/checkout?stripe=cancelled',
        },{idempotencyKey:order.idempotencyKey}).catch(()=>{
          throw new BadGatewayException('Stripe could not open the payment page. Check your order before trying again.');
        });
        if(!session.url||session.livemode!==(mode==='live')||session.client_reference_id!==order.reference||session.amount_total!==order.amountMinor||session.currency!=='gbp')
          throw new BadGatewayException('Stripe did not return a matching payment page.');
        return {sessionId:session.id,providerReference:session.id,redirectUrl:session.url,merchantAccountId:row.accountId};
      },
      requestRefund:async refund=>{
        if(mode==='live'?(process.env.NODE_ENV!=='production'||process.env.STRIPE_LIVE_REFUNDS_APPROVED!=='true'):!this.testWorkspace())throw new ForbiddenException('Stripe refunds are not authorised for this mode.');
        const row=await this.store().findOne({_id:mode});
        if(!row||refund.currency!=='GBP')throw new ServiceUnavailableException('Stripe refunds are unavailable.');
        this.requireMerchant(row,refund.merchantAccountId);
        const stripe=this.client(row);
        try {
          const checkout=await stripe.checkout.sessions.retrieve(refund.providerReference);
          if(typeof checkout.payment_intent!=='string'||checkout.client_reference_id!==refund.orderReference||checkout.payment_status!=='paid'||
            checkout.livemode!==(mode==='live')||checkout.currency!=='gbp'||(checkout.amount_total??0)<refund.amountMinor)throw new Error();
          const result=await stripe.refunds.create({payment_intent:checkout.payment_intent,amount:refund.amountMinor,
            metadata:{caseId:refund.caseId,sessionId:checkout.id,orderReference:checkout.client_reference_id}},{idempotencyKey:refund.idempotencyKey});
          return {providerRefundReference:result.id,status:result.status==='failed'||result.status==='canceled'?'failed':'pending'};
        } catch {throw new BadGatewayException('Stripe could not start the refund. Review the payment in Stripe before retrying.');}
      },
      verifyRefund:async refund=>{
        if(mode==='test'&&!this.testWorkspace())throw new ForbiddenException('Stripe refunds are not authorised for this mode.');
        const row=await this.store().findOne({_id:mode});
        if(!row||refund.currency!=='GBP')throw new ServiceUnavailableException('Stripe refunds are unavailable.');
        this.requireMerchant(row,refund.merchantAccountId);
        const found=await this.client(row).refunds.retrieve(refund.providerRefundReference)
          .catch(()=>{throw new BadGatewayException('Stripe could not be reached. Try again in a minute.');});
        if(found.metadata?.caseId!==refund.caseId||found.metadata?.orderReference!==refund.orderReference||found.metadata?.sessionId!==refund.providerReference||
          found.currency!=='gbp'||found.amount!==refund.amountMinor)throw new BadRequestException('This Stripe refund does not match the return.');
        return {eventId:'lookup:'+found.id+':'+found.status,providerReference:refund.providerReference,orderReference:refund.orderReference,merchantAccountId:row.accountId,
          amountMinor:found.amount,currency:'GBP',status:found.status==='succeeded'?'refunded':found.status==='failed'||found.status==='canceled'?'refund_failed':'refund_pending',
          caseId:refund.caseId,providerRefundReference:found.id};
      },
      expireHostedSession:async (reference,merchantAccountId)=>{
        const row=await this.store().findOne({_id:mode});
        if(!row||(mode==='live'?!this.modeAllowed(mode):!this.testWorkspace()))throw new ForbiddenException('Payment cancellation is not authorised for this mode.');
        this.requireMerchant(row,merchantAccountId);
        try{
          const stripe=this.client(row);
          const session=await stripe.checkout.sessions.retrieve(reference);
          if(session.status==='expired'&&session.payment_status==='unpaid')return true;
          if(session.status!=='open'||session.payment_status!=='unpaid')return false;
          const expired=await stripe.checkout.sessions.expire(reference);
          return expired.status==='expired'&&expired.payment_status==='unpaid';
        }catch{throw new BadGatewayException('Stripe could not confirm cancellation. Review the payment in Stripe.');}
      },
      verifyPaymentEvent:(body,signature)=>this.verifiedPayment(body,signature,mode),
    };
  }
}
